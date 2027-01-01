// M22 §13.2 D27's one ownership rule, over the fake intent store.
import type { FakePaymentIntentStore } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  readOwnPaymentIntent,
  readOwnProviderPaymentIntent,
} from "@/lib/server/payments/read-own-payment-intent";

import { ACME, CONSUMER } from "../organization/directory-for-tests";
import {
  holdPendingIntent,
  newBillingWorld,
  newIntent,
  type BillingWorld,
  type HeldPayment,
} from "./payment-callback-world";

const doubles = vi.hoisted(() => ({ getPaymentIntentStore: vi.fn() }));

vi.mock("@/lib/server/payments/payment-intent-store-instance", () => ({
  getPaymentIntentStore: doubles.getPaymentIntentStore,
}));

let world: BillingWorld;
let store: FakePaymentIntentStore;
let held: HeldPayment;

beforeEach(async () => {
  world = newBillingWorld();
  store = world.storeOf(CONSUMER.id);
  doubles.getPaymentIntentStore
    .mockReset()
    .mockImplementation((organization: typeof CONSUMER.id) =>
      world.storeOf(organization),
    );
  held = await holdPendingIntent(store);
});

function own(order: unknown, accountId = held.accountId) {
  return { organization: CONSUMER.id, accountId, order };
}

describe("the caller's own intent", () => {
  it("is read by its reference, with or without a payment id and whatever its provider", async () => {
    const intent = { ...newIntent(), provider: "other" };
    await store.createPendingIntent(intent);

    const read = await readOwnPaymentIntent(
      own(intent.orderRef, intent.accountId),
    );

    expect(read).toEqual({ ...intent, status: "pending" });
  });

  it("is nothing for another account", async () => {
    const other = newIntent().accountId;

    expect(
      await readOwnPaymentIntent(own(held.orderRef, other)),
    ).toBeUndefined();
  });

  it("is nothing under another organization", async () => {
    const asked = { ...own(held.orderRef), organization: ACME.id };

    expect(await readOwnPaymentIntent(asked)).toBeUndefined();
  });

  it.each<[string, () => unknown]>([
    ["missing", () => undefined],
    ["repeated", () => [held.orderRef, held.orderRef]],
    ["a list of one", () => [held.orderRef]],
    ["a number", () => 1],
    ["an object", () => ({ orderRef: held.orderRef })],
  ])("asks no store for an order that is %s", async (_name, orderOf) => {
    expect(await readOwnPaymentIntent(own(orderOf()))).toBeUndefined();

    expect(doubles.getPaymentIntentStore).not.toHaveBeenCalled();
  });
});

describe("the caller's own intent with one provider", () => {
  it("is the intent that provider holds a payment for", async () => {
    const read = await readOwnProviderPaymentIntent(own(held.orderRef), "mock");

    expect(read?.providerPaymentId).toBe(held.providerPaymentId);
  });

  it("is nothing for another provider's intent", async () => {
    expect(
      await readOwnProviderPaymentIntent(own(held.orderRef), "other"),
    ).toBeUndefined();
  });

  it("is nothing for an intent with no payment id", async () => {
    const intent = newIntent();
    await store.createPendingIntent(intent);

    expect(
      await readOwnProviderPaymentIntent(
        own(intent.orderRef, intent.accountId),
        "mock",
      ),
    ).toBeUndefined();
  });

  it("is nothing for another account, though the provider is right", async () => {
    const other = newIntent().accountId;

    expect(
      await readOwnProviderPaymentIntent(own(held.orderRef, other), "mock"),
    ).toBeUndefined();
  });
});
