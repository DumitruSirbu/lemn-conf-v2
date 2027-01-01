// Offline: the 32 inserts that W9-2's owner arm sends (no-default.live.test.ts) each name their table and no organization, and they cover the 32 listed tenant tables both ways. The live arm asserts a not-null refusal on `organization_id`, which is only a finding if the statement was the one it was meant to be.
import { describe, expect, it } from "vitest";

import {
  insertsWithoutOrganization,
  singletonTableNames,
} from "./support/no-default-inserts.js";
import { INSERT_STATEMENTS } from "./support/tenant-insert-probes.js";
import { TENANT_TABLES } from "./support/tenant-tables.js";

describe("the inserts that omit organization_id (W9-2)", () => {
  const inserts = insertsWithoutOrganization();

  it("are one per tenant table, in the hand-written list's order, both ways", () => {
    expect(inserts.map(({ table }) => table)).toEqual([...TENANT_TABLES]);
    expect(inserts).toHaveLength(32);
  });

  it.each(inserts)(
    "$table: inserts into its own table, and names neither organization_id nor a placeholder for it",
    ({ table, statement }) => {
      expect(statement).toMatch(new RegExp(`^insert into ${table} \\(`));
      expect(statement.replace(`insert into ${table} `, "")).not.toMatch(
        /organization/,
      );
      expect(statement).not.toMatch(/__/);
      expect(statement).not.toMatch(/\bon conflict\b/);
    },
  );

  it("are the role's probe statements cut of their organization for the 25 tables the role can insert into: the column and the value are gone and nothing else", () => {
    for (const { table, statement: probe } of INSERT_STATEMENTS) {
      const cut = inserts.find((entry) => entry.table === table)?.statement;
      const named = probe("7");

      expect(cut, table).toBe(
        named.replace(", organization_id)", ")").replace(", 7)", ")"),
      );
    }
  });

  it("are written out by hand for the five singleton tables, organization_settings and account_premium_passes, which the probe list leaves out", () => {
    const probed = INSERT_STATEMENTS.map(({ table }) => table);
    const writtenByHand = [
      ...singletonTableNames(),
      "organization_settings",
      "account_premium_passes",
    ];

    expect(singletonTableNames()).toHaveLength(5);
    expect(
      singletonTableNames().filter((table) => probed.includes(table)),
    ).toEqual([]);
    expect(
      inserts
        .filter(({ statement }) => statement.includes("(singleton,"))
        .map(({ table }) => table),
    ).toEqual(
      TENANT_TABLES.filter(
        (table) =>
          !probed.includes(table) &&
          table !== "organization_settings" &&
          table !== "account_premium_passes",
      ),
    );
    expect(TENANT_TABLES.filter((table) => !probed.includes(table))).toEqual(
      writtenByHand.sort(byPositionIn(TENANT_TABLES)),
    );
  });
});

function byPositionIn(order: readonly string[]) {
  return (left: string, right: string): number =>
    order.indexOf(left) - order.indexOf(right);
}
