/**
 * What the text tests of the migrations `0061`, `0062` and `0064` to `0067` share. It reaches no database, so the files
 * that import it stay offline.
 */
const ORGANIZATION_EXPRESSION =
  "(select nullif(current_setting('app.org_id', true), '')::bigint)";

/** A file's comment lines as one line of text, so that a phrase wrapped over two lines still reads. */
export function headerOf(sql: string): string {
  return sql
    .split("\n")
    .filter((line) => line.startsWith("--"))
    .map((line) => line.replace(/^--\s?/, ""))
    .join(" ")
    .replace(/\s+/g, " ");
}

/**
 * The statements that give a tenant table its row security, written out by hand and in `executableStatementsOf`'s form:
 * the policy guard, row security enabled and forced, and the canonical policy.
 */
export function rowSecurityStatements(
  version: number,
  table: string,
): readonly string[] {
  const fileNumber = String(version).padStart(4, "0");
  return [
    `do $$ begin if exists (select 1 from pg_policy where polrelid = '${table}'::regclass and polname <> 'organization_isolation') then raise exception '${fileNumber}: ${table} holds a policy other than organization_isolation'; end if; end $$`,
    `alter table ${table} enable row level security`,
    `alter table ${table} force row level security`,
    `drop policy if exists organization_isolation on ${table}`,
    `create policy organization_isolation on ${table} as permissive for all to public using (organization_id = ${ORGANIZATION_EXPRESSION}) with check (organization_id = ${ORGANIZATION_EXPRESSION})`,
  ];
}
