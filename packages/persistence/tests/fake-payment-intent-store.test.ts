import { describe, expect, it } from "vitest";

import { FakePaymentIntentStore } from "../src/fake-payment-intent-store.js";
import { generateAccountId } from "../src/generate-account-id.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import { fakePaymentIntentSubject } from "./support/fake-payment-intent-subject.js";
import { describePaymentIntentStoreContract } from "./support/payment-intent-contract.js";

describe("FakePaymentIntentStore", () => {
  describePaymentIntentStoreContract(fakePaymentIntentSubject());

  it("does not let a caller change an intent through what it sent or read", async () => {
    const store = new FakePaymentIntentStore(FAKE_ORGANIZATION_A);
    const money = { amountMinor: 100, currency: "MDL" };
    const request = {
      accountId: generateAccountId(),
      orderRef: generateAccountId(),
      provider: "mock",
      packId: "starter",
      credits: 1,
      money,
    };
    await store.createPendingIntent(request);

    money.amountMinor = 999;
    const read = await store.findIntent(request.orderRef);

    expect(read?.money.amountMinor).toBe(100);
    expect(Object.isFrozen(read)).toBe(true);
    expect(Object.isFrozen(read?.money)).toBe(true);
  });
});
