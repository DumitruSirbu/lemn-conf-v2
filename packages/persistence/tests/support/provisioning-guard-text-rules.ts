import { GUARDED_TABLES } from "./provisioning-guard-inserts.js";

/**
 * What migration `0060`'s text must say, read with its case kept and without the header: the rules of the guard,
 * each as a named finding, and the mutations of the text that each must turn into a finding. `executableStatementsOf`
 * lower-cases the whole file, so a check built on it cannot see that `'App_Provisioning'` names another role than the
 * one the guard is for; these rules read the raw text.
 *
 * The function is `SECURITY INVOKER` and returns the row at once for every role but `app_provisioning`; for that role it
 * refuses (`P0001`) unless the organization it names is one this transaction wrote, which is three conditions joined by
 * `and`, and only `and`.
 */
const FUNCTION_NAME =
  "public.refuse_provisioning_insert_for_an_existing_organization";
const TRIGGER_NAME = "provisioning_insert_guard";

const EXPECTED_DECLARATION =
  `create or replace function ${FUNCTION_NAME}() returns trigger language plpgsql security invoker ` +
  `set search_path = '' as $$ begin `;
const EXPECTED_FIRST_RULE =
  "if current_user <> 'app_provisioning' then return new; end if; ";
const EXPECTED_CONDITIONS: readonly string[] = [
  "organization_made_here.id = new.organization_id",
  "organization_made_here.xmin = pg_catalog.pg_current_xact_id()::pg_catalog.xid",
  "organization_made_here.created_at = pg_catalog.now()",
];
const EXPECTED_REFUSAL_TAIL =
  "then raise exception 'ADR 0201 decision 5: the provisioning role may add a row only for an organization ' " +
  "'created in this same transaction' using errcode = 'P0001'; end if; return new; end $$;";
const EXISTS_OPENING =
  "if not exists ( select 1 from public.organizations as organization_made_here where ";

export function triggerStatementFor(table: string): string {
  return (
    `create or replace trigger ${TRIGGER_NAME} before insert on public.${table} for each row ` +
    `execute function ${FUNCTION_NAME}();`
  );
}

/** The migration's code with its `--` header lines removed and every run of white space made one space. */
export function codeOfGuardMigration(sql: string): string {
  return sql
    .split("\n")
    .filter((line) => !line.startsWith("--"))
    .join("\n")
    .replace(/\s+/g, " ")
    .trim();
}

/** Empty when the text is the guard the ADR describes; otherwise one sentence for each rule it breaks. */
export function guardTextFindings(sql: string): string[] {
  const code = codeOfGuardMigration(sql);
  const functionEnd = code.indexOf("$$;", code.indexOf("$$") + 2);
  const functionText =
    functionEnd === -1 ? code : code.slice(0, functionEnd + 3);
  const triggerTexts =
    functionEnd === -1 ? [] : triggerTextsOf(code.slice(functionEnd + 3));
  return [...functionFindings(functionText), ...triggerFindings(triggerTexts)];
}

function triggerTextsOf(rest: string): string[] {
  return rest
    .split(";")
    .map((text) => text.trim())
    .filter((text) => text !== "")
    .map((text) => `${text};`);
}

function functionFindings(functionText: string): string[] {
  const findings: string[] = [];
  if (!functionText.startsWith(EXPECTED_DECLARATION)) {
    findings.push(
      "the declaration is not: trigger function, plpgsql, security invoker, empty search_path",
    );
  }
  const body = functionText.slice(EXPECTED_DECLARATION.length);
  if (!body.startsWith(EXPECTED_FIRST_RULE)) {
    findings.push(
      "the first rule is not: return the row at once unless current_user is exactly 'app_provisioning'",
    );
  }
  findings.push(...refusalFindings(body.slice(EXPECTED_FIRST_RULE.length)));
  return findings;
}

function refusalFindings(refusal: string): string[] {
  if (!refusal.startsWith(EXISTS_OPENING)) {
    return [
      "the refusal does not open with: if not exists (select 1 from public.organizations ...)",
    ];
  }
  const afterOpening = refusal.slice(EXISTS_OPENING.length);
  const closing = afterOpening.indexOf(" ) ");
  const conditions = (
    closing === -1 ? afterOpening : afterOpening.slice(0, closing)
  ).split(" and ");
  const findings: string[] = [];
  if (JSON.stringify(conditions) !== JSON.stringify(EXPECTED_CONDITIONS)) {
    findings.push(
      `the conditions are not exactly the three, joined by and: ${conditions.join(" | ")}`,
    );
  }
  if (
    closing === -1 ||
    afterOpening.slice(closing + 3) !== EXPECTED_REFUSAL_TAIL
  ) {
    findings.push(
      "the refusal does not end: raise P0001 with the rule's message, then return the row",
    );
  }
  return findings;
}

function triggerFindings(triggerTexts: readonly string[]): string[] {
  const expected = GUARDED_TABLES.map(triggerStatementFor);
  const findings: string[] = [];
  for (const statement of expected) {
    if (!triggerTexts.includes(statement)) {
      findings.push(`a trigger statement is missing or altered: ${statement}`);
    }
  }
  const surplus = triggerTexts.filter((text) => !expected.includes(text));
  if (surplus.length > 0) {
    findings.push(
      `a statement that is not one of the ten triggers: ${surplus.join(" / ")}`,
    );
  }
  return findings;
}

