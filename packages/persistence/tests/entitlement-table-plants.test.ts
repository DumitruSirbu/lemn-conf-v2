import { describe, expect, it } from "vitest";

import {
  ENTITLEMENT_PLANT_ACCOUNT_ID,
  ENTITLEMENT_PLANT_DAY,
  ENTITLEMENT_PLANT_EXPIRES_AT,
  entitlementPlantStatements,
} from "./support/entitlement-table-plants.js";

const ACCOUNT_ID_SHAPE = /^[A-Za-z0-9_-]{21}$/;

describe("the entitlement table plants", () => {
  it("plant one row in each of the two tables, each naming the organization last", () => {
    const statements = entitlementPlantStatements(7);

    expect(
      statements.map(
        (statement) => /^\s*insert into (\w+)/.exec(statement)?.[1],
      ),
    ).toEqual(["daily_allowance_usage", "account_premium_passes"]);
    for (const statement of statements) {
      expect(statement).toMatch(/organization_id\)\s+values \(.*, 7\)\s*$/s);
    }
  });

  it("carry an account id of the checked shape, a real day, a used count of at least one and an expiry in range", () => {
    const [usage, pass] = entitlementPlantStatements(7);

    expect(ENTITLEMENT_PLANT_ACCOUNT_ID).toMatch(ACCOUNT_ID_SHAPE);
    expect(Number.isNaN(Date.parse(`${ENTITLEMENT_PLANT_DAY}T00:00:00Z`))).toBe(
      false,
    );
    expect(usage).toContain(
      `values ('${ENTITLEMENT_PLANT_ACCOUNT_ID}', '${ENTITLEMENT_PLANT_DAY}', 1, 7)`,
    );
    expect(pass).toContain(
      `values ('${ENTITLEMENT_PLANT_ACCOUNT_ID}', '${ENTITLEMENT_PLANT_EXPIRES_AT}', 7)`,
    );
    const expiresAt = Date.parse(
      ENTITLEMENT_PLANT_EXPIRES_AT.replace(" ", "T").replace("+00", "Z"),
    );
    expect(expiresAt).toBeGreaterThanOrEqual(Date.UTC(2000, 0, 1));
    expect(expiresAt).toBeLessThan(Date.UTC(9999, 11, 31));
  });

  it.each([1, 2])(
    "refuse organization %i before any statement is made",
    (id) => {
      expect(() => entitlementPlantStatements(id)).toThrow(
        /a test plants rows for a test organization \(id 3 or more\)/,
      );
    },
  );

  it.each([0, -3, 2.5, Number.NaN])(
    "refuse %s, which is no test organization id",
    (id) => {
      expect(() => entitlementPlantStatements(id)).toThrow(
        /a test plants rows for a test organization \(id 3 or more\)/,
      );
    },
  );

  it("accept organization 3, the first test organization", () => {
    expect(entitlementPlantStatements(3)).toHaveLength(2);
  });
});
