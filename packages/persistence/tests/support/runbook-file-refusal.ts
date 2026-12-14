import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import ts from "typescript";

/** One parsed line of a backup file, with its 1-based position, as the runbook's restore script holds it. */
export interface NumberedLine {
  readonly lineNumber: number;
  readonly row: unknown;
}

export type FileRefusalOf = (
  lines: readonly NumberedLine[],
  organization: string,
) => string | undefined;

export const RESTORE_RUNBOOK = join(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "docs",
  "runbooks",
  "design-db-restore.md",
);

const REFUSAL_BLOCK =
  /^\/\/ begin file-refusal[^\n]*\n([\s\S]*?)^\/\/ end file-refusal$/m;

export function readRestoreRunbook(): string {
  return readFileSync(RESTORE_RUNBOOK, "utf8");
}

/**
 * The runbook's own `fileRefusalOf`, run as written. The restore script is text in a runbook, so a test that copied its
 * rule would pass while the runbook rotted; this takes the block between the script's `begin` and `end` markers out of the
 * markdown, strips its types and evaluates it. The block holds no import, which is what makes that possible.
 */
export function fileRefusalOfRunbook(markdown: string): FileRefusalOf {
  return evaluatedRefusal(refusalBlockOf(markdown));
}

/** The script a restore recipe is saved as, named by the comment on its first line: one runbook, two scripts. */
export type RestoreScript =
  | "restore-designs-from-backup.mts"
  | "restore-presets-from-backup.mts";

/** The text of the refusal block of one restore script, as written between its `begin` and `end` markers. */
export function refusalBlockOfScript(
  markdown: string,
  script: RestoreScript,
): string {
  const start = markdown.indexOf(`// ${script}\n`);
  if (start < 0) throw new Error(`The runbook holds no script ${script}`);
  return refusalBlockOf(markdown.slice(start));
}

/** The refusal of one restore script, run as written. */
export function fileRefusalOfScript(
  markdown: string,
  script: RestoreScript,
): FileRefusalOf {
  return evaluatedRefusal(refusalBlockOfScript(markdown, script));
}

function refusalBlockOf(markdown: string): string {
  const block = REFUSAL_BLOCK.exec(markdown)?.[1];
  if (block === undefined) {
    throw new Error("The runbook holds no file-refusal block to run");
  }
  return block;
}

function evaluatedRefusal(block: string): FileRefusalOf {
  const { outputText } = ts.transpileModule(block, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  });
  return runInNewContext(`${outputText}\nfileRefusalOf;`) as FileRefusalOf;
}

/** The text of an ndjson file as the restore script reads it: one numbered, parsed line per non-empty line. */
export function numberedLinesOf(ndjson: string): NumberedLine[] {
  return ndjson
    .split("\n")
    .flatMap((line, index) =>
      line.length === 0
        ? []
        : [{ lineNumber: index + 1, row: JSON.parse(line) as unknown }],
    );
}
