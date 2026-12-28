import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonPremiumPassStore } from "../src/neon-premium-pass-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  NO_PREMIUM_PASS,
  PremiumPassStoreError,
} from "../src/premium-pass-store.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  emptyReply,
  sentStatements,
} from "./support/neon-store-driver-failures.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

const ORGANIZATION = parseOrganizationId(3);
const ACCOUNT_ID = "A".repeat(21);
const EXPIRY = new Date("2031-05-17T08:09:10.123Z");
const FIRST_BACKOFF_MS = 500;

function newStore(): NeonPremiumPassStore {
  return new NeonPremiumPassStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

beforeEach(resetQueryDriver);

afterEach(() => {
  vi.useRealTimers();
});

describe("NeonPremiumPassStore.expiryOf", () => {
  it("sends one read under the store's organization with no isolation level named", async () => {
    answerQueryWith([{ expires_at: EXPIRY }]);

    await newStore().expiryOf(ACCOUNT_ID);

    expect(sentStatements()).toHaveLength(1);
    expect(sentStatements()[0]?.values).toEqual([ORGANIZATION, ACCOUNT_ID]);
    expect(queryDriver.transactions[0]?.options).toBeUndefined();
  });

  it.each([
    ["a date", EXPIRY],
    ["text the driver did not parse", EXPIRY.toISOString()],
  ])(
    "answers the instant when the driver hands back %s",
    async (_label, stored) => {
      answerQueryWith([{ expires_at: stored }]);

      expect(await newStore().expiryOf(ACCOUNT_ID)).toEqual({
        kind: "expires",
        expiresAt: EXPIRY,
      });
    },
  );

  it("answers the frozen special case when the account has no row, never null", async () => {
    answerQueryWith([]);

    const reading = await newStore().expiryOf(ACCOUNT_ID);

    expect(reading).toBe(NO_PREMIUM_PASS);
    expect(Object.isFrozen(NO_PREMIUM_PASS)).toBe(true);
  });

  it.each([
    ["two rows", [{ expires_at: EXPIRY }, { expires_at: EXPIRY }]],
    ["an instant that is null", [{ expires_at: null }]],
    ["an instant that is a number", [{ expires_at: 0 }]],
    ["an instant that is text no date reads", [{ expires_at: "infinity" }]],
    ["an invalid date", [{ expires_at: new Date(NaN) }]],
    ["a row without the instant", [{}]],
    ["a row that is null", [null]],
    ["a reply that is not a list of rows", { rows: [] }],
  ])("rejects with the typed error on %s", async (_label, reply) => {
    answerQueryWith(reply);

    const error = await rejectionOf(newStore().expiryOf(ACCOUNT_ID));

    expect(error).toBeInstanceOf(PremiumPassStoreError);
    expect((error as PremiumPassStoreError).operation).toBe(
      "read a premium pass",
    );
  });

  it("repeats a read after an empty reply and after a cold-start refusal", async () => {
    vi.useFakeTimers();
    failQueryWith(emptyReply());
    failQueryWith(
      new NeonDbError(
        'Server error (HTTP status 500): {"message":"Couldn\'t connect to compute node","neon:retryable":true}',
      ),
    );
    answerQueryWith([{ expires_at: EXPIRY }]);

    const pending = newStore().expiryOf(ACCOUNT_ID);
    await vi.advanceTimersByTimeAsync(FIRST_BACKOFF_MS * 4);

    expect(await pending).toEqual({ kind: "expires", expiresAt: EXPIRY });
    expect(sentStatements()).toHaveLength(3);
  });

  it("refuses an account id of the wrong shape before any statement is sent", async () => {
    await expect(newStore().expiryOf("short")).rejects.toThrow(/Refusing/);

    expect(queryDriver.transactions).toHaveLength(0);
  });
});
