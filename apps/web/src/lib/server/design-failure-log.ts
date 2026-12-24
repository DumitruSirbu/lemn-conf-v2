/**
 * The one seam every designs-route failure and refusal is announced through (ADR 0096, Consequences): a driver
 * failure otherwise reaches the platform as an unlabelled 500 with only a Next digest. Refusals are logged too: a
 * 403, a 409 or a 400 throws nothing, so an error tracker alone is blind to them.
 *
 * It writes to no response, and every function is a command returning nothing, so a call site cannot put what it
 * logged into a body (ADR 0014 finding S2). Never in a line: the design document, a write token or cookie value,
 * a connection string (`docs/best-practices/environments-and-resources.md`). The document and token are excluded
 * structurally, as this module is never handed either; the connection string by redaction, since an error's own
 * message can carry endpoint detail.
 *
 * `emitDesignLogLine` is the only place a transport is chosen, and the one most likely to throw once it is not
 * `console`, so the write is guarded as well as the reads (`writeOrNothing`).
 */

import { boundedFailureReason } from "@lemnaria/configurator-domain";
import { ScopedExecutorError } from "@lemnaria/persistence";

import {
  claimFirstLine,
  type LineOrganization,
  type LoggedOrganization,
} from "@/lib/server/organization/log-organization";
import type { UnavailableCause } from "@/lib/server/rate-limit/enforce-rate-limit";
import { E2E_RATE_LIMIT_POLICY_FLAG } from "@/lib/server/rate-limit/limit-policy";
import {
  LIMIT_REACHED_STATUS,
  MINT_UNAVAILABLE_CODE,
  MINT_UNAVAILABLE_STATUS,
  PRESET_LIMIT_REACHED_CODE,
  PRESET_UNAVAILABLE_CODE,
  PRESET_UNAVAILABLE_STATUS,
  READ_LIMIT_REACHED_CODE,
  SAVE_LIMIT_REACHED_CODE,
  SAVE_UNAVAILABLE_CODE,
  SAVE_UNAVAILABLE_STATUS,
  SHARE_LIMIT_REACHED_CODE,
  SHARE_UNAVAILABLE_CODE,
  SHARE_UNAVAILABLE_STATUS,
} from "@/lib/server/rate-limit/rate-limited-response";
import {
  MINT_LIMIT_REACHED_CODE,
  MINT_LIMIT_REACHED_STATUS,
} from "@/persistence/design-request-errors";

/** Which handler the line came from, not the HTTP method: `PUT` and `PATCH` are one operation, and
 *  `POST /api/designs` is `mint` rather than a second `save`. `preset-save` is `POST /api/designs/{id}/preset`. `resume` is the visitor-hash lookup the locale pages
 *  run before answering; its one line, on a driver failure only, carries no value, hash or id. The `share-*`
 *  operations are named for what they authorise, not the verb. `share-read` is the share view's read of an issued
 *  link, named apart from `load` because its line must carry no id. */
export type DesignOperation =
  | "load"
  | "mint"
  | "resume"
  | "save"
  | "share-issue"
  | "share-revoke"
  | "share-status"
  | "share-read"
  | "preset-save";

/** A refusal as the server sees it. `code` is a log-only label for the 403, whose response carries no code: one
 *  answer for every write refusal keeps the route from being an existence oracle for design ids. */
export interface DesignRefusal {
  readonly code: string;
  readonly status: number;
}

/** Substituted for the field when the thrown value carries nothing usable there. A named absence
 *  rather than an omitted key, so a log search for `errorCode` matches every line. */
const UNAVAILABLE = "unavailable";

/** A URL in a failure message is overwhelmingly likely to be a connection string (a driver's connect failures carry
 *  the endpoint), so it is redacted before the bound rather than hoped to fall outside it (ADR 0008). Where one
 *  begins, the rest of the text goes with it: a credential can hold whitespace, and a pattern that ends at the
 *  first space leaves the tail of the password in the line. */
const URL_START = /\b[a-z][a-z0-9+.-]*:\/\//i;

const REDACTED_URL = "<redacted url>";

/**
 * An error that reached the route with no domain meaning. Called at the rethrow: the throw still happens, so the
 * platform's own 500 and digest are unchanged, and this line makes the digest resolvable. A `share-read` failure is
 * written once in a process for each organization, error name and code: the share view is read by anyone, with any token and no
 * cookie, so a missing table or grant would otherwise buy a line for every request.
 */
