import "server-only";

import type { NextResponse } from "next/server";

import {
  judgePassword,
  validateRegistration,
  type RegistrationFields,
} from "@lemnaria/configurator-domain";
import type {
  AccountStore,
  NewAccount,
  OrganizationId,
} from "@lemnaria/persistence";

import {
  parseJsonObject,
  refusalOfChallenge,
  textMemberOf,
  type AccountRequestBody,
} from "@/lib/server/account/account-request";
import {
  answerOfJudgement,
  checkInboxResponse,
  invalidInputResponse,
  invalidRequestResponse,
  unavailableResponse,
  type AccountInputIssue,
} from "@/lib/server/account/account-responses";
import { getAccountStore } from "@/lib/server/account/account-store-instance";
import { reportAccountEvent } from "@/lib/server/account/account-log";
import { isBreachedPassword } from "@/lib/server/account/breached-password";
import {
  mintEmailToken,
  verifyEmailTokenExpiry,
} from "@/lib/server/account/email-token";
import { hashPassword } from "@/lib/server/account/password-hash";
import {
  prepareAccountMail,
  queueAccountMail,
  type AccountMailOrder,
  type AccountMailReadiness,
} from "@/lib/server/account/queue-account-mail";
import { routing } from "@/i18n/routing";
import { presentationOfOrganization } from "@/lib/server/organization/organization-presentation-of-request";
import { judgeAccountSubject } from "@/lib/server/rate-limit/judge-account-request";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";

// Flow 1 of the M8B plan: registering an address. From step 5 of the common order on. The route has already checked
// the request's origin, media type and size and the network's limit (steps 1 to 4). Whatever the address is, the
// answer is the same `202`, the work takes the same three store statements and one hash, and one mail is queued after
// the response, so nothing the caller can observe tells an unknown address from a pending or a confirmed one. The one
// address that gets no mail is a reserved one (no account holds it, a live undo link of an address change names it):
// nothing is created for it, and the mail is not observable by the caller either (ADR 0172 Amendment H).

const PASSWORD_MEMBER = "password";
const TURNSTILE_ACTION = "register";

export interface RegisterRequest {
  readonly organization: OrganizationId;
  readonly bodyText: string;
  readonly headers: HeaderReader;
}

type PasswordFieldJudgement =
  | { readonly ok: true; readonly password: string }
  | { readonly ok: false; readonly issue: AccountInputIssue };

type RegistrationInputJudgement =
  | {
      readonly ok: true;
      readonly registration: RegistrationFields;
      readonly password: string;
    }
  | { readonly ok: false; readonly issues: readonly AccountInputIssue[] };

/** The one mail the three statements decide on. `nothing-to-mail` is an account that vanished between them;
 *  `reserved` is an address that no account holds but a live undo link of an address change names, which gets nothing. */
type AddressRegistration =
  | AccountMailOrder
  | { readonly kind: "nothing-to-mail" }
  | { readonly kind: "reserved" };

export async function registerAccount({
  organization,
  bodyText,
  headers,
}: RegisterRequest): Promise<NextResponse> {
  const body = parseJsonObject(bodyText);
  if (body === undefined) return invalidRequestResponse();
  const challenged = await refusalOfChallenge({
    organization,
    body,
    expectedAction: TURNSTILE_ACTION,
  });
  if (challenged !== undefined) return challenged;
  const input = await judgeRegistrationInput(organization, body);
  if (!input.ok) return invalidInputResponse(input.issues);
  const mail = await prepareAccountMail(organization);
  if (mail.kind === "unavailable") return unavailableResponse();
  const limited = answerOfJudgement(
    await judgeAccountSubject({
      organization,
      purpose: "register",
      headers,
      address: input.registration.emailNormalForm,
    }),
  );
  if (limited !== undefined) return limited;
  const unoffered = await refusalOfLocaleNotOffered(organization, body);
  if (unoffered !== undefined) return unoffered;
  await registerAddress({ organization, input, readiness: mail.readiness });
  return checkInboxResponse();
}

/**
 * After the limiter: the language the body names is one the organization offers. The fields were judged against every
 * language the platform serves, so only the language can fail here, and it fails as an unsupported one does there. The
 * settings were read once already, for the mail's identity and before the limiter, and a reading that cannot be read
 * answered unavailable then; this asks the reader for the same reading.
 */
async function refusalOfLocaleNotOffered(
  organization: OrganizationId,
  body: AccountRequestBody,
): Promise<NextResponse | undefined> {
  const { presentation } = await presentationOfOrganization(organization);
  const validation = validateRegistration(body, presentation.offeredLocales);
  return validation.ok ? undefined : invalidInputResponse(validation.issues);
}

/** Step 6: every field, and the password, judged without looking at the account. The breach check, which calls out, is
 *  made only when everything else is acceptable. */
