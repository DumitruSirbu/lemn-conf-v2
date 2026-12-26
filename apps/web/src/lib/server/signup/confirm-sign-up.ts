import "server-only";

import { hasLocale } from "next-intl";
import { NextResponse, type NextRequest } from "next/server";

import type {
  LinkReading,
  ProvisioningOutcome,
  ReadyLink,
} from "@lemnaria/persistence";

import { isBreachedPassword } from "@/lib/server/account/breached-password";
import { THE_PLATFORM } from "@/lib/server/account/account-log";
import {
  parseJsonObject,
  readGuardedBody,
  textMemberOf,
  type AccountRequestBody,
} from "@/lib/server/account/account-request";
import {
  ACCOUNT_RESPONSE_HEADERS,
  answerOfJudgement,
  invalidRequestResponse,
  unavailableResponse,
} from "@/lib/server/account/account-responses";
import { isWellFormedEmailToken } from "@/lib/server/account/email-token";
import { hashPassword } from "@/lib/server/account/password-hash";
import type { SignUpHosts } from "@/lib/server/organization/signup-availability";
import { NO_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { sha256Hex } from "@/lib/server/sha256-hex";
import { rethrowFrameworkSignal } from "@/lib/server/signup/framework-signal";
import { judgeBlockCeiling } from "@/lib/server/signup/signup-ceiling";
import {
  reportProvisioningUnsettled,
  type ProvisioningOperation,
} from "@/lib/server/signup/signup-log";
import { getSignUpServices } from "@/lib/server/signup/signup-services";
import { currentPrivacyNoticeVersion } from "@/account/privacy-notice-version";
import { routing } from "@/i18n/routing";
import {
  judgeConfirmation,
  type ConfirmationFields,
  type ConfirmationIssue,
} from "@/signup/signup-confirmation-model";
import {
  OUTCOME_WORDS,
  STATUS_WORDS,
  type ConfirmationWireIssue,
} from "@/signup/signup-confirmation-answer";

// What the two confirmation routes do once the surface is on and the request is for the sign-up host (plan section 5,
// row verify, D8, D9). The order is the whole safety argument: the body's guards, the network's ceiling, the token's
// shape and the read of the link's state come first, and a link that is not live is answered from that read, so a
// made-up or dead token costs no password rule, no breach call and no hash. Only a confirmation whose link is `ready`
// goes on: the password and the terms against the row's own address, the terms version the page showed, the breach
// corpus, the hash, and last `provisionOrganization`. A read provisions nothing, whoever sends it.
//
// Two nets, never one. Whatever fails before `provisionOrganization` ran nothing, so it is `503 unavailable`. The call
// itself gets a net of its own: a rejection from it, or an answer that cannot be told, may follow a commit, so it is
// `503 unsettled`, which never says that nothing happened.

const VERIFY_CEILING = "signup-verify-by-block";
const TOKEN_MEMBER = "token";
const PASSWORD_MEMBER = "password";
const CONSENT_MEMBER = "hasConsented";
const CONSENT_VERSION_MEMBER = "consentVersion";

/** The link's state for the page, which reads it on load (the token is in the fragment, which no server sees). */
export async function readSignUpLink(
  request: NextRequest,
  hosts: SignUpHosts,
): Promise<NextResponse> {
  return answeredSafely(async () => {
    const arrival = await arrivalOf(request);
    if (arrival.kind === "answered") return arrival.response;
    return responseOfReading(await readTheLink(arrival.tokenHash, hosts));
  });
}

/** The confirmation: the password and the terms, then the organization. */
export async function confirmSignUp(
  request: NextRequest,
  hosts: SignUpHosts,
): Promise<NextResponse> {
  return answeredSafely(async () => {
    const arrival = await arrivalOf(request);
    if (arrival.kind === "answered") return arrival.response;
    const reading = await readTheLink(arrival.tokenHash, hosts);
    if (reading.kind !== "ready") return responseOfReading(reading);
    return confirmReadyLink({ ...arrival, link: reading, hosts });
  });
}

/**
 * A failure before the attempt is `503 unavailable` with nothing kept of it, and one line: the step's own when a step
 * named itself (`StepFailure`), else the closed step `other`, so that no `503` of ours is silent. A framework
 * control-flow throw is passed on before anything is written, so it leaves no line at all.
 */
async function answeredSafely(
  answer: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await answer();
  } catch (failure) {
    const { operation, original } = unwrapped(failure);
    rethrowFrameworkSignal(original);
    reportProvisioningUnsettled(operation, original);
    return unavailableResponse();
  }
}

