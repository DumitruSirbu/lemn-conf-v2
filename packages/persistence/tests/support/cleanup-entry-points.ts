// W9-6 (D14): which functions delete rows for tests, found in source text so a new one turns the census red. Pure
// functions over text: the census test reads the files and feeds them in, and its sabotage cases feed synthetic text.

const EXPORTED_FUNCTION = /^export\s+(?:async\s+)?function\s+(\w+)/gm;
const DELETE_STATEMENT = /\bdelete\s+from\b/i;
/** A function in this repository's format ends at the first closing brace alone in column 0 (`}>` is a return type). */
const END_OF_FUNCTION = /\n\}(?:\n|$)/;
const IMPORT_OR_REEXPORT =
  /\b(?:import|export)\s+(type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g;
const PERSISTENCE_PACKAGE = "@lemnaria/persistence";

interface ExportedFunction {
  readonly name: string;
  readonly body: string;
}

/** The exported functions of one file with their text, from `export function` to the closing brace in column 0. */
export function exportedFunctionsOf(source: string): ExportedFunction[] {
  return [...source.matchAll(EXPORTED_FUNCTION)].map((match) => {
    const start = match.index;
    const rest = source.slice(start);
    const end = rest.search(END_OF_FUNCTION);
    return {
      name: String(match[1]),
      body: end === -1 ? rest : rest.slice(0, end),
    };
  });
}

/**
 * The exported functions that delete rows: those whose text holds `delete from`, and then those that call one of them,
 * across every source handed in. A helper that only reads, such as `findDesignIdsForTests`, is not among them even when
 * it shares a file with one that deletes.
 */
export function deletingExportsOf(sources: readonly string[]): string[] {
  const exported = sources.flatMap(exportedFunctionsOf);
  const deleting = new Set(
    exported
      .filter(({ body }) => DELETE_STATEMENT.test(body))
      .map(({ name }) => name),
  );
  let grew = true;
  while (grew) {
    grew = false;
    for (const { name, body } of exported) {
      if (!deleting.has(name) && callsAnyOf(body, deleting)) {
        deleting.add(name);
        grew = true;
      }
    }
  }
  return [...deleting].sort();
}

function callsAnyOf(body: string, names: ReadonlySet<string>): boolean {
  return [...names].some((name) => new RegExp(`\\b${name}\\(`).test(body));
}

/** The relative specifiers a file imports or re-exports from, values and types alike. */
export function relativeSpecifiersOf(source: string): string[] {
  return [...source.matchAll(IMPORT_OR_REEXPORT)]
    .map((match) => String(match[3]))
    .filter((specifier) => specifier.startsWith("."));
}

/** The names a file imports as values from `@lemnaria/persistence`: `import type` and `type` specifiers are left out. */
export function persistenceValueImportsOf(source: string): string[] {
  return [...source.matchAll(IMPORT_OR_REEXPORT)]
    .filter(
      (match) => match[1] === undefined && match[3] === PERSISTENCE_PACKAGE,
    )
    .flatMap((match) => String(match[2]).split(","))
    .map((specifier) => specifier.trim())
    .filter((specifier) => specifier !== "" && !specifier.startsWith("type "))
    .map((specifier) => String(specifier.split(/\s+as\s+/)[0]));
}