async function judgeRegistrationInput(
  organization: OrganizationId,
  body: AccountRequestBody,
): Promise<RegistrationInputJudgement> {
  const validation = validateRegistration(body, routing.locales);
  const password = judgePasswordField(
    body,
    validation.ok ? validation.registration.email : "",
  );
  const issues = [
    ...(validation.ok ? [] : validation.issues),
    ...(password.ok ? [] : [password.issue]),
  ];
  if (!validation.ok || !password.ok) return { ok: false, issues };
  if (
    (await isBreachedPassword(organization, password.password)) === "breached"
  ) {
    return {
      ok: false,
      issues: [{ field: PASSWORD_MEMBER, code: "PASSWORD_BREACHED" }],
    };
  }
  return {
    ok: true,
    registration: validation.registration,
    password: password.password,
  };
}

function judgePasswordField(
  body: AccountRequestBody,
  email: string,
): PasswordFieldJudgement {
  const password = textMemberOf(body, PASSWORD_MEMBER);
  if (password === undefined) {
    return {
      ok: false,
      issue: { field: PASSWORD_MEMBER, code: "PASSWORD_NOT_TEXT" },
    };
  }
  const judgement = judgePassword({ password, email });
  return judgement.ok
    ? judgement
    : { ok: false, issue: { field: PASSWORD_MEMBER, code: judgement.code } };
}

/** Step 8: hash once whatever the address is, make the three store statements, queue the one mail. */
async function registerAddress({
  organization,
  input,
  readiness,
}: {
  organization: OrganizationId;
  input: Extract<RegistrationInputJudgement, { ok: true }>;
  readiness: AccountMailReadiness;
}): Promise<void> {
  const passwordHash = await hashPassword(input.password);
  const registration = await storeRegistration({
    organization,
    account: { ...input.registration, passwordHash },
  });
  if (registration.kind === "nothing-to-mail") {
    reportAccountEvent({
      organizationId: organization,
      event: "register",
      outcome: "unavailable",
    });
    return;
  }
  if (registration.kind === "reserved") {
    reportAccountEvent({
      organizationId: organization,
      event: "register",
      outcome: "refused",
    });
    return;
  }
  queueAccountMail(readiness, registration);
}

/**
 * Exactly three statements in every branch, in the same order: the lookup, then the write (or a repeat of the lookup
 * where a confirmed account is left alone), then the token (or a second repeat). A repeated read is harmless and
 * is there so the time spent does not tell a confirmed address from the others (L4a security review).
 */
async function storeRegistration({
  organization,
  account,
}: {
  organization: OrganizationId;
  account: NewAccount;
}): Promise<AddressRegistration> {
  const store = getAccountStore(organization);
  const found = await store.findByNormalForm(account.emailNormalForm);
  if (found.kind === "found" && found.account.isEmailVerified) {
    await store.findByNormalForm(account.emailNormalForm);
    await store.findByNormalForm(account.emailNormalForm);
    return alreadyRegistered(found.account.email, found.account.locale);
  }
  const written = await writeUnverifiedRegistration({
    store,
    lookup: found.kind,
    account,
  });
  if (written.kind === "reserved") {
    await store.findByNormalForm(account.emailNormalForm);
    return written;
  }
  if (written.kind === "not-written") {
    await store.findByNormalForm(account.emailNormalForm);
    return alreadyRegistered(account.email, account.locale);
  }
  return issueConfirmationToken({
    store,
    accountId: written.accountId,
    account,
  });
}

type UnverifiedRegistrationWrite =
  | { readonly kind: "written"; readonly accountId: string }
  | { readonly kind: "not-written" }
  | { readonly kind: "reserved" };

/** One statement; a second only when a racing registration took the address between the lookup and the insert. Answers
 *  the account's id, `not-written` when the address belongs to a confirmed account, which is never touched, or
 *  `reserved` when a live undo link of an address change names it: nothing was created, and nothing is mailed. */
async function writeUnverifiedRegistration({
  store,
  lookup,
  account,
}: {
  store: AccountStore;
  lookup: "found" | "none";
  account: NewAccount;
}): Promise<UnverifiedRegistrationWrite> {
  if (lookup === "none") {
    const creation = await store.createUnverified(account);
    if (creation.kind === "created") {
      return { kind: "written", accountId: creation.accountId };
    }
    if (creation.kind === "address-reserved") return { kind: "reserved" };
  }
  const replacement = await store.replaceUnverifiedRegistration(account);
  return replacement.kind === "replaced"
    ? { kind: "written", accountId: replacement.accountId }
    : { kind: "not-written" };
}

async function issueConfirmationToken({
  store,
  accountId,
  account,
}: {
  store: AccountStore;
  accountId: string;
  account: NewAccount;
}): Promise<AddressRegistration> {
  const token = mintEmailToken();
  const issue = await store.issueToken({
    accountId,
    purpose: "verify-email",
    tokenHash: token.hash,
    expiresAt: verifyEmailTokenExpiry(),
  });
  if (issue.kind === "refused") return { kind: "nothing-to-mail" };
  return {
    kind: "confirm-email",
    recipient: account.email,
    locale: account.locale,
    token: token.value,
  };
}

function alreadyRegistered(
  recipient: string,
  locale: string,
): AddressRegistration {
  return { kind: "already-registered", recipient, locale };
}
