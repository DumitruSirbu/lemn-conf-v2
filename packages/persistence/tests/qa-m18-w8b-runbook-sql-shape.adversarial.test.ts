import { describe, expect, it } from "vitest";

import {
  collapseWhitespace,
  fencedBlocksOf,
  readRepositoryFile,
  textBetween,
} from "./support/m18-runbook-text.js";

/**
 * M18 W8b adversarial QA, no database. The break-glass generator and the deploy-order catalogue query are SQL that an
 * operator runs under pressure, and the shipped text tests check only that fragments of them exist
 * (`m18-break-glass-runbook.test.ts`, `m18-deploy-order-runbook.test.ts`). Mutating the SQL in a scratch copy showed
 * eleven edits that left every shipped test green: dropping the generator's STOP rows from its output (a silent, empty
 * answer where the runbook says to stop on a `STOP:` line), inverting the no-`organization_id` STOP, weakening the
 * disable's post-check to `relrowsecurity` alone (a table left forced and not enabled would pass), and seven edits of the
 * catalogue query, among them the one that lets a listed table with no row security drop out of its rows so that 26
 * rows read as all true. Each statement below is written out by hand and compared with the runbook's text with the
 * whitespace collapsed, like the window block of the deploy-order test: a change to either is a deliberate edit of both.
 * What the SQL does on real rows is `qa-m18-w8b-guard-drift-and-break-glass.live.test.ts`'s.
 */
const BREAK_GLASS = readRepositoryFile("docs/runbooks/m18-break-glass.md");
const DEPLOY_ORDER = readRepositoryFile("docs/runbooks/m18-deploy-order.md");

const ACTUAL_AND_MISMATCH =
  "actual as ( select c.relname::text as table_name, exists ( select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'organization_id' and a.attnum > 0 and not a.attisdropped ) as has_organization_id from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p') and (c.relrowsecurity or c.relforcerowsecurity) ), mismatch as ( select 'STOP: ' || a.table_name || ' has row security and is not in 0054''s list' as line, a.table_name from actual a where a.table_name not in (select table_name from expected) and a.table_name not in (select table_name from expected_later) union all select 'STOP: ' || e.table_name || ' is in 0054''s list and has no row security' as line, e.table_name from expected e where e.table_name not in (select table_name from actual) union all select 'STOP: ' || l.table_name || ' exists, is in the later list and has no row security' as line, l.table_name from expected_later l where to_regclass('public.' || l.table_name) is not null and l.table_name not in (select table_name from actual) union all select 'STOP: ' || a.table_name || ' has no organization_id column' as line, a.table_name from actual a where not a.has_organization_id ) ";

const EMITTED_HEAD =
  "select line from ( select 0 as sort_group, m.table_name, m.line from mismatch m union all select 1, a.table_name, format('alter table public.%I no force row level security;', a.table_name) from actual a where not exists (select 1 from mismatch) union all select 2, a.table_name, format('alter table public.%I disable row level security;', a.table_name) from actual a where not exists (select 1 from mismatch) ";
const EMITTED_SET_DEFAULT =
  "union all select 3, a.table_name, format('alter table public.%I alter column organization_id set default 2;', a.table_name) from actual a where not exists (select 1 from mismatch) and a.table_name not in (select table_name from expected_later) ";
const EMITTED_TAIL = ") as emitted order by table_name, sort_group";

const GENERATOR_TAILS = [
  ["before-0055", ACTUAL_AND_MISMATCH + EMITTED_HEAD + EMITTED_TAIL],
  [
    "after-0055",
    ACTUAL_AND_MISMATCH + EMITTED_HEAD + EMITTED_SET_DEFAULT + EMITTED_TAIL,
  ],
] as const;

const POST_CHECK_ENABLED_OR_FORCED =
  "select c.relname, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p') and (c.relrowsecurity or c.relforcerowsecurity)";
const POST_CHECK_DEFAULT_IS_2 =
  "select c.relname, pg_get_expr(d.adbin, d.adrelid) as column_default from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where n.nspname = 'public' and c.relkind in ('r', 'p') and a.attname = 'organization_id' and not a.attisdropped and c.relname not in ('organization_domains', 'organization_settings', 'organization_signups', 'daily_allowance_usage', 'account_premium_passes', 'credit_ledger_entries', 'credit_balances', 'payment_intents', 'provider_events') and pg_get_expr(d.adbin, d.adrelid) is distinct from '2'";

