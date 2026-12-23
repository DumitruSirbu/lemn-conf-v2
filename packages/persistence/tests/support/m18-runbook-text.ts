import { existsSync, readFileSync } from "node:fs";

const REPOSITORY_ROOT = new URL("../../../../", import.meta.url);

export function readRepositoryFile(relativePath: string): string {
  return readFileSync(new URL(relativePath, REPOSITORY_ROOT), "utf8");
}

export function repositoryFileExists(relativePath: string): boolean {
  return existsSync(new URL(relativePath, REPOSITORY_ROOT));
}

export const MIGRATION_0054_PATH =
  "packages/persistence/src/migrations/0054_enable_row_level_security.sql";

/** One run of whitespace becomes one space, so a sentence wrapped over several lines can be searched as one. */
export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * The tables migration `0054` enables and forces, read from the SQL file's own `force row level security` statements.
 * An independent source for every runbook list: it is not a list a runbook or a test wrote by hand.
 */
export function tablesForcedBy0054(): string[] {
  const raw = readRepositoryFile(MIGRATION_0054_PATH);
  return [
    ...raw.matchAll(/^alter table (\w+) force row level security;$/gm),
  ].map((match) => match[1] ?? "");
}

/** The quoted names of the first `values ( ... )` list in a SQL text: `values ('a'), ('b')` gives `a`, `b`. */
export function valuesListOf(sql: string): string[] {
  const values = /\bvalues\b([\s\S]*?)\n\s*\)\s*,/.exec(sql)?.[1];
  if (values === undefined) throw new Error("no values list found");
  return [...values.matchAll(/\(\s*'([^']+)'\s*\)/g)].map(
    (match) => match[1] ?? "",
  );
}

/** Every quoted name of every `values ( ... )` list in a SQL text that is followed by a `),` line, in order. */
export function allValuesListsOf(sql: string): string[] {
  return [...sql.matchAll(/\bvalues\b([\s\S]*?)\n\s*\)\s*,/g)].flatMap((list) =>
    [...(list[1] ?? "").matchAll(/\(\s*'([^']+)'\s*\)/g)].map(
      (match) => match[1] ?? "",
    ),
  );
}

export function sorted(names: readonly string[]): string[] {
  return [...names].sort();
}

/** Every fenced code block of a markdown text, in order, fences excluded. */
export function fencedBlocksOf(markdown: string): string[] {
  return [
    ...markdown.matchAll(/^[ \t]*```[a-z]*\n([\s\S]*?)^[ \t]*```$/gm),
  ].map((match) => match[1] ?? "");
}

/** The text between two marker lines, markers excluded. Throws when either is missing, so a sabotage cannot pass. */
export function textBetween(text: string, begin: string, end: string): string {
  const start = text.indexOf(begin);
  const stop = text.indexOf(end, start + begin.length);
  if (start === -1 || stop === -1) {
    throw new Error(`markers not found: ${begin} ... ${end}`);
  }
  return text.slice(start + begin.length, stop);
}
