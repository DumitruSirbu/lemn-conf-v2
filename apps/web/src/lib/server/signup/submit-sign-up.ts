import "server-only";

import { unstable_rethrow } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";

import { countedFormOfAddress } from "@lemnaria/configurator-domain";
import { generateAccountId } from "@lemnaria/persistence";
import type { NewSignUp } from "@lemnaria/persistence";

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
  challengeFailedResponse,
  checkInboxResponse,
  invalidRequestResponse,
  unavailableResponse,
} from "@/lib/server/account/account-responses";
import { mintEmailToken } from "@/lib/server/account/email-token";
import { verifyTurnstile } from "@/lib/server/account/turnstile-verification";
import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";
import {
  judgeSignUpAvailability,
  type SignUpHosts,
} from "@/lib/server/organization/signup-availability";
import { NO_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { portsOfTheServices } from "@/lib/server/signup/signup-availability-ports";
import {
  judgeAddressCeiling,
  judgeBlockCeiling,
  judgePlatformCeiling,
} from "@/lib/server/signup/signup-ceiling";
import { HoldFailedError, holdTheName } from "@/lib/server/signup/signup-hold";
import {
  reportPlatformCeilingReached,
  reportSubmissionFailure,
} from "@/lib/server/signup/signup-log";
import {
  prepareVerificationMail,
  queueVerificationMail,
  type PreparedMail,
} from "@/lib/server/signup/signup-verification-delivery";
import {
  judgeSignUp,
  type AcceptedSignUp,
  type SignUpIssue,
} from "@/signup/signup-form-model";
import { SIGN_UP_TURNSTILE_ACTION } from "@/signup/signup-turnstile-action";

// What the submit route does once the surface is on and the request is for the sign-up host (plan section 5, row
// submit). The order is the whole safety argument, so each step runs only if every step before it let the request on:
// the body's guards, the network's ceiling, Turnstile, the form's rules, the name's availability, then the token and the
// mail (made from memory, with no read and no write, so a fault of ours is `503` for every address before any allowance
// is spent), the address's ceiling, the platform's share of sign-up mails, and only then the name is held and the mail
// queued. The answer for an address that has a pending sign-up, one that has an account and a new one is the same `202`
// with the same headers and body: the mail goes out after the response, so nothing the caller can observe tells them
// apart. An address past its ceiling is answered `202` too, but it is NOT indistinguishable: it skips the hold, so it
// answers faster, its name stays available and a repeat of the same name answers `202` and not `409`. What that shows is
// that the address had several sign-up attempts today, never whether it has an account. A platform past its share is
// `503` for every address alike. A name that is taken is told `taken` to every address alike.

const TURNSTILE_TOKEN_MEMBER = "turnstileToken";
const ADDRESS_CEILING = "signup-submit-by-address";
const BLOCK_CEILING = "signup-submit-by-block";
const PLATFORM_CEILING = "signup-submit-by-platform";

/**
 * Answers a sign-up's submission (plan section 5). Everything past the guards is inside one net: a failure of ours is
 * `503` with nothing kept of it, so the framework's own log never holds a value a driver quoted.
 */
export async function submitSignUp(
  request: NextRequest,
  hosts: SignUpHosts,
): Promise<NextResponse> {
  try {
    return await answerSubmission(request, hosts);
  } catch (failure) {
    return answerFailureOfOurs(failure);
  }
}

/**
 * A control-flow throw of the framework passes through unlogged. Anything else is `503`, and one line says where it
 * stopped (the hold of the name, or any other step past the guards) with a type name and a SQLSTATE and nothing else.
 */
function answerFailureOfOurs(failure: unknown): NextResponse {
  const original = failureBehindTheHold(failure);
  rethrowFrameworkSignal(original);
  reportSubmissionFailure(original === failure ? "other" : "hold", original);
  return unavailableResponse();
}

/** The failure the hold wrapped, or the failure itself: a value of ours is told by its class, which a trap cannot fake. */
function failureBehindTheHold(failure: unknown): unknown {
  return failure instanceof HoldFailedError ? failure.failure : failure;
}

/**
 * `unstable_rethrow` throws the framework's own signal (a redirect, a not-found, a dynamic-rendering bail-out), found on
 * the failure or on its causes. It also throws when the failure is hostile: a cause getter that throws, a cause that
 * loops, a proxy that traps. Only a throw that is the failure or one of its causes is the framework's, so anything else
 * ends in the caller's logged `503`.
 */
function rethrowFrameworkSignal(failure: unknown): void {
  try {
    unstable_rethrow(failure);
  } catch (thrown) {
    if (isFailureOrItsCause(failure, thrown)) throw thrown;
  }
}

const MOST_CAUSES_READ = 16;

function isFailureOrItsCause(failure: unknown, candidate: unknown): boolean {
  try {
    let link = failure;
    for (let depth = 0; depth < MOST_CAUSES_READ; depth += 1) {
      if (link === candidate) return true;
      if (!(link instanceof Error) || !("cause" in link)) return false;
      link = link.cause;
    }
  } catch {
    return false;
  }
  return false;
}

async function answerSubmission(
  request: NextRequest,
  hosts: SignUpHosts,
): Promise<NextResponse> {
  const guarded = await readGuardedBody(request);
  if (guarded.kind === "refused") return guarded.response;
  const limited = await refusalOfBlockCeiling(request);
  if (limited !== undefined) return limited;
  const body = parseJsonObject(guarded.text);
  if (body === undefined) return invalidRequestResponse();
  const challenged = await refusalOfChallenge(body, hosts);
  if (challenged !== undefined) return challenged;
  const form = judgeFormOf(body);
  if (form.kind === "refused") return form.response;
  return answerValidSubmission(form, hosts);
}

async function answerValidSubmission(
  form: JudgedForm,
  hosts: SignUpHosts,
): Promise<NextResponse> {
  const unavailable = await refusalOfAvailability(form.signUp, hosts);
  if (unavailable !== undefined) return unavailable;
  const mail = mailOfSubmission(form, hosts);
  if (mail.kind === "unavailable") return unavailableResponse();
  const refused = await refusalOfCeilings(form.emailNormalForm);
  if (refused !== undefined) return refused;
  return holdAndMail(form, mail);
}

/**
 * The token and the mail, made before either ceiling counts a hit: both are made from memory, with no read and no write,
 * so a fault of ours (a deployment that cannot send) is `503` for every address and never spends an allowance of a
 * visitor's.
 */
function mailOfSubmission(
  form: JudgedForm,
  { platformSignupHost }: SignUpHosts,
): SubmissionMail {
  const token = mintEmailToken();
  const prepared = prepareVerificationMail({
    recipient: form.signUp.email,
    token: token.value,
    signUpHost: platformSignupHost,
  });
  if (prepared.kind === "unavailable") return prepared;
  return { kind: "ready", tokenHash: token.hash, mail: prepared };
}

type SubmissionMail =
  | {
      readonly kind: "ready";
      readonly tokenHash: string;
      readonly mail: PreparedMail;
    }
  | { readonly kind: "unavailable" };

/**
 * The address's ceiling, then the platform's share of sign-up mails, so that only a request that would send a mail is
 * counted against the platform. Past the address's ceiling the answer is the same `202` as a hold, which sends nothing;
 * past the platform's, and for either that cannot be judged, `503`, the same for every address.
 */
async function refusalOfCeilings(
  emailNormalForm: string,
): Promise<NextResponse | undefined> {
  const address = await judgeAddressCeiling(ADDRESS_CEILING, emailNormalForm);
  if (address.kind === "unavailable") return unavailableResponse();
  if (address.kind === "refuse") return checkInboxResponse();
  const platform = await judgePlatformCeiling(PLATFORM_CEILING);
  if (platform.kind === "unavailable") return unavailableResponse();
  if (platform.kind === "refuse") {
    reportPlatformCeilingReached();
    return unavailableResponse();
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------------
// The first steps: the network's ceiling and the challenge

/** The platform's ceiling for this network block: `429` past it, `503` when it cannot be judged. */
async function refusalOfBlockCeiling({
  headers,
}: NextRequest): Promise<NextResponse | undefined> {
  return answerOfJudgement({
    decision: await judgeBlockCeiling(BLOCK_CEILING, headers),
    policy: NO_POLICY,
  });
}

/**
 * Turnstile, for the platform and for the sign-up host alone: the hostname siteverify must report is the configured
 * sign-up host, never one a request carried, and nothing excuses a missing token. A Cloudflare that cannot be reached
 * lets the request on, as it does for every account form (ADR 0172 Amendment E, item 5), because this route's two
 * ceilings both run and both fail closed.
 */
async function refusalOfChallenge(
  body: AccountRequestBody,
  { platformSignupHost }: SignUpHosts,
): Promise<NextResponse | undefined> {
  const outcome = await verifyTurnstile({
    scope: THE_PLATFORM,
    expectedHost: { kind: "host", hostname: platformSignupHost },
    token: textMemberOf(body, TURNSTILE_TOKEN_MEMBER) ?? "",
    expectedAction: SIGN_UP_TURNSTILE_ACTION,
  });
  switch (outcome) {
    case "passed":
    case "unreachable":
      return undefined;
    case "failed":
      return challengeFailedResponse();
    case "not-configured":
      return unavailableResponse();
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The form's rules, again, on the server

interface JudgedForm {
  readonly kind: "accepted";
  readonly signUp: AcceptedSignUp;
  /** The address as a ceiling counts it: lower case, nothing stripped. */
  readonly emailNormalForm: string;
}

type FormJudgement =
  | JudgedForm
  | { readonly kind: "refused"; readonly response: NextResponse };

const FORM_MEMBERS = [
  "companyName",
  "subdomain",
  "email",
  "languages",
  "defaultLanguage",
] as const;

/** `judgeSignUp` takes each member as the body has it, so a member that is not text is refused as its field's own. */
function judgeFormOf(body: AccountRequestBody): FormJudgement {
  const [companyName, subdomain, email, languages, defaultLanguage] =
    FORM_MEMBERS.map((name) => ownMemberOf(body, name));
  const judgement = judgeSignUp({
    companyName,
    subdomain,
    email,
    languages,
    defaultLanguage,
  } as Parameters<typeof judgeSignUp>[0]);
  if (judgement.kind === "refused") {
    return refusedWith(judgement.issues.map(wireIssueOf));
  }
  return mailboxJudgementOf(judgement.signUp);
}

function ownMemberOf(body: AccountRequestBody, name: string): unknown {
  return Object.hasOwn(body, name) ? body[name] : undefined;
}

/**
 * The address must be one the mail can be written to: the form's rule is wider than the mail's (a domain label past 63
 * characters passes it and is no mailbox). That is a fact about the address as typed and not about who holds it, so it
 * is told as a field to correct, the same for every visitor, and never as an unavailable service.
 */
function mailboxJudgementOf(signUp: AcceptedSignUp): FormJudgement {
  if (asciiMailboxOf(signUp.email) === undefined) {
    return refusedWith([{ field: "email", code: "MALFORMED" }]);
  }
  return {
    kind: "accepted",
    signUp,
    emailNormalForm: countedFormOfAddress(signUp.email),
  };
}

/** One field and one code from a closed list, never the value that was refused. */
interface WireIssue {
  readonly field: string;
  readonly code: string;
}

function wireIssueOf(issue: SignUpIssue): WireIssue {
  return issue.kind === "account"
    ? { field: issue.issue.field, code: issue.issue.code }
    : { field: issue.field, code: issue.reason };
}

function refusedWith(issues: readonly WireIssue[]): FormJudgement {
  return {
    kind: "refused",
    response: NextResponse.json(
      { status: "invalid-input", issues },
      { status: 400, headers: ACCOUNT_RESPONSE_HEADERS },
    ),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The name's availability, again, and the address's ceiling

/** `409` `taken`: said to every address alike, so it tells nothing about whose address it is. */
function takenResponse(): NextResponse {
  return NextResponse.json(
    { status: "taken" },
    { status: 409, headers: ACCOUNT_RESPONSE_HEADERS },
  );
}

async function refusalOfAvailability(
  signUp: AcceptedSignUp,
  hosts: SignUpHosts,
): Promise<NextResponse | undefined> {
  const availability = await judgeSignUpAvailability(
    signUp.subdomain,
    hosts,
    portsOfTheServices(),
  );
  switch (availability.kind) {
    case "available":
      return undefined;
    case "taken":
      return takenResponse();
    case "unanswerable":
      return unavailableResponse();
    case "reserved":
      return refusedSubdomain("RESERVED");
    case "invalid":
      return refusedSubdomain("INVALID");
  }
}

function refusedSubdomain(code: "RESERVED" | "INVALID"): NextResponse {
  return NextResponse.json(
    { status: "invalid-input", issues: [{ field: "subdomain", code }] },
    { status: 400, headers: ACCOUNT_RESPONSE_HEADERS },
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The token, the mail and the hold

async function holdAndMail(
  form: JudgedForm,
  { tokenHash, mail }: Extract<SubmissionMail, { kind: "ready" }>,
): Promise<NextResponse> {
  const outcome = await holdTheName(rowOf(form, tokenHash));
  if (outcome === "taken") return takenResponse();
  queueVerificationMail(mail);
  return checkInboxResponse();
}

function rowOf(
  { signUp, emailNormalForm }: JudgedForm,
  tokenHash: string,
): NewSignUp {
  return {
    id: generateAccountId(),
    tokenHash,
    slug: signUp.subdomain,
    displayName: signUp.companyName,
    email: signUp.email,
    emailNormalForm,
    locales: signUp.languages,
    defaultLocale: signUp.defaultLanguage,
  };
}
