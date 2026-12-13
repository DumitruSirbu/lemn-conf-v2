import { describe, expect, it } from "vitest";

import { FakeSessionStore } from "../src/fake-session-store.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import type {
  SessionAccount,
  SessionLookupRequest,
} from "../src/session-store.js";

/**
 * The fake's `findLiveWithoutRetry` has the Neon store's contract: `findLive`'s answer, and the deadline's refusal. It has
 * no transient failure to repeat, so "never repeats" is the Neon store's test alone.
 */
const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"a".repeat(22)}$${"b".repeat(43)}`;
const TOKEN_HASH = "c".repeat(64);
const ACCOUNT: SessionAccount = {
  id: "d".repeat(21),
  email: "staff@example.test",
  role: "operator",
  isEmailVerified: true,
};
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const REQUEST: SessionLookupRequest = {
  tokenHash: TOKEN_HASH,
  idleLifetimeSeconds: LIFETIMES,
};

async function storeWithALiveSession(): Promise<FakeSessionStore> {
  const store = new FakeSessionStore(FAKE_ORGANIZATION_A, {
    accountOf: () => ACCOUNT,
    passwordHashOf: () => PASSWORD_HASH,
    passwordChangedAtOf: () => new Date(0),
  });
  await store.create({
    tokenHash: TOKEN_HASH,
    accountId: ACCOUNT.id,
    expectedPasswordHash: PASSWORD_HASH,
    absoluteExpiresAt: new Date(Date.now() + 86_400_000),
  });
  return store;
}

describe("FakeSessionStore.findLiveWithoutRetry", () => {
  it("answers what findLive answers for a live session", async () => {
    const store = await storeWithALiveSession();

    const withoutRetry = await store.findLiveWithoutRetry(
      REQUEST,
      new AbortController().signal,
    );

    expect(withoutRetry).toEqual(await store.findLive(REQUEST));
    expect(withoutRetry.kind).toBe("live");
  });

  it("answers none for a session it does not hold", async () => {
    const store = await storeWithALiveSession();

    await expect(
      store.findLiveWithoutRetry(
        { ...REQUEST, tokenHash: "e".repeat(64) },
        new AbortController().signal,
      ),
    ).resolves.toEqual({ kind: "none" });
  });

  it("answers none once the session is revoked", async () => {
    const store = await storeWithALiveSession();
    await store.revoke(TOKEN_HASH);

    await expect(
      store.findLiveWithoutRetry(REQUEST, new AbortController().signal),
    ).resolves.toEqual({ kind: "none" });
  });

  it("rejects with the signal's reason when it has already aborted", async () => {
    const store = await storeWithALiveSession();
    const controller = new AbortController();
    const reason = new Error("deadline");
    controller.abort(reason);

    await expect(
      store.findLiveWithoutRetry(REQUEST, controller.signal),
    ).rejects.toBe(reason);
  });

  it("refuses a malformed request as findLive does", async () => {
    const store = await storeWithALiveSession();

    await expect(
      store.findLiveWithoutRetry(
        { ...REQUEST, tokenHash: "short" },
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(Error);
  });
});
