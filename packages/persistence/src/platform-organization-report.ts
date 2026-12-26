import {
  MigrationTargetMismatchError,
  describeErrorType,
  isPrintableFailure,
} from "./migration-errors.js";
import type {
  ListedOrganization,
  PlatformRefusal,
  PlatformResult,
  SignUpCounts,
  StatusAction,
} from "./platform-organization.js";
import type { Organization } from "./organization-directory.js";

/** Every printed line starts with this, then the database the run reached (plan D2). */
const LINE_PREFIX = "[platform-org]";

/** What a change leaves true for a while: a server reads the directory at most this often, and measured 30.8 s once. */
const FOLLOW_NOTICE =
  "a server picks the change up usually within about half a minute; until then a page may still answer as before.";

/** A character that is not printable text: a control, a format character (bidi, zero-width), a separator but the plain
 *  space, an unassigned or private code point, and whatever a terminal may swallow as invisible. */
const NOT_PRINTABLE = /(?! )[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/gu;

/**
 * Text a stranger typed, as one JSON string with every character outside printable text written as `\uXXXX` per UTF-16
 * unit (plan D7). JSON alone leaves the C1 controls, bidi marks, zero-width characters and U+2028 as they are, and a
 * terminal acts on those.
 */
export function quoteStrangerText(text: string): string {
  return JSON.stringify(text).replace(NOT_PRINTABLE, escapeEveryUnit);
}

function escapeEveryUnit(characters: string): string {
  return Array.from(
    { length: characters.length },
    (_, index) =>
      `\\u${characters.charCodeAt(index).toString(16).padStart(4, "0")}`,
  ).join("");
}

const PLAIN_WORD = /^[a-z0-9_-]{1,64}$/;

/** A slug, kind or status is a short word by the table's own checks; one that is not is quoted like a name. */
function wordOf(text: string): string {
  return PLAIN_WORD.test(text) ? text : quoteStrangerText(text);
}

/** The lines a finished run prints, each naming the database reached and none holding a connection or a person's data
 *  but the display name, quoted. */
export function describePlatformResult(
  result: PlatformResult,
  databaseName: string,
): string[] {
  const say = (text: string): string =>
    `${LINE_PREFIX} ${databaseName}: ${text}`;
  switch (result.kind) {
    case "listed":
      return describeListing(result.organizations, say);
    case "changed":
      return [say(describeChange(result)), say(FOLLOW_NOTICE)];
    case "unchanged":
      return [say(describeUnchanged(result.action, result.organization))];
    case "refused":
      return [say(describeRefusal(result))];
    case "signups-pruned":
      return [say(describePrune(result))];
  }
}

function describeListing(
  organizations: readonly ListedOrganization[],
  say: (text: string) => string,
): string[] {
  return [
    say(`${String(organizations.length)} organizations.`),
    ...organizations.map((organization) => say(describeListed(organization))),
  ];
}

function describeListed(organization: ListedOrganization): string {
  const fallback = organization.isFallback ? " fallback" : "";
  const { id, slug, kind, status, displayName } = organization;
  return `${String(id)} ${wordOf(slug)} ${wordOf(kind)} ${wordOf(status)}${fallback} ${quoteStrangerText(displayName)}`;
}

const PAST_TENSE: Readonly<Record<StatusAction, string>> = {
  suspend: "suspended",
  reactivate: "reactivated",
};

const STATE_OF: Readonly<Record<StatusAction, string>> = {
  suspend: "suspended",
  reactivate: "active",
};

function describeChange(
  result: Extract<PlatformResult, { kind: "changed" }>,
): string {
  const { action, organization, statusAfter } = result;
  return `${PAST_TENSE[action]} ${describeOrganization(organization)}: ${wordOf(organization.status)} -> ${wordOf(statusAfter)}.`;
}

function describeUnchanged(
  action: StatusAction,
  organization: Organization,
): string {
  return `${describeOrganization(organization)} is already ${STATE_OF[action]}; nothing was written.`;
}

function describeOrganization(organization: Organization): string {
  return `organization ${String(organization.id)} ${wordOf(organization.slug)} ${quoteStrangerText(organization.displayName)}`;
}

const REFUSAL_TEXT: Readonly<Record<PlatformRefusal, string>> = {
  "wrong-database":
    "the server answered as a database other than the one this run reached by name, so nothing was written.",
  "unknown-organization":
    "no organization has that slug, so nothing was written.",
  fallback:
    "that organization is the fallback for unmapped hosts, and suspending it would leave a deployment serving nobody, so nothing was written.",
  "not-a-manufacturer":
    "that organization is not a manufacturer, so nothing was written.",
  "unknown-status":
    "that organization's status is neither active nor suspended, so nothing was written.",
};

function describeRefusal(
  result: Extract<PlatformResult, { kind: "refused" }>,
): string {
  const { action, reason, organization } = result;
  const subject =
    organization === undefined ? "" : ` ${describeOrganization(organization)}:`;
  return `${action} refused:${subject} ${REFUSAL_TEXT[reason]}`;
}

function describePrune(
  result: Extract<PlatformResult, { kind: "signups-pruned" }>,
): string {
  const { before, removed, after } = result;
  return (
    `expire-signups: before ${describeCounts(before)}; removed ${String(removed)}; after ${describeCounts(after)}. ` +
    "A consumed sign-up is kept for 7 days."
  );
}

function describeCounts({ live, expired, consumed }: SignUpCounts): string {
  return `live ${String(live)}, expired ${String(expired)}, consumed ${String(consumed)}`;
}

/** The refusal of `migration-target.ts` ends with an example that runs `migrate`, which nobody here asked for. */
const NOT_A_MIGRATION =
  " An example above that names the migration command is not for this run: do not run it, and run platform:org again instead.";

/** The one line a failed run prints. Never the error object or its `cause`: a driver error's properties are where a
 *  connection string hides. */
export function describePlatformFailure(error: unknown): string {
  if (!isPrintableFailure(error)) {
    return `${LINE_PREFIX} the command failed with an unexpected ${describeErrorType(error)}.`;
  }
  const correction =
    error instanceof MigrationTargetMismatchError ? NOT_A_MIGRATION : "";
  return `${LINE_PREFIX} ${error.name}: ${error.message}${correction}`;
}

/** Whether the run ends the process with exit 1: a refusal. A done or already-done action and a list end with 0. */
export function isRefusal(result: PlatformResult): boolean {
  return result.kind === "refused";
}
