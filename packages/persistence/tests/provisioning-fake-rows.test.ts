import { describe, expect, it } from "vitest";

import { rowOfStep } from "../src/fake-provisioning-rows.js";
import type {
  InsertStepName,
  RowContext,
} from "../src/fake-provisioning-rows.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  PROVISIONING_STEPS,
  provisioningStatements,
} from "../src/provisioning-batch.js";
import type { ProvisioningInput } from "../src/provisioning-batch.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";

/**
 * The fakes' rows are the statements' rows. The contract suite runs on the fakes, so a fake that wrote a column the
 * statements do not, or another literal than they do, would let the suite pass for a store nobody runs. For every insert
 * of the batch: its columns are columns of the fake's row, the columns it leaves out are the ones the table defaults,
 * and each literal it writes is the value the fake's row holds.
 */
const ORGANIZATION = parseOrganizationId(424_242);
const INPUT: ProvisioningInput = {
  signUpId: "signUpIdForTheTest00",
  accountId: "accountIdForTheTest01",
  passwordHash:
    "$argon2id$v=19$m=1,t=1,p=1$c2VudGluZWxzYWx0c2VudGluZWw$c2VudGluZWxoYXNoc2VudGluZWw",
  consentVersion: "1.0",
  versionId: "versionIdForTheTest01",
  tenantApex: "tenants.example.test",
};
const CONTEXT: RowContext = {
  organizationId: ORGANIZATION,
  signUp: {
    slug: "acme",
    displayName: "Acme",
    email: "owner@acme.example.test",
    emailNormalForm: "owner@acme.example.test",
    locales: ["ro"],
    defaultLocale: "ro",
  },
  accountId: INPUT.accountId,
  passwordHash: INPUT.passwordHash,
  consentVersion: INPUT.consentVersion,
  versionId: INPUT.versionId,
  tenantApex: INPUT.tenantApex,
  nowMs: 1_000,
};

/** The columns a statement leaves to the table's default, which the fake's row writes with the default's value. */
const DEFAULTED: Readonly<Record<string, readonly string[]>> = {
  organizations: ["status", "is_fallback_for_unmapped_hosts", "created_at"],
  organization_settings: [
    "uses_deployment_notification_address",
    "uses_deployment_shop_phone",
    "uses_deployment_origin",
  ],
  translation_versions: ["published_by_account_id"],
};

const DEFAULT_VALUES: Readonly<Record<string, unknown>> = {
  status: "active",
  is_fallback_for_unmapped_hosts: false,
  uses_deployment_notification_address: false,
  uses_deployment_shop_phone: false,
  uses_deployment_origin: false,
  published_by_account_id: null,
  created_at: CONTEXT.nowMs,
};

interface ParsedInsert {
  readonly table: string;
  readonly columns: readonly string[];
  readonly values: readonly string[];
}

function parseInsert(text: string): ParsedInsert {
  const flat = text.replace(/\s+/g, " ").trim();
  const head = /^insert into (\w+) \(([^)]*)\) (values \(|select )/.exec(flat);
  if (head?.[1] === undefined || head[2] === undefined) {
    throw new Error(`not an insert of the batch: ${flat}`);
  }
  const rest = flat.slice(head[0].length);
  const list =
    head[3] === "values ("
      ? rest.replace(/\)$/, "")
      : rest.replace(/ from organization_signups.*$/, "");
  return {
    table: head[1],
    columns: head[2].split(",").map((column) => column.trim()),
    values: topLevelParts(list),
  };
}

function topLevelParts(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuote = false;
  let start = 0;
  for (let index = 0; index < list.length; index += 1) {
    const character = list.charAt(index);
    if (character === "'") inQuote = !inQuote;
    if (inQuote) continue;
    if (character === "(") depth += 1;
    if (character === ")") depth -= 1;
    if (character === "," && depth === 0) {
      parts.push(list.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(list.slice(start).trim());
  return parts;
}

/** The value a literal in the text stands for, or `undefined` when the text is a placeholder, a column or a function. */
function literalOf(text: string): { readonly value: unknown } | undefined {
  if (text === "true") return { value: true };
  if (text === "false") return { value: false };
  if (text === "null") return { value: null };
  if (/^-?\d+$/.test(text)) return { value: Number(text) };
  const quoted = /^'(.*)'(?:::jsonb)?$/.exec(text);
  if (quoted?.[1] === undefined) return undefined;
  return text.endsWith("::jsonb") ||
    quoted[1].startsWith("{") ||
    quoted[1].startsWith("[")
    ? { value: JSON.parse(quoted[1]) as unknown }
    : { value: quoted[1] };
}

async function theInserts(): Promise<
  readonly { step: InsertStepName; insert: ParsedInsert }[]
> {
  const statements = await statementsBuiltUnder(ORGANIZATION, (scope) => [
    ...provisioningStatements(scope, INPUT),
  ]);
  return PROVISIONING_STEPS.flatMap((step, index) => {
    const statement = statements[index];
    if (step.kind === "guard" || statement === undefined) return [];
    return [
      {
        step: step.name as InsertStepName,
        insert: parseInsert(statement.text),
      },
    ];
  });
}

describe("the fakes' rows against the statements' columns and literals", () => {
  it("covers every insert of the batch", async () => {
    expect((await theInserts()).length).toBe(11);
  });

  it("every column a statement writes is a column of the fake's row, and the fake's other columns are the table's defaults", async () => {
    for (const { step, insert } of await theInserts()) {
      const row = rowOfStep(step, CONTEXT);

      for (const column of insert.columns) {
        expect(Object.keys(row), `${insert.table}.${column}`).toContain(column);
      }
      const left = Object.keys(row).filter(
        (column) => !insert.columns.includes(column),
      );
      expect(left.sort(), insert.table).toEqual(
        [...(DEFAULTED[insert.table] ?? [])].sort(),
      );
      for (const column of left) {
        expect(row[column], `${insert.table}.${column}`).toEqual(
          DEFAULT_VALUES[column],
        );
      }
    }
  });

  it("every literal a statement writes is the value the fake's row holds", async () => {
    let literalsSeen = 0;
    for (const { step, insert } of await theInserts()) {
      const row = rowOfStep(step, CONTEXT);

      insert.columns.forEach((column, index) => {
        const literal = literalOf(insert.values[index] ?? "");
        if (literal === undefined) return;
        literalsSeen += 1;
        expect(row[column], `${insert.table}.${column}`).toEqual(literal.value);
      });
    }
    expect(literalsSeen).toBeGreaterThan(20);
  });

  it("every value a statement takes from the sign-up row or binds is one the fake's row holds, not null", async () => {
    for (const { step, insert } of await theInserts()) {
      const row = rowOfStep(step, CONTEXT);

      insert.columns.forEach((column, index) => {
        if (literalOf(insert.values[index] ?? "") !== undefined) return;
        expect(row[column], `${insert.table}.${column}`).not.toBeUndefined();
        expect(row[column], `${insert.table}.${column}`).not.toBeNull();
      });
    }
  });
});
