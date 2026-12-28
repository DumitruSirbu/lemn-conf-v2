import { describe, expect, it } from "vitest";

import { getDailyAllowanceStore } from "@/lib/server/entitlement/daily-allowance-store-instance";
import { getPremiumPassStore } from "@/lib/server/entitlement/premium-pass-store-instance";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";

import {
  CONSUMER,
  LEMNARIA,
} from "../lib/server/organization/directory-for-tests";

import {
  registerConsumerStores,
  serveRequestsAsConsumerOrganization,
} from "./request-world";
import { resetRequestWorld } from "./request-world-state";

const NOT_A_CONSUMER =
  /not a consumer: no allowance or pass store may be asked/;

describe("the consumer stores of the request world", () => {
  it("throws from both getters for an organization no test registered as a consumer", () => {
    expect(() => getDailyAllowanceStore(LEMNARIA.id)).toThrow(NOT_A_CONSUMER);
    expect(() => getPremiumPassStore(LEMNARIA.id)).toThrow(NOT_A_CONSUMER);
  });

  it("answers the registered stores for the organization a test registered, and still throws for another", () => {
    const registered = registerConsumerStores(CONSUMER.id);

    expect(getDailyAllowanceStore(CONSUMER.id)).toBe(
      registered.dailyAllowanceStore,
    );
    expect(getPremiumPassStore(CONSUMER.id)).toBe(registered.premiumPassStore);
    expect(() => getDailyAllowanceStore(LEMNARIA.id)).toThrow(NOT_A_CONSUMER);
    expect(() => getPremiumPassStore(LEMNARIA.id)).toThrow(NOT_A_CONSUMER);
  });

  it("forgets a registration when the world is reset, so one test's consumer is not the next test's", () => {
    registerConsumerStores(CONSUMER.id);

    resetRequestWorld();

    expect(() => getDailyAllowanceStore(CONSUMER.id)).toThrow(NOT_A_CONSUMER);
    expect(() => getPremiumPassStore(CONSUMER.id)).toThrow(NOT_A_CONSUMER);
  });

  it("makes the pass a test plants readable through the registered pass store", async () => {
    const { premiumPassTables } = registerConsumerStores(CONSUMER.id);
    const accountId = "a".repeat(21);
    premiumPassTables.plant(CONSUMER.id, accountId, new Date(1_000));

    const reading = await getPremiumPassStore(CONSUMER.id).expiryOf(accountId);

    expect(reading).toEqual({ kind: "expires", expiresAt: new Date(1_000) });
  });

  it("serves the requests of a test as the consumer organization, which holds both stores", async () => {
    const registered = serveRequestsAsConsumerOrganization();

    const organization = await resolveRequestOrganization();

    expect(organization).toMatchObject({ id: CONSUMER.id, kind: "consumer" });
    expect(getDailyAllowanceStore(CONSUMER.id)).toBe(
      registered.dailyAllowanceStore,
    );
  });
});