export function reportDesignFailure(failure: DesignFailure): void {
  if (failure.operation === "share-read") {
    reportShareReadFailureOnce(failure);
    return;
  }
  emitFailureLine(failure);
}

/** What a failure line is made from: the organization, the operation and the thrown value, of which only its name, its
 *  code and its redacted, bounded message are ever read. */
export interface DesignFailure extends LineOrganization {
  readonly operation: DesignOperation;
  readonly error: unknown;
}

const announcedShareReadFailures = new Set<string>();

function reportShareReadFailureOnce(failure: DesignFailure): void {
  const { organizationId, error } = failure;
  const identity = `${errorNameOf(error)}:${errorCodeOf(error)}`;
  if (!claimFirstLine(announcedShareReadFailures, organizationId, identity)) {
    return;
  }
  emitFailureLine(failure);
}

function emitFailureLine({
  organizationId,
  operation,
  error,
}: DesignFailure): void {
  emitDesignLogLine("error", {
    event: "design-operation-failed",
    organizationId,
    operation,
    errorName: errorNameOf(error),
    errorCode: errorCodeOf(error),
    reason: safeReasonOf(error),
  });
}

/** What a refusal line is made from: the organization, the operation and the refusal as the server sees it. */
export interface DesignRefusalLine extends LineOrganization {
  readonly operation: DesignOperation;
  readonly refusal: DesignRefusal;
}

/**
 * A refusal the server produced deliberately: a warning, since a changed refusal rate is the signal. The line is a
 * fixed size and carries nothing the caller chose, so it cannot amplify a log write.
 */
export function reportDesignRefusal({
  organizationId,
  operation,
  refusal,
}: DesignRefusalLine): void {
  emitDesignLogLine("warn", {
    event: "design-operation-refused",
    organizationId,
    operation,
    refusalCode: refusal.code,
    status: refusal.status,
  });
}

/** What the mint limiter's two answers log: the policy that refused, or the cause that made a judgement impossible.
 *  Nothing else: no address, block, subject, key, count or header value ever reaches the line. */
export type MintLimitLine = LineOrganization &
  (
    | { readonly kind: "refused"; readonly policy: string }
    | { readonly kind: "unavailable"; readonly cause: UnavailableCause }
  );

export function reportMintLimit(line: MintLimitLine): void {
  const { organizationId } = line;
  if (line.kind === "refused") {
    emitDesignLogLine("warn", {
      event: "design-operation-refused",
      organizationId,
      operation: "mint",
      refusalCode: MINT_LIMIT_REACHED_CODE,
      status: MINT_LIMIT_REACHED_STATUS,
      policy: line.policy,
    });
    return;
  }
  emitDesignLogLine("error", {
    event: "design-operation-unavailable",
    organizationId,
    operation: "mint",
    refusalCode: MINT_UNAVAILABLE_CODE,
    status: MINT_UNAVAILABLE_STATUS,
    cause: line.cause,
  });
}

/** The two operations a share write limit answers for. */
export type ShareWriteOperation = "share-issue" | "share-revoke";

/** A refused share write names its policy; one that could not be judged names its cause. Nothing else: no address,
 *  block, subject, key, count or header value ever reaches the line. */
export type ShareWriteLimitLine = LineOrganization &
  (
    | {
        readonly kind: "refused";
        readonly operation: ShareWriteOperation;
        readonly policy: string;
      }
    | {
        readonly kind: "unavailable";
        readonly operation: ShareWriteOperation;
        readonly cause: UnavailableCause;
      }
  );

/** A line for each refused or unjudgeable share write, as the mint writes one: a write is rare and its refusal is
 *  the signal. */
export function reportShareWriteLimit(line: ShareWriteLimitLine): void {
  const { organizationId } = line;
  if (line.kind === "refused") {
    emitDesignLogLine("warn", {
      event: "design-operation-refused",
      organizationId,
      operation: line.operation,
      refusalCode: SHARE_LIMIT_REACHED_CODE,
      status: LIMIT_REACHED_STATUS,
      policy: line.policy,
    });
    return;
  }
  emitDesignLogLine("error", {
    event: "design-operation-unavailable",
    organizationId,
    operation: line.operation,
    refusalCode: SHARE_UNAVAILABLE_CODE,
    status: SHARE_UNAVAILABLE_STATUS,
    cause: line.cause,
  });
}

