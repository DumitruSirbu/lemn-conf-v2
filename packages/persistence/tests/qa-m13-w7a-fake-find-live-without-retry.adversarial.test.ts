import { describe, expect, it } from "vitest";

import { FakeSessionStore } from "../src/fake-session-store.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import type {
  SessionAccount,
  SessionLookupRequest,
} from "../src/session-store.js";

/**
 * M13 W7a adversarial pass over the fake's `findLiveWithoutRetry`: the deadline that lapses **while** the lookup is in
 * flight, the lookup that is not a write, and an answer that matches `findLive` for every kind of session.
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

async function storeWithALiveSession(
  now: () => Date = () => new Date(),
): Promise<FakeSessionStore> {
  const store = new FakeSessionStore(FAKE_ORGANIZATION_A, {
    now,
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

describe("FakeSessionStore.findLiveWithoutRetry: the deadline lapsing during the lookup", () => {
  it("never answers a live session when the signal aborts after the call began and before it settled", async () => {
    const store = await storeWithALiveSession();
    const controller = new AbortController();
    const reason = new Error("deadline");

    const pending = store.findLiveWithoutRetry(REQUEST, controller.signal);
    controller.abort(reason);

    await expect(pending).rejects.toBe(reason);
  });

  it("rejects with the reason, not with rows, for every session state when aborted mid-lookup", async () => {
    const store = await storeWithALiveSession();
    await store.revoke(TOKEN_HASH);
    const controller = new AbortController();
    const reason = new Error("deadline");

    const pending = store.findLiveWithoutRetry(REQUEST, controller.signal);
    controller.abort(reason);

    await expect(pending).rejects.toBe(reason);
  });

  it("rejects with an AbortError when the signal aborted with no reason given", async () => {
    const store = await storeWithALiveSession();
    const controller = new AbortController();
    controller.abort();

    await expect(
      store.findLiveWithoutRetry(REQUEST, controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("FakeSessionStore.findLiveWithoutRetry: a read, and not a seeing", () => {
  it("does not move last_seen_at, as findLive does not", async () => {
    let clock = Date.now();
    const store = await storeWithALiveSession(() => new Date(clock));
    const before = store.heldSessions()[0]?.lastSeenAt;

    clock += 3_601_000;
    await store.findLiveWithoutRetry(REQUEST, new AbortController().signal);

    expect(store.heldSessions()[0]?.lastSeenAt).toEqual(before);
  });

  it("answers none for an idle-expired session, as findLive does, at the same instant", async () => {
    let clock = Date.now();
    const store = await storeWithALiveSession(() => new Date(clock));

    clock += 12 * 3_600_000 + 1_000;

    const withoutRetry = await store.findLiveWithoutRetry(
      REQUEST,
      new AbortController().signal,
    );
    expect(withoutRetry).toEqual(await store.findLive(REQUEST));
    expect(withoutRetry).toEqual({ kind: "none" });
  });
});
