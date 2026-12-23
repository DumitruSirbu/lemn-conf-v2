import {
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  textBetween,
} from "./m18-runbook-text.js";
import { tableAcceptsRow } from "./qa-m23-w2-s2-row-model.js";

/**
 * The settings restore step of `docs/runbooks/design-db-restore.md`, read as text, filled in as an operator fills it,
 * and run through a small model of how Postgres evaluates it. The model is argued from the documented behaviour of the
 * JSON operators and casts, not executed: no engine is available offline, and every claim built on it is labelled
 * inferred in the report.
 */
const RUNBOOK = readRepositoryFile("docs/runbooks/design-db-restore.md");
export const SECTION = collapseWhitespace(
  textBetween(
    RUNBOOK,
    "**M23 wave W2 S8 (written",
    "**Files written before M18 sit flat",
  ),
);
const STEP_BLOCK = textBetween(
  RUNBOOK,
  "<!-- begin settings-restore -->",
  "<!-- end settings-restore -->",
);

/** The statements of the block with its comment lines dropped and its whitespace collapsed. */
export const STEP = collapseWhitespace(
  fencedBlocksOf(STEP_BLOCK)
    .join("\n")
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n"),
);

export const ORGANIZATION_PLACEHOLDER = "<organization id>";
export const LINE_PLACEHOLDER = "<record line, single quotes doubled>";

export interface LexedSql {
  readonly literals: string[];
  /** The text outside every literal, each literal reduced to a pair of quotes. */
  readonly outside: string;
  readonly isTerminated: boolean;
}

/**
 * Single-quoted literals as Postgres reads them with `standard_conforming_strings` on, a doubled quote being the only
 * escape, or, with `backslashEscapes`, as it reads them with the setting off.
 */
export function lexedSql(sql: string, backslashEscapes = false): LexedSql {
  const literals: string[] = [];
  let outside = "";
  let position = 0;
  while (position < sql.length) {
    if (sql.charAt(position) !== "'") {
      outside += sql.charAt(position);
      position += 1;
      continue;
    }
    let value = "";
    position += 1;
    for (;;) {
      if (position >= sql.length) {
        return { literals, outside, isTerminated: false };
      }
      const here = sql.charAt(position);
      if (here === "'" && sql.charAt(position + 1) === "'") {
        value += "'";
        position += 2;
      } else if (here === "'") {
        position += 1;
        break;
      } else if (backslashEscapes && here === "\\") {
        value += sql.charAt(position + 1);
        position += 2;
      } else {
        value += here;
        position += 1;
      }
    }
    literals.push(value);
    outside += "''";
  }
  return { literals, outside, isTerminated: true };
}

/** The statements of the filled block, each with its literals masked. */
export function statementsOf(sql: string): string[] {
  return lexedSql(sql)
    .outside.split(";")
    .map((statement) => statement.trim())
    .filter((statement) => statement !== "");
}

const doubledQuotes = (value: string): string => value.replaceAll("'", "''");

/** The block as an operator fills it: the organization id three times and the record's whole line once. */
export function filledRestoreStep(
  recordLine: string,
  organization: number,
  quote: (value: string) => string = doubledQuotes,
): string {
  return STEP.replaceAll(
    ORGANIZATION_PLACEHOLDER,
    String(organization),
  ).replace(LINE_PLACEHOLDER, () => quote(recordLine));
}

// ---------------------------------------------------------------------------------------------------------------------
// A model of how Postgres evaluates the step's expressions
// ---------------------------------------------------------------------------------------------------------------------

export type RestoreOutcome =
  | { readonly kind: "updated"; readonly row: RestoredRow }
  | { readonly kind: "zero-rows" }
  | { readonly kind: "error"; readonly why: string };

export interface RestoredRow {
  readonly locales: (string | null)[];
  readonly defaultLocale: string | null;
  readonly displayName: string | null;
  readonly notificationAddress: string | null;
  readonly usesDeploymentNotificationAddress: boolean | null;
  readonly usesDeploymentShopPhone: boolean | null;
  readonly usesDeploymentOrigin: boolean | null;
}

/** A statement error of Postgres: the transaction is rolled back and no row is written. */
class StatementError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `jsonb ->> key`: SQL NULL for a missing key and for a JSON null alike, the JSON text for anything else. */
function textOfKey(saved: unknown, key: string): string | null {
  if (!isRecord(saved)) return null;
  const value = saved[key];
  if (value === undefined || value === null) return null;
  return typeof value === "string" ? value : JSON.stringify(value);
}

