/** A statement that gives, takes away or re-routes privileges, wherever the text sits (a fence of any language, an
 *  indented line, a lower-case word, a comment). Prose such as "Never grant `INSERT`" has a backtick and matches nothing. */
const PRIVILEGE_STATEMENT =
  /\b(?:grant\s+(?:select|insert|update|delete|truncate|references|trigger|all|usage|execute|app_designs)\b|revoke\s+\w|alter\s+default\s+privileges|alter\s+table\s+\S+\s+owner|alter\s+role)[^;]*;/gi;

/** Every privilege statement in `text`, whitespace collapsed to single spaces, in order. */
export function privilegeStatementsOf(text: string): string[] {
  return [...text.matchAll(PRIVILEGE_STATEMENT)].map(([found]) =>
    found.replace(/\s+/g, " ").trim(),
  );
}
