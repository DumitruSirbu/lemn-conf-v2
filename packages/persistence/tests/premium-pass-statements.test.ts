import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { expiryOfStatement } from "../src/premium-pass-statements.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";

const ORGANIZATION = parseOrganizationId(73_171);
const ACCOUNT_ID = "A".repeat(21);

describe("expiryOfStatement", () => {
  it("is pinned in full: this organization's row of the account, read, never written", async () => {
    const statements = await statementsBuiltUnder(ORGANIZATION, (scope) => [
      expiryOfStatement(scope, ACCOUNT_ID),
    ]);

    expect(statements).toHaveLength(1);
    expect(statements[0]?.text.replace(/\s+/g, " ").trim()).toBe(
      "select expires_at from account_premium_passes " +
        "where organization_id = ?::bigint and account_id = ?::text",
    );
    expect(statements[0]?.values).toEqual([ORGANIZATION, ACCOUNT_ID]);
  });
});