const CATALOGUE_QUERY_TAIL =
  "catalogue as ( select c.oid, c.relname::text as table_name, c.relrowsecurity, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p') ), policies as ( select polrelid, count(*) as policy_count, bool_and(polname = 'organization_isolation' and polcmd = '*' and polpermissive and polroles = '{0}'::oid[] and pg_get_expr(polqual, polrelid) = '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS \"nullif\"))' and pg_get_expr(polwithcheck, polrelid) = '(organization_id = ( SELECT (NULLIF(current_setting(''app.org_id''::text, true), ''''::text))::bigint AS \"nullif\"))') as policy_is_expected from pg_policy group by polrelid ) select coalesce(e.table_name, k.table_name) as table_name, e.table_name is not null as is_listed, k.relrowsecurity, k.relforcerowsecurity, coalesce(p.policy_count, 0) as policy_count, case when e.table_name is null then not k.relrowsecurity and not k.relforcerowsecurity and coalesce(p.policy_count, 0) = 0 else coalesce(k.relrowsecurity and k.relforcerowsecurity and p.policy_count = 1 and p.policy_is_expected, false) end as is_as_expected from expected e full join catalogue k on k.table_name = e.table_name left join policies p on p.polrelid = k.oid where e.table_name is not null or k.relrowsecurity or k.relforcerowsecurity or p.policy_count > 0 order by is_listed desc, table_name";

function generatorOf(form: string): string {
  return collapseWhitespace(
    textBetween(
      BREAK_GLASS,
      `-- begin break-glass-generator ${form}`,
      `-- end break-glass-generator ${form}`,
    ),
  );
}

function tailFrom(text: string, marker: string): string {
  const at = text.indexOf(marker);
  if (at === -1) throw new Error(`no ${marker} in the text`);
  return text.slice(at);
}

function sqlBlocksOf(text: string): string[] {
  return fencedBlocksOf(text).map(collapseWhitespace);
}

describe("the break-glass generators, from their catalogue CTE to their last clause", () => {
  it.each(GENERATOR_TAILS)(
    "%s: is exactly the reviewed text, so no STOP row, STOP condition or emitting guard can be edited out unseen",
    (form, expectedTail) => {
      expect(tailFrom(generatorOf(form), "actual as (")).toBe(expectedTail);
    },
  );

  it("the two forms differ in nothing but the third emitted statement, so the before-0055 form cannot drift alone", () => {
    const before = tailFrom(generatorOf("before-0055"), "actual as (");
    const after = tailFrom(generatorOf("after-0055"), "actual as (");

    expect(after.replace(EMITTED_SET_DEFAULT, "")).toBe(before);
  });

  it("emits a STOP line for every mismatch row: the final select reads the mismatch CTE as its first branch", () => {
    for (const form of ["before-0055", "after-0055"]) {
      expect(generatorOf(form)).toContain(
        "select 0 as sort_group, m.table_name, m.line from mismatch m union all",
      );
    }
  });
});

describe("the disable's post-checks, read from the runbook", () => {
  const postChecks = sqlBlocksOf(
    textBetween(
      BREAK_GLASS,
      "### Post-check: nothing left enabled or forced",
      "### Re-enable:",
    ),
  );

  it("holds exactly the two queries, and the first reports a table that is enabled or forced, never one alone", () => {
    expect(postChecks).toEqual([
      POST_CHECK_ENABLED_OR_FORCED,
      POST_CHECK_DEFAULT_IS_2,
    ]);
  });
});

describe("the deploy-order catalogue query, from its catalogue CTE to its last clause", () => {
  const [query] = sqlBlocksOf(
    textBetween(
      DEPLOY_ORDER,
      "<!-- begin catalogue-check -->",
      "<!-- end catalogue-check -->",
    ),
  );

  it("is exactly the reviewed text: it starts from the literal list, keeps a listed table with no row security as a false row, and judges every policy attribute", () => {
    expect(tailFrom(query ?? "", "catalogue as (")).toBe(CATALOGUE_QUERY_TAIL);
  });

  it("reads from the literal list through a full join, so a listed table the catalogue does not hold still has a row", () => {
    expect(query).toContain(
      "from expected e full join catalogue k on k.table_name = e.table_name",
    );
    expect(query).toContain(
      "where e.table_name is not null or k.relrowsecurity",
    );
  });
});
