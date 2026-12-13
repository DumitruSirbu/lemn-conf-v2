/**
 * A stricter reading of "every reference to a tenant table names its organization" than `organization-scoping.ts`,
 * which counts `alias.organization_id = ?::bigint` over the whole statement: there, a second scoping of one alias offsets
 * a missing one of the same alias in another sub-select. This one reads each parenthesised block on its own: a reference
 * to a tenant table is scoped only by a predicate in the same block, at that block's own level.
 */
export const TENANT_TABLES = [
  "accounts",
  "account_email_tokens",
  "account_sessions",
  "designs",
  "design_share_links",
  "design_thumbnails",
  "design_notes",
] as const;

const NOT_ALIASES = new Set([
  "set",
  "on",
  "where",
  "for",
  "union",
  "join",
  "returning",
  "using",
  "left",
  "right",
  "inner",
  "cross",
  "order",
  "group",
  "limit",
  "select",
  "and",
  "or",
  "when",
  "then",
  "else",
  "end",
  "from",
  "values",
  "as",
  "not",
  "exists",
  "in",
]);

const ORGANIZATION_VALUE = "?::bigint";

export function normalisedSqlOf(text: string): string {
  return text
    .replace(/'[^']*'/g, "''")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

interface Reference {
  readonly verb: "insert into" | "update" | "from" | "join" | "delete from";
  readonly table: string;
  readonly alias: string | undefined;
  readonly position: number;
  readonly end: number;
}

const REFERENCE = new RegExp(
  `\\b(insert into|update|delete from|from|join) (${TENANT_TABLES.join("|")})\\b(?: as)?(?: ([a-z_][a-z0-9_]*))?`,
  "g",
);

function referencesIn(text: string): Reference[] {
  return [...text.matchAll(REFERENCE)].map((match) => {
    const [, verb, table, alias] = match;
    const candidate =
      alias !== undefined && !NOT_ALIASES.has(alias) ? alias : undefined;
    return {
      verb: verb as Reference["verb"],
      table: String(table),
      alias: candidate,
      position: match.index,
      end: match.index + String(verb).length + 1 + String(table).length,
    };
  });
}

/** Which block each character belongs to (0 is the top level); a parenthesis belongs to the block it opens or closes. */
function blockOfEachCharacter(text: string): number[] {
  const blockAt: number[] = [];
  const stack = [0];
  let nextBlock = 1;
  for (const character of text) {
    if (character === "(") {
      const opened = nextBlock;
      nextBlock += 1;
      stack.push(opened);
      blockAt.push(opened);
    } else if (character === ")") {
      blockAt.push(stack.length > 1 ? (stack.pop() ?? 0) : 0);
    } else {
      blockAt.push(stack.at(-1) ?? 0);
    }
  }
  return blockAt;
}

function ownTextOfBlock(
  text: string,
  blockAt: readonly number[],
  block: number,
): string {
  let own = "";
  for (let index = 0; index < text.length; index += 1) {
    own += blockAt[index] === block ? text.charAt(index) : " ";
  }
  return own;
}

function occurrencesOf(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

/** What is wrong with the way `rawText` scopes its tenant tables, each problem naming the table and the block. */
export function unscopedInBlocks(rawText: string): string[] {
  const text = normalisedSqlOf(rawText);
  const blockAt = blockOfEachCharacter(text);
  const references = referencesIn(text);
  const problems: string[] = [];
  const reads = new Map<
    number,
    { alias: string | undefined; table: string }[]
  >();
  for (const reference of references) {
    const block = blockAt[reference.position] ?? 0;
    if (reference.verb === "insert into") {
      const after = text.slice(reference.end);
      if (!/^ ?\( ?organization_id ?,/.test(after)) {
        problems.push(
          `insert into ${reference.table}: no organization_id first`,
        );
      }
      continue;
    }
    const held = reads.get(block) ?? [];
    held.push({ alias: reference.alias, table: reference.table });
    reads.set(block, held);
  }
  for (const [block, held] of reads) {
    const own = ownTextOfBlock(text, blockAt, block);
    const wanted = new Map<string, number>();
    for (const { alias, table } of held) {
      const key = alias ?? `<${table}>`;
      wanted.set(key, (wanted.get(key) ?? 0) + 1);
    }
    for (const [key, uses] of wanted) {
      const found = key.startsWith("<")
        ? countBare(own)
        : occurrencesOf(own, `${key}.organization_id = ${ORGANIZATION_VALUE}`);
      if (found < uses) {
        problems.push(
          `block ${String(block)}: ${key} read ${String(uses)} time(s), scoped ${String(found)}`,
        );
      }
    }
  }
  return problems;
}

function countBare(own: string): number {
  return [...own.matchAll(/(?<![a-z_.])organization_id = \?::bigint/g)].length;
}

/** Every place a statement says `organization_id = ?::bigint`, as the span of the whole comparison. */
export function organizationPredicatesIn(
  rawText: string,
): { text: string; start: number; end: number }[] {
  const text = normalisedSqlOf(rawText);
  return [...text.matchAll(/(?:[a-z_]+\.)?organization_id = \?::bigint/g)].map(
    (match) => ({
      text,
      start: match.index,
      end: match.index + match[0].length,
    }),
  );
}

/** `rawText` with its `occurrence`-th organization comparison replaced by `true`: a predicate someone deleted. */
export function withPredicateDeleted(
  rawText: string,
  occurrence: number,
): string {
  const found = organizationPredicatesIn(rawText)[occurrence];
  if (found === undefined) throw new Error("no such predicate");
  return `${found.text.slice(0, found.start)}true${found.text.slice(found.end)}`;
}