const TRUE_WORDS = ["true", "t", "yes", "y", "on", "1"];
const FALSE_WORDS = ["false", "f", "no", "n", "off", "0"];

/** `(saved ->> key)::boolean`: Postgres accepts these spellings, case-insensitively, and refuses the rest. */
function booleanOfKey(saved: unknown, key: string): boolean | null {
  const text = textOfKey(saved, key);
  if (text === null) return null;
  const word = text.trim().toLowerCase();
  if (TRUE_WORDS.includes(word)) return true;
  if (FALSE_WORDS.includes(word)) return false;
  throw new StatementError("invalid input syntax for type boolean");
}

/** `array(select jsonb_array_elements_text(saved -> 'locales'))`: a missing key is NULL, which yields no elements. */
function localesOf(saved: unknown): (string | null)[] {
  const value = isRecord(saved) ? saved["locales"] : undefined;
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new StatementError("cannot extract elements from a non-array");
  }
  return value.map((element: unknown) => {
    if (element === null) return null;
    return typeof element === "string" ? element : JSON.stringify(element);
  });
}

/**
 * What the filled block does to the row of `organization`, for a record line, as Postgres would read it: a line that is
 * not JSON, or holds `\u0000`, fails at the cast; `-> 'row'` of anything but an object holding it is NULL, which makes
 * the `where` false, as a missing `notification_address` does; the key comparison is on text; every column is then subject to its `not null` and to section 5.
 */
export function restoreOutcome(
  recordLine: string,
  organization: number,
): RestoreOutcome {
  try {
    return restoreOutcomeOrThrow(recordLine, organization);
  } catch (error) {
    if (error instanceof StatementError) {
      return { kind: "error", why: error.message };
    }
    throw error;
  }
}

function restoreOutcomeOrThrow(
  recordLine: string,
  organization: number,
): RestoreOutcome {
  const record = parsedJson(recordLine);
  if (holdsNul(record)) {
    throw new StatementError("\\u0000 cannot be converted to text");
  }
  const saved = isRecord(record) ? record["row"] : undefined;
  if (!isRecord(saved) || !Object.hasOwn(saved, "notification_address")) {
    return { kind: "zero-rows" };
  }
  if (textOfKey(saved, "organization_id") !== String(organization)) {
    return { kind: "zero-rows" };
  }
  const row: RestoredRow = {
    locales: localesOf(saved),
    defaultLocale: textOfKey(saved, "default_locale"),
    displayName: textOfKey(saved, "display_name"),
    notificationAddress: textOfKey(saved, "notification_address"),
    usesDeploymentNotificationAddress: booleanOfKey(
      saved,
      "uses_deployment_notification_address",
    ),
    usesDeploymentShopPhone: booleanOfKey(saved, "uses_deployment_shop_phone"),
    usesDeploymentOrigin: booleanOfKey(saved, "uses_deployment_origin"),
  };
  const refusal = refusalOf(row);
  if (refusal !== undefined) throw new StatementError(refusal);
  return { kind: "updated", row };
}

/** jsonb refuses a NUL in any string or key: it cannot be stored as text. */
function holdsNul(value: unknown): boolean {
  if (typeof value === "string") return value.includes("\u0000");
  if (Array.isArray(value)) return value.some(holdsNul);
  if (isRecord(value)) {
    return Object.entries(value).some(
      ([key, member]) => key.includes("\u0000") || holdsNul(member),
    );
  }
  return false;
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new StatementError("invalid input syntax for type json");
  }
}

function refusalOf(row: RestoredRow): string | undefined {
  const { defaultLocale, displayName, ...rest } = row;
  const notNull = [
    defaultLocale,
    displayName,
    rest.usesDeploymentNotificationAddress,
    rest.usesDeploymentShopPhone,
    rest.usesDeploymentOrigin,
  ];
  if (notNull.includes(null)) return "null value violates not-null constraint";
  const accepted = tableAcceptsRow({
    locales: rest.locales,
    defaultLocale,
    displayName,
    notificationAddress: rest.notificationAddress,
    usesDeploymentNotificationAddress: rest.usesDeploymentNotificationAddress,
    usesDeploymentShopPhone: rest.usesDeploymentShopPhone,
    usesDeploymentOrigin: rest.usesDeploymentOrigin,
  });
  return accepted ? undefined : "violates a check constraint of section 5";
}
