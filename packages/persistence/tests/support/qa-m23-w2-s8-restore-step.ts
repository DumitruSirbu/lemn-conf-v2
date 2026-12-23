import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
export const LINE_PLACEHOLDER = "<record line as base64>";
export const SETTINGS_TABLE = "organization_settings";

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

/** What `base64` prints with no line breaks, which is what the runbook's pipeline hands the operator. */
export const base64Of = (value: string): string =>
  Buffer.from(value, "utf8").toString("base64");

/** The block as an operator fills it: the organization id three times and the record's line, encoded, once. */
export function filledRestoreStep(
  recordLine: string,
  organization: number,
  encode: (value: string) => string = base64Of,
): string {
  return filledWithLiteral(encode(recordLine), organization);
}

/** The block with exactly this text between the quotes of the line's placeholder, whatever it is. */
export function filledWithLiteral(
  literal: string,
  organization: number,
): string {
  return STEP.replaceAll(
    ORGANIZATION_PLACEHOLDER,
    String(organization),
  ).replace(LINE_PLACEHOLDER, () => literal);
}

// ---------------------------------------------------------------------------------------------------------------------
// The runbook's two shell commands, run as written
// ---------------------------------------------------------------------------------------------------------------------

const EXPORT_FILE_PLACEHOLDER = "<export file>";

/** The `bash` block of the section: the count of the record's lines, then the line itself, encoded. */
function commandBlockLines(): { count: string; encode: string } {
  const block = fencedBlocksOf(
    textBetween(
      RUNBOOK,
      "**M23 wave W2 S8 (written",
      "<!-- begin settings-restore -->",
    ),
  ).find((candidate) => candidate.includes(EXPORT_FILE_PLACEHOLDER));
  const lines = (block ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const count = lines.find((line) => line.startsWith("grep -c "));
  const encode = lines.find((line) => line.includes("| base64"));
  if (count === undefined || encode === undefined) {
    throw new Error("the runbook's export commands were not found");
  }
  return { count, encode };
}

export interface RanCommands {
  /** The count the first command printed, as text with its line break removed. */
  readonly count: string;
  /** What the second printed, whole, so a line break in it is seen. */
  readonly encoded: string;
}

/** Writes `fileText` to a temporary file and runs the runbook's two commands on it, as `bash` would for an operator. */
export function ranRunbookCommandsOn(
  fileText: string,
  locale?: string,
): RanCommands {
  const directory = mkdtempSync(join(tmpdir(), "qa-m23-w2-s8-"));
  try {
    const path = join(directory, "export.ndjson");
    writeFileSync(path, fileText, "utf8");
    const { count, encode } = commandBlockLines();
    const run = (command: string): string =>
      spawnSync(
        "bash",
        ["-c", command.replace(EXPORT_FILE_PLACEHOLDER, `'${path}'`)],
        {
          encoding: "utf8",
          env:
            locale === undefined
              ? process.env
              : { ...process.env, LC_ALL: locale },
        },
      ).stdout;
    return { count: run(count).replace(/\n$/, ""), encoded: run(encode) };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * How `decode(text, 'base64')` then `convert_from(..., 'UTF8')` read a literal, from the documented behaviour of both:
 * carriage return, newline, space and tab are ignored; any other character outside the alphabet, a missing or
 * misplaced `=`, and a length that is not whole groups are errors; the bytes must be well-formed UTF-8 and hold no NUL.
 */
export function textOfBase64Literal(
  literal: string,
):
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "error"; readonly why: string } {
  const squeezed = literal.replace(/[\r\n \t]/g, "");
  if (
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
      squeezed,
    )
  ) {
    return { kind: "error", why: "invalid base64" };
  }
  const bytes = Buffer.from(squeezed, "base64");
  if (bytes.includes(0))
    return { kind: "error", why: "invalid byte sequence 0x00" };
  try {
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    return { kind: "text", text };
  } catch {
    return { kind: "error", why: "invalid byte sequence for encoding UTF8" };
  }
}

/** What the filled step does for a literal pasted between the placeholder's quotes: decode, then read as the line. */
export function restoreOutcomeOfLiteral(
  literal: string,
  organization: number,
): RestoreOutcome {
  const decoded = textOfBase64Literal(literal);
  if (decoded.kind === "error") return decoded;
  return restoreOutcome(decoded.text, organization);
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
  if (holdsLoneSurrogate(record)) {
    throw new StatementError("Unicode surrogate escape without its pair");
  }
  if (textOfKey(record, "table") !== SETTINGS_TABLE)
    return { kind: "zero-rows" };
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

const LONE_SURROGATE =
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** jsonb refuses a `\ud800` escape with no low surrogate after it (and the reverse): no text can hold one. */
function holdsLoneSurrogate(value: unknown): boolean {
  if (typeof value === "string") return LONE_SURROGATE.test(value);
  if (Array.isArray(value)) return value.some(holdsLoneSurrogate);
  if (isRecord(value)) {
    return Object.entries(value).some(
      ([key, member]) => LONE_SURROGATE.test(key) || holdsLoneSurrogate(member),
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
