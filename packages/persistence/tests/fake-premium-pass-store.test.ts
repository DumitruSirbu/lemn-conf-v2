import { describe, expect, it } from "vitest";

import {
  FakePremiumPassStore,
  FakePremiumPassTables,
} from "../src/fake-premium-pass-store.js";
import { generateAccountId } from "../src/generate-account-id.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { describePremiumPassStoreContract } from "./support/premium-pass-store-contract.js";

describe("FakePremiumPassStore", () => {
  const tables = new FakePremiumPassTables();
  const holders = { own: FAKE_ORGANIZATION_A, rival: FAKE_ORGANIZATION_B };

  describePremiumPassStoreContract({
    createStore: () => new FakePremiumPassStore(FAKE_ORGANIZATION_A, tables),
    createRivalStore: () =>
      new FakePremiumPassStore(FAKE_ORGANIZATION_B, tables),
    newAccountId: generateAccountId,
    plant: (holder, accountId, expiresAt) => {
      tables.plant(holders[holder], accountId, expiresAt);
      return Promise.resolve();
    },
  });

  describe("plant, as the table's checks would refuse a row", () => {
    it("refuses an account id of the wrong shape and an instant that is no date", () => {
      const fresh = new FakePremiumPassTables();

      expect(() => {
        fresh.plant(FAKE_ORGANIZATION_A, "short", new Date());
      }).toThrow(/Refusing/);
      expect(() => {
        fresh.plant(FAKE_ORGANIZATION_A, generateAccountId(), new Date(NaN));
      }).toThrow(/Refusing/);
    });
  });
});
