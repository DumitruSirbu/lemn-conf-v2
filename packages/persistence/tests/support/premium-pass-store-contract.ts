import { describe, expect, it } from "vitest";

import { NO_PREMIUM_PASS } from "../../src/premium-pass-store.js";
import type { PremiumPassStore } from "../../src/premium-pass-store.js";

/** A whole millisecond, so a read that rounds to the second or the microsecond is seen. */
const PLANTED_INSTANT = new Date("2031-05-17T08:09:10.123Z");
const ANOTHER_INSTANT = new Date("2032-01-02T03:04:05.678Z");
const ENDED_INSTANT = new Date("2001-01-01T00:00:00.000Z");

/** Whose side of the database a pass is planted on. */
export type PassHolder = "own" | "rival";

export interface PremiumPassStoreContractSubject {
  /** A store bound to one organization, over the database the rival's store shares. */
  readonly createStore: () => PremiumPassStore;
  /** A store bound to another organization of the same database. */
  readonly createRivalStore: () => PremiumPassStore;
  /** An account id no earlier test used. */
  readonly newAccountId: () => string;
  /** Puts a pass in the table for the holder's organization, replacing the account's; no store writes one. */
  readonly plant: (
    holder: PassHolder,
    accountId: string,
    expiresAt: Date,
  ) => Promise<void>;
}

/** What a `PremiumPassStore` promises, asserted once and run against the fake and against the Neon store. */
export function describePremiumPassStoreContract({
  createStore,
  createRivalStore,
  newAccountId,
  plant,
}: PremiumPassStoreContractSubject): void {
  describe("expiryOf", () => {
    it("answers the special case for an account with no pass, never null or undefined", async () => {
      const reading = await createStore().expiryOf(newAccountId());

      expect(reading).toBe(NO_PREMIUM_PASS);
      expect(reading).toEqual({ kind: "none" });
    });

    it("answers the planted instant to the millisecond", async () => {
      const accountId = newAccountId();
      await plant("own", accountId, PLANTED_INSTANT);

      const reading = await createStore().expiryOf(accountId);

      expect(reading.kind).toBe("expires");
      expect(reading.kind === "expires" && reading.expiresAt).toBeInstanceOf(
        Date,
      );
      expect(reading.kind === "expires" && reading.expiresAt.getTime()).toBe(
        PLANTED_INSTANT.getTime(),
      );
    });

    it("answers an instant already past as it is stored, since judging it is the caller's", async () => {
      const accountId = newAccountId();
      await plant("own", accountId, ENDED_INSTANT);

      const reading = await createStore().expiryOf(accountId);

      expect(reading).toEqual({ kind: "expires", expiresAt: ENDED_INSTANT });
    });

    it("answers the latest pass when the account's pass is replaced", async () => {
      const accountId = newAccountId();
      await plant("own", accountId, PLANTED_INSTANT);
      await plant("own", accountId, ANOTHER_INSTANT);

      const reading = await createStore().expiryOf(accountId);

      expect(reading).toEqual({ kind: "expires", expiresAt: ANOTHER_INSTANT });
    });

    it("does not give one account another's pass", async () => {
      const [held, other] = [newAccountId(), newAccountId()];
      await plant("own", held, PLANTED_INSTANT);

      expect(await createStore().expiryOf(other)).toBe(NO_PREMIUM_PASS);
    });

    it("hands out a fresh date on each read, so a caller's change to one never reaches the next", async () => {
      const accountId = newAccountId();
      await plant("own", accountId, PLANTED_INSTANT);
      const store = createStore();
      const first = await store.expiryOf(accountId);
      if (first.kind === "expires") first.expiresAt.setTime(0);

      const second = await store.expiryOf(accountId);

      expect(second).toEqual({ kind: "expires", expiresAt: PLANTED_INSTANT });
    });

    it.each([
      ["an account id of the wrong shape", "short"],
      [
        "an account id with a character outside the alphabet",
        `${"a".repeat(20)}!`,
      ],
    ])("refuses %s, leaving the id out of the message", async (_label, bad) => {
      const refusal = await createStore()
        .expiryOf(bad)
        .catch((error: unknown) => error as Error);

      expect(refusal).toBeInstanceOf(Error);
      expect((refusal as Error).message).toMatch(/Refusing/);
      expect((refusal as Error).message).not.toContain(bad);
    });
  });

  describe("two organizations", () => {
    it("answers no pass in the other organization for a pass planted in this one", async () => {
      const accountId = newAccountId();
      await plant("own", accountId, PLANTED_INSTANT);

      expect(await createRivalStore().expiryOf(accountId)).toBe(
        NO_PREMIUM_PASS,
      );
    });

    it("answers each organization its own pass for the same account id", async () => {
      const accountId = newAccountId();
      await plant("own", accountId, PLANTED_INSTANT);
      await plant("rival", accountId, ANOTHER_INSTANT);

      const [own, rival] = [
        await createStore().expiryOf(accountId),
        await createRivalStore().expiryOf(accountId),
      ];

      expect([own, rival]).toEqual([
        { kind: "expires", expiresAt: PLANTED_INSTANT },
        { kind: "expires", expiresAt: ANOTHER_INSTANT },
      ]);
    });
  });
}