/** A refused save names its policy; one that could not be judged names its cause. Nothing else: no address, block,
 *  credential, count or header value ever reaches the line. */
export type SaveLimitLine = LineOrganization &
  (
    | { readonly kind: "refused"; readonly policy: string }
    | { readonly kind: "unavailable"; readonly cause: UnavailableCause }
  );

const policiesWithARefusalWritten = new Set<string>();

/**
 * A save is the commonest write there is, so a flood past a figure must not buy a log write a request: a refusal is
 * written at most once for a process, an organization and a policy. A save that could not be judged is written each
 * time, as every other write's is, since the store failing is the signal and no caller can drive it.
 */
export function reportSaveLimit(line: SaveLimitLine): void {
  const { organizationId } = line;
  if (line.kind === "unavailable") {
    emitDesignLogLine("error", {
      event: "design-operation-unavailable",
      organizationId,
      operation: "save",
      refusalCode: SAVE_UNAVAILABLE_CODE,
      status: SAVE_UNAVAILABLE_STATUS,
      cause: line.cause,
    });
    return;
  }
  if (
    !claimFirstLine(policiesWithARefusalWritten, organizationId, line.policy)
  ) {
    return;
  }
  emitDesignLogLine("warn", {
    event: "design-operation-refused",
    organizationId,
    operation: "save",
    refusalCode: SAVE_LIMIT_REACHED_CODE,
    status: LIMIT_REACHED_STATUS,
    policy: line.policy,
  });
}

/** A refused preset save names its policy; one that could not be judged, or whose store gave no answer, names its
 *  cause. Nothing else: no address, credential, design, name, image or header value ever reaches the line. */
export type PresetSaveLimitLine = LineOrganization &
  (
    | { readonly kind: "refused"; readonly policy: string }
    | { readonly kind: "unavailable"; readonly cause: UnavailableCause }
  );

const presetPoliciesWithARefusalWritten = new Set<string>();

/**
 * A flood past the day's cap must not buy a log write a request: a refusal is written at most once for a process, an organization
 * and a policy. A save that could not be judged is written each time, as every other write's is.
 */
export function reportPresetSaveLimit(line: PresetSaveLimitLine): void {
  const { organizationId } = line;
  if (line.kind === "unavailable") {
    emitDesignLogLine("error", {
      event: "design-operation-unavailable",
      organizationId,
      operation: "preset-save",
      refusalCode: PRESET_UNAVAILABLE_CODE,
      status: PRESET_UNAVAILABLE_STATUS,
      cause: line.cause,
    });
    return;
  }
  if (
    !claimFirstLine(
      presetPoliciesWithARefusalWritten,
      organizationId,
      line.policy,
    )
  ) {
    return;
  }
  emitDesignLogLine("warn", {
    event: "design-operation-refused",
    organizationId,
    operation: "preset-save",
    refusalCode: PRESET_LIMIT_REACHED_CODE,
    status: LIMIT_REACHED_STATUS,
    policy: line.policy,
  });
}

/** What a read's limiter writes, each at most once in a process for an organization: a read served because it could not
 *  be judged, by its cause, and the first refusal. A line for each read would let one flood buy a log write for each
 *  request. */
export type ReadLimitLine = LineOrganization &
  (
    | { readonly kind: "served-unjudged"; readonly cause: UnavailableCause }
    | { readonly kind: "refused"; readonly policy: string }
  );

const announcedReadLines = new Set<string>();

export function reportReadLimitOnce(line: ReadLimitLine): void {
  const { organizationId } = line;
  const identity = line.kind === "refused" ? "refused" : `served:${line.cause}`;
  if (!claimFirstLine(announcedReadLines, organizationId, identity)) return;
  if (line.kind === "refused") {
    emitDesignLogLine("warn", {
      event: "design-read-refused",
      organizationId,
      refusalCode: READ_LIMIT_REACHED_CODE,
      status: LIMIT_REACHED_STATUS,
      policy: line.policy,
    });
    return;
  }
  emitDesignLogLine("warn", {
    event: "design-read-served-unjudged",
    organizationId,
    cause: line.cause,
  });
}

/** The presets table's reads logged by operation: `preset-list` and `preset-image` (public), `staff-preset-list`. */
export type PresetReadOperation =
  | "preset-list"
  | "preset-image"
  | "staff-preset-list";

const announcedPresetReadFailures = new Set<string>();

