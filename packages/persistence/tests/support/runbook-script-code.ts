import { runInNewContext } from "node:vm";

import ts from "typescript";

/** The scripts of `design-db-restore.md` a test runs as written, each named by the comment on its first line. */
export type RunbookScript =
  | "restore-designs-from-backup.mts"
  | "restore-presets-from-backup.mts"
  | "drill-counts.mts";

/** The text of one script, from its first-line comment to the fence that closes it. */
export function scriptTextOf(markdown: string, script: RunbookScript): string {
  const from = markdown.indexOf(`// ${script}\n`);
  if (from < 0) throw new Error(`The runbook holds no script ${script}`);
  return markdown.slice(from, markdown.indexOf("\n```\n", from));
}

/** The declaration that begins with `start` (a function or a class head), through its closing brace. */
export function blockStartingAt(script: string, start: string): string {
  const from = script.indexOf(start);
  if (from < 0) throw new Error(`The script holds no ${start}`);
  const brace = script.indexOf("{", from + start.length - 1);
  return script.slice(from, matchingBraceEnd(script, brace));
}

function matchingBraceEnd(source: string, openingBrace: number): number {
  let depth = 0;
  for (let at = openingBrace; at < source.length; at += 1) {
    if (source[at] === "{") depth += 1;
    if (source[at] === "}") depth -= 1;
    if (depth === 0) return at + 1;
  }
  throw new Error("The block has no closing brace");
}

/** The script without its imports and its entry point (`await main()`), so that its declarations can be evaluated. */
export function declarationsOf(script: string): string {
  const entryPoint = script.search(/^await main\(/m);
  const withoutEntryPoint =
    entryPoint < 0 ? script : script.slice(0, entryPoint);
  return withoutEntryPoint.replace(/^import .*$/gm, "");
}

/** Strips the types of `source` and evaluates it, answering the value of `expression` in its scope. */
export function evaluatedIn(
  source: string,
  expression: string,
  globals: object = {},
): unknown {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  });
  return runInNewContext(`${outputText}\n${expression};`, {
    JSON,
    Error,
    Object,
    ...globals,
  });
}
