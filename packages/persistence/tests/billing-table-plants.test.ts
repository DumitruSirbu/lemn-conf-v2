import {
  isValidCreditAmount,
  isValidIdempotencyKey,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  BILLING_PLANT_ACCOUNT_ID,
  BILLING_PLANT_CREDITS,
  BILLING_PLANT_GRANT_KEY,
  billingPlantStatements,
} from "./support/billing-table-plants.js";

describe("the billing table plants", () => {
  it("plant one row in each billing table, each naming the organization last", () => {
    const statements = billingPlantStatements(7);

    expect(
      statements.map(
        (statement) => /^\s*insert into (\w+)/.exec(statement)?.[1],
      ),
    ).toEqual([
      "credit_ledger_entries",
      "credit_balances",
      "payment_intents",
      "provider_events",
    ]);
    for (const statement of statements) {
      expect(statement).toMatch(/organization_id\)\s+values \(.*, 7\)\s*$/s);
    }
  });

  it("carry values the checks accept, and a balance equal to the one grant", () => {
    const [entry, balance] = billingPlantStatements(7);

    expect(BILLING_PLANT_ACCOUNT_ID).toMatch(/^[A-Za-z0-9_-]{21}$/);
    expect(isValidIdempotencyKey(BILLING_PLANT_GRANT_KEY)).toBe(true);
    expect(isValidCreditAmount(BILLING_PLANT_CREDITS)).toBe(true);
    expect(entry).toContain(`'grant', ${String(BILLING_PLANT_CREDITS)}, 7)`);
    expect(balance).toContain(
      `'${BILLING_PLANT_ACCOUNT_ID}', ${String(BILLING_PLANT_CREDITS)}, 7)`,
    );
  });

  // Both keys are global (ADR 0200 d3): a value two organizations' plants shared would refuse the second plant.
  it("give each organization its own payment id and its own event key", () => {
    const [, , intent, event] = billingPlantStatements(7);

    expect(intent).toContain("'bill-plant-payment-7'");
    expect(event).toContain("'bill-plant-event-7'");
    expect(billingPlantStatements(8)[2]).toContain("'bill-plant-payment-8'");
    expect(billingPlantStatements(8)[3]).toContain("'bill-plant-event-8'");
  });

  it.each([1, 2, 0, -3, 2.5, Number.NaN])(
    "refuse %s, which is no test organization",
    (id) => {
      expect(() => billingPlantStatements(id)).toThrow(
        /a test plants rows for a test organization \(id 3 or more\)/,
      );
    },
  );
});