/**
 * A preset read that failed, answered as "no presets" or a 404 and so invisible to the customer. Anyone can drive these
 * reads with any query and no cookie, so a missing table or grant must not buy a line for every request: one line for a
 * process, an organization, an operation and an error's name. The line carries that name and nothing else: not the message, which a
 * driver fills with endpoint detail, and not the code, the query or the id.
 */
export function reportPresetReadFailureOnce({
  organizationId,
  operation,
  error,
}: PresetReadFailure): void {
  announcePresetReadFailureOnce(organizationId, operation, errorNameOf(error));
}

export interface PresetReadFailure extends LineOrganization {
  readonly operation: PresetReadOperation;
  readonly error: unknown;
}

/** What the staff list's line names a library past its ceiling by: no error is thrown, so no error names it. */
const TOO_MANY_PRESETS_NAME = "TooManyPresets";

/**
 * The staff list found more live presets than it answers (M13 P-10) and answered `503`. Written once for a process and an organization, so
 * a screen that keeps asking buys no line for each request, and told apart from an outage by its name. It carries no
 * count and nothing of a preset: the runbook says how to hide or delete from the console.
 */
export function reportStaffPresetListTooManyOnce({
  organizationId,
}: LineOrganization): void {
  announcePresetReadFailureOnce(
    organizationId,
    "staff-preset-list",
    TOO_MANY_PRESETS_NAME,
  );
}

function announcePresetReadFailureOnce(
  organizationId: LoggedOrganization,
  operation: PresetReadOperation,
  errorName: string,
): void {
  const identity = `${operation}:${errorName}`;
  if (!claimFirstLine(announcedPresetReadFailures, organizationId, identity)) {
    return;
  }
  emitDesignLogLine("error", {
    event: "preset-read-failed",
    organizationId,
    operation,
    errorName,
  });
}

/** The rows a listing could not show: documents this build cannot migrate, and snapshots over the listing's byte bound. */
export interface UnlistedPresetCounts extends LineOrganization {
  readonly unreadableCount: number;
  readonly oversizedCount: number;
}

const announcedUnlistedPresetCounts = new Set<string>();

/**
 * Written when either count is not zero, once for a process, an organization and a pair of counts: a row that stays unreadable would
 * otherwise be a line for every listing near it. Two counts and nothing of the rows: the repository keeps no id, name
 * or document of an unreadable one (`PresetListing`).
 */
export function reportUnlistedPresetsOnce(counts: UnlistedPresetCounts): void {
  const { organizationId, unreadableCount, oversizedCount } = counts;
  if (unreadableCount === 0 && oversizedCount === 0) return;
  const identity = `${String(unreadableCount)}:${String(oversizedCount)}`;
  if (
    !claimFirstLine(announcedUnlistedPresetCounts, organizationId, identity)
  ) {
    return;
  }
  emitDesignLogLine("warn", {
    event: "preset-listing-incomplete",
    organizationId,
    unreadableCount,
    oversizedCount,
  });
}

/** The one line an e2e policy writes, made from the flag's own name, and true of each twin alike: its figure is not the
 *  production one. */
export const E2E_MINT_POLICY_NOTICE =
  `rate limit: an e2e policy is in use (${E2E_RATE_LIMIT_POLICY_FLAG}); ` +
  "its figure is not the production one";

let hasAnnouncedE2ePolicy = false;

/** Written once in a process, when any e2e twin first decides a request. */
export function reportE2ePolicyInUse(): void {
  if (hasAnnouncedE2ePolicy) return;
  hasAnnouncedE2ePolicy = true;
  emitDesignLogLine("warn", {
    event: "rate-limit-policy-notice",
    message: E2E_MINT_POLICY_NOTICE,
  });
}

export interface UnreadableDesignLine extends LineOrganization {
  readonly operation: DesignOperation;
  readonly reason: string;
}

/**
 * A stored row that would not validate on the way out: the server's problem, so the response says only that the
 * design could not be loaded. The operation is a parameter because `designErrorResponse` maps this failure on both
 * paths, and a fixed `load` would mislabel the field a log search filters on.
 */
export function reportUnreadableDesign({
  organizationId,
  operation,
  reason,
}: UnreadableDesignLine): void {
  emitDesignLogLine("error", {
    event: "design-row-unreadable",
    organizationId,
    operation,
    reason: safeText(reason),
  });
}

export interface RejectedBodyLine extends LineOrganization {
  readonly reason: string;
}