/** A failure carried to the net that answers it, with the step that failed, so the net writes the line once. */
class StepFailure extends Error {
  constructor(
    readonly operation: ProvisioningOperation,
    readonly failure: unknown,
  ) {
    super("A step of the confirmation failed.");
    this.name = "StepFailure";
  }
}

function unwrapped(failure: unknown): {
  readonly operation: ProvisioningOperation;
  readonly original: unknown;
} {
  return isStepFailure(failure)
    ? { operation: failure.operation, original: failure.failure }
    : { operation: "other", original: failure };
}

/** Asked so that it cannot throw: `instanceof` asks a Proxy for its prototype, which a trap may refuse. */
function isStepFailure(failure: unknown): failure is StepFailure {
  try {
    return failure instanceof StepFailure;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The guards, the ceiling and the token

type Arrival =
  | { readonly kind: "answered"; readonly response: NextResponse }
  | {
      readonly kind: "token";
      readonly body: AccountRequestBody;
      readonly tokenHash: string;
    };

/**
 * Everything that is answered before any store is asked: the cross-site check, the media type, the body's bound, the
 * network's ceiling (a read and a confirmation count one each, and one that cannot be judged is `503`), and the token's
 * shape. A token that is absent or of no shape names no row and is answered as an expired link: nothing is hashed, read
 * or told apart from a link that is gone.
 */
async function arrivalOf(request: NextRequest): Promise<Arrival> {
  const guarded = await readGuardedBody(request);
  if (guarded.kind === "refused") return answered(guarded.response);
  const limited = answerOfJudgement({
    decision: await judgeBlockCeiling(VERIFY_CEILING, request.headers),
    policy: NO_POLICY,
  });
  if (limited !== undefined) return answered(limited);
  const body = parseJsonObject(guarded.text);
  if (body === undefined) return answered(invalidRequestResponse());
  const token = textMemberOf(body, TOKEN_MEMBER);
  if (!isWellFormedEmailToken(token)) {
    return answered(outcomeResponse({ outcome: OUTCOME_WORDS.linkExpired }));
  }
  return { kind: "token", body, tokenHash: sha256Hex(token) };
}

function answered(response: NextResponse): Arrival {
  return { kind: "answered", response };
}

// ---------------------------------------------------------------------------------------------------------------------
// The read of the link

/** What the store says of a link, its login address already made: an address that cannot be made fails the read. */
type ReadOfTheLink = ReadyLink | SettledOutcome;

async function readTheLink(
  tokenHash: string,
  hosts: SignUpHosts,
): Promise<ReadOfTheLink> {
  try {
    const reading: LinkReading =
      await getSignUpServices().provisioning.readLink(tokenHash);
    return reading.kind === "ready"
      ? reading
      : settledOutcomeOf(reading, hosts);
  } catch (failure) {
    throw new StepFailure("read-link", failure);
  }
}

function responseOfReading(reading: ReadOfTheLink): NextResponse {
  return reading.kind === "ready"
    ? outcomeResponse({
        outcome: OUTCOME_WORDS.ready,
        displayName: reading.displayName,
        email: reading.email,
        host: reading.host,
      })
    : responseOfSettled(reading);
}

// ---------------------------------------------------------------------------------------------------------------------
// The confirmation of a live link

interface ReadyConfirmation {
  readonly body: AccountRequestBody;
  readonly tokenHash: string;
  readonly link: ReadyLink;
  readonly hosts: SignUpHosts;
}

/**
 * The password and the terms against the address the row holds, then the terms version the page showed, then the breach
 * corpus, then the hash. A refusal consumes nothing and costs no hash. The call to provisioning is the last step and has
 * its own net.
 */
async function confirmReadyLink(
  confirmation: ReadyConfirmation,
): Promise<NextResponse> {
  const { body, link } = confirmation;
  const judgement = judgeConfirmation(fieldsOf(body), link.email);
  if (judgement.kind === "refused") {
    return invalidInputResponse(judgement.issues.map(wireIssueOf));
  }
  const consentVersion = textMemberOf(body, CONSENT_VERSION_MEMBER);
  const currentVersion = currentPrivacyNoticeVersion();
  if (consentVersion !== currentVersion) {
    return termsChangedResponse(currentVersion);
  }
  const { password } = judgement.confirmation;
  if ((await isBreachedPassword(THE_PLATFORM, password)) === "breached") {
    return invalidInputResponse([
      { field: "password", code: "PASSWORD_BREACHED" },
    ]);
  }
  const passwordHash = await hashedForTheStore(password);
  return provisioned({ ...confirmation, passwordHash, consentVersion });
}

async function hashedForTheStore(password: string): Promise<string> {
  try {
    return await hashPassword(password);
  } catch (failure) {
    throw new StepFailure("hash", failure);
  }
}

interface ProvisioningCall extends ReadyConfirmation {
  readonly passwordHash: string;
  readonly consentVersion: string;
}

/**
 * The one call that can change the world. A rejection, or an outcome that cannot be turned into an answer, may follow a
 * commit (the store settles by reading the row, and rejects only when that read fails too), so it is told as
 * `unsettled` and never as a failure that changed nothing. That holds for a framework control-flow signal too, which is
 * not passed on here: the store calls no framework function, so a signal could only be foreign, and the framework would
 * turn it into a redirect or a `404`, a response that reads as a request that was never sent, when an organization may
 * exist.
 */
async function provisioned({
  tokenHash,
  passwordHash,
  consentVersion,
  hosts,
}: ProvisioningCall): Promise<NextResponse> {
  try {
    const outcome =
      await getSignUpServices().provisioning.provisionOrganization({
        tokenHash,
        passwordHash,
        consentVersion,
      });
    return responseOfSettled(settledOutcomeOf(outcome, hosts));
  } catch (failure) {
    reportProvisioningUnsettled("provision", failure);
    return statusResponse(503, STATUS_WORDS.unsettled);
  }
}

/** `409`: the version moved. It names the current one, so the page can send that one next, with the person's new consent. */
function termsChangedResponse(currentVersion: string): NextResponse {
  return NextResponse.json(
    { status: STATUS_WORDS.termsChanged, consentVersion: currentVersion },
    { status: 409, headers: ACCOUNT_RESPONSE_HEADERS },
  );
}

/** `judgeConfirmation` takes each member as the body has it, so a member that is not what it should be is refused as its
 *  field's own. */
function fieldsOf(body: AccountRequestBody): ConfirmationFields {
  return {
    password: ownMemberOf(body, PASSWORD_MEMBER),
    hasConsented: ownMemberOf(body, CONSENT_MEMBER),
  } as ConfirmationFields;
}

function ownMemberOf(body: AccountRequestBody, name: string): unknown {
  return Object.hasOwn(body, name) ? body[name] : undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// The answers

type SettledOutcome =
  | { readonly kind: "go-to-login"; readonly loginUrl: string }
  | { readonly kind: "address-taken" }
  | { readonly kind: "link-expired" }
  | { readonly kind: "try-again" };

/** The login address of an organization that exists could not be made from what the store says. */
class UnusableLoginAddressError extends Error {
  constructor() {
    super("The store named a login address that is not under the tenant apex.");
    this.name = "UnusableLoginAddressError";
  }
}

const SLUG_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function settledOutcomeOf(
  outcome: ProvisioningOutcome,
  { tenantApex }: SignUpHosts,
): SettledOutcome {
  if (outcome.kind !== "go-to-login") return outcome;
  const label = outcome.host.slice(0, -`.${tenantApex}`.length);
  const isUnderTheApex =
    outcome.host.endsWith(`.${tenantApex}`) && SLUG_LABEL.test(label);
  if (!isUnderTheApex || !hasLocale(routing.locales, outcome.locale)) {
    throw new UnusableLoginAddressError();
  }
  return {
    kind: "go-to-login",
    loginUrl: `https://${outcome.host}/${outcome.locale}/account/login`,
  };
}

function responseOfSettled(settled: SettledOutcome): NextResponse {
  return settled.kind === "go-to-login"
    ? outcomeResponse({
        outcome: OUTCOME_WORDS.goToLogin,
        loginUrl: settled.loginUrl,
      })
    : outcomeResponse({ outcome: settled.kind });
}

/** `200`: what the link's state is. The words and members are `signup-confirmation-answer.ts`'s. */
function outcomeResponse(body: Readonly<Record<string, string>>): NextResponse {
  return NextResponse.json(body, {
    status: 200,
    headers: ACCOUNT_RESPONSE_HEADERS,
  });
}

function statusResponse(status: number, word: string): NextResponse {
  return NextResponse.json(
    { status: word },
    { status, headers: ACCOUNT_RESPONSE_HEADERS },
  );
}

/** `400`: the password or the terms, each as a field and a code from a closed list, never the value. */
function invalidInputResponse(
  issues: readonly ConfirmationWireIssue[],
): NextResponse {
  return NextResponse.json(
    { status: STATUS_WORDS.invalidInput, issues },
    { status: 400, headers: ACCOUNT_RESPONSE_HEADERS },
  );
}

function wireIssueOf(issue: ConfirmationIssue): ConfirmationWireIssue {
  return issue.kind === "account"
    ? { field: "password", code: issue.issue.code }
    : { field: issue.field, code: issue.reason };
}
