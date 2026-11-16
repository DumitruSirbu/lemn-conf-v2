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

/** The statements of `privilegeStatementsOf` that give a privilege: the `GRANT`s, in order. */
export function grantStatementsOf(text: string): string[] {
  return privilegeStatementsOf(text).filter((statement) =>
    /^grant\s/i.test(statement),
  );
}

/** The statements of `privilegeStatementsOf` that take a privilege away: the `REVOKE`s, in order. A runbook's rollback
 *  is one, so a test reads it apart from the grant it undoes. */
export function revokeStatementsOf(text: string): string[] {
  return privilegeStatementsOf(text).filter((statement) =>
    /^revoke\s/i.test(statement),
  );
}