/**
 * An incoming save payload refused by the schema, a warning as in `reportDesignRefusal`. The one line a caller can
 * drive with a body it wrote, so `safeText`'s bound is what stops one cheap request buying a large log write.
 */
export function reportRejectedBody({
  organizationId,
  reason,
}: RejectedBodyLine): void {
  emitDesignLogLine("warn", {
    event: "design-payload-rejected",
    organizationId,
    // Only the write path validates an incoming body; the load path parses nothing a caller sent.
    operation: "save",
    reason: safeText(reason),
  });
}

/**
 * The only transport choice in this module: `console` with a structured second argument, which is what the
 * platform captures and a log drain parses. An error tracker replaces this function's body.
 */
function emitDesignLogLine(
  severity: "warn" | "error",
  line: Readonly<Record<string, string | number>>,
): void {
  const write = severity === "error" ? console.error : console.warn;
  writeOrNothing(write, line);
}

/** What the transport is, structurally: a label and a line, and no answer. */
type DesignLogTransport = (
  label: string,
  line: Readonly<Record<string, string | number>>,
) => void;

/**
 * The write may not throw, as no read in this module may (see `readPropertyOrNothing`): a diagnostic that can fail
 * replaces the error it exists to explain. Without the guard a throwing transport would make `designErrorResponse`
 * lose the `NeonDbError`, and the 403 and 400 helpers throw where they owe a response. Silent by necessity: the
 * only thing left to report a failed report with is the transport that just failed.
 */
function writeOrNothing(
  write: DesignLogTransport,
  line: Readonly<Record<string, string | number>>,
): void {
  try {
    write(DESIGN_LOG_LABEL, line);
  } catch {
    // See above: nothing to fall back to, and nothing may escape.
  }
}

/** Grepped for in a platform log view, so it is one literal and not assembled. */
const DESIGN_LOG_LABEL = "[designs]";

/**
 * Every read of a thrown value goes through here, and none may throw: a diagnostic that can fail replaces the error
 * it exists to explain. `name`, `code` and `message` are ordinary properties, but a thrown value this application
 * did not construct may define any of them as a throwing getter or a non-string.
 */
function readPropertyOrNothing(error: unknown, property: string): unknown {
  try {
    return (error as Record<string, unknown> | null | undefined)?.[property];
  } catch {
    return undefined;
  }
}

/** The name every `Error` answers to when its own `name` is unreadable or not a string; a named absence would read
 *  as an error type that does not exist. */
const UNNAMED_ERROR = "Error";

function errorNameOf(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const name = readPropertyOrNothing(error, "name");
  return typeof name === "string" ? name : UNNAMED_ERROR;
}

/**
 * `NeonDbError` carries the SQLSTATE here, such as `42703` for an undefined column: the most diagnostic field. A
 * `ScopedExecutorError` carries none of its own, so its reduced cause's code stands in for it (ADR 0146): the design
 * stores throw that type, and a line must still say `42P01` rather than `unavailable`.
 */
function errorCodeOf(error: unknown): string {
  const code =
    readPropertyOrNothing(error, "code") ?? reducedCauseCodeOf(error);
  return typeof code === "string" || typeof code === "number"
    ? String(code)
    : UNAVAILABLE;
}

function reducedCauseCodeOf(error: unknown): unknown {
  if (!(error instanceof ScopedExecutorError)) return undefined;
  return readPropertyOrNothing(readPropertyOrNothing(error, "cause"), "code");
}

/**
 * Redacted first and bounded second: bounding truncates, and truncating a connection string leaves the half that
 * carries the credential. Only a real `Error` is quoted: a plain object with a `message` has no provenance, and
 * quoting it would let anything that reaches a `throw` choose what this application logs. Name and code are still
 * reported.
 */
function safeReasonOf(error: unknown): string {
  if (!(error instanceof Error)) return UNAVAILABLE;
  const message = readPropertyOrNothing(error, "message");
  if (typeof message !== "string") return UNAVAILABLE;
  return safeText(message);
}

/** Redacted first and bounded second, for every free-text field this module writes: one function, so the ordering
 *  is stated once. */
function safeText(message: string): string {
  return boundedFailureReason(redactFromFirstUrl(message));
}

function redactFromFirstUrl(text: string): string {
  const urlStart = URL_START.exec(text);
  return urlStart === null
    ? text
    : `${text.slice(0, urlStart.index)}${REDACTED_URL}`;
}