export interface GuardMutant {
  readonly name: string;
  readonly mutate: (sql: string) => string;
}

function replaceOnce(search: string | RegExp, replacement: string) {
  return (sql: string): string => sql.replace(search, replacement);
}

const conditionLine = (column: string): RegExp =>
  new RegExp(`\\n[ \\t]*and organization_made_here\\.${column} = [^\\n]*`);

/** One mutation per way the guard could be silently weakened, each named for what it changes. */
export const GUARD_MUTANTS: readonly GuardMutant[] = [
  {
    name: "drops the xmin condition",
    mutate: replaceOnce(conditionLine("xmin"), ""),
  },
  {
    name: "drops the created_at condition",
    mutate: replaceOnce(conditionLine("created_at"), ""),
  },
  {
    name: "drops the id condition",
    mutate: replaceOnce(
      /\n[ \t]*where organization_made_here\.id = new\.organization_id\n[ \t]*and /,
      "\n    where ",
    ),
  },
  {
    name: "joins the last two conditions by or",
    mutate: replaceOnce(
      "and organization_made_here.created_at",
      "or organization_made_here.created_at",
    ),
  },
  {
    name: "joins the first two conditions by or",
    mutate: replaceOnce(
      "and organization_made_here.xmin",
      "or organization_made_here.xmin",
    ),
  },
  {
    name: "is security definer",
    mutate: replaceOnce("security invoker", "security definer"),
  },
  {
    name: "names another role",
    mutate: replaceOnce("<> 'app_provisioning'", "<> 'app_provisioning_x'"),
  },
  {
    name: "names the role in another case",
    mutate: replaceOnce("<> 'app_provisioning'", "<> 'App_Provisioning'"),
  },
  {
    name: "reads session_user",
    mutate: replaceOnce("current_user <>", "session_user <>"),
  },
  {
    name: "returns null on the allowed path",
    mutate: replaceOnce(/return new;\nend\n\$\$;/, "return null;\nend\n$$$$;"),
  },
  {
    name: "returns null for every other role",
    mutate: replaceOnce("then\n    return new;", "then\n    return null;"),
  },
  {
    name: "has no pinned search_path",
    mutate: replaceOnce("\nset search_path = ''", ""),
  },
  {
    name: "has another search_path",
    mutate: replaceOnce("set search_path = ''", "set search_path = 'public'"),
  },
  {
    name: "raises another code",
    mutate: replaceOnce("errcode = 'P0001'", "errcode = '42501'"),
  },
  {
    name: "negates the existence test",
    mutate: replaceOnce("if not exists", "if exists"),
  },
  {
    name: "reads clock_timestamp instead of now",
    mutate: replaceOnce("pg_catalog.now()", "pg_catalog.clock_timestamp()"),
  },
  {
    name: "leaves now() unqualified",
    mutate: replaceOnce("= pg_catalog.now()", "= now()"),
  },
  {
    name: "compares with txid_current",
    mutate: replaceOnce(
      "pg_catalog.pg_current_xact_id()::pg_catalog.xid",
      "pg_catalog.txid_current()::pg_catalog.xid",
    ),
  },
  {
    name: "accepts a null organization_id",
    mutate: replaceOnce(
      "where organization_made_here.id = new.organization_id",
      "where organization_made_here.id is not distinct from new.organization_id",
    ),
  },
  {
    name: "makes one trigger statement-level",
    mutate: replaceOnce(
      /(before insert on public\.accounts\n\s+)for each row/,
      "$1for each statement",
    ),
  },
  {
    name: "makes one trigger an after trigger",
    mutate: replaceOnce(
      "before insert on public.accounts",
      "after insert on public.accounts",
    ),
  },
  {
    name: "makes one trigger also fire on update",
    mutate: replaceOnce(
      "before insert on public.accounts",
      "before insert or update on public.accounts",
    ),
  },
  {
    name: "gives one trigger a when clause",
    mutate: replaceOnce(
      /(before insert on public\.csp_report_cursor\n\s+for each row)/,
      "$1 when (new.organization_id <> 2)",
    ),
  },
  {
    name: "guards organization_signups too",
    mutate: (sql) =>
      `${sql}create or replace trigger ${TRIGGER_NAME} before insert on public.organization_signups\n  for each row execute function ${FUNCTION_NAME}();\n`,
  },
  ...GUARDED_TABLES.map(
    (table): GuardMutant => ({
      name: `has no trigger on ${table}`,
      mutate: replaceOnce(
        new RegExp(
          `create or replace trigger ${TRIGGER_NAME} before insert on public\\.${table}\\n[^\\n]*\\n`,
        ),
        "",
      ),
    }),
  ),
  ...GUARDED_TABLES.map(
    (table): GuardMutant => ({
      name: `names another function on ${table}`,
      mutate: replaceOnce(
        new RegExp(
          `(before insert on public\\.${table}\\n\\s+for each row execute function )public\\.refuse_provisioning_insert_for_an_existing_organization`,
        ),
        "$1pg_catalog.suppress_redundant_updates_trigger",
      ),
    }),
  ),
];
