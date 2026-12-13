import { fc } from "@fast-check/vitest";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { limitExemptionOf } from "@/lib/server/rate-limit/limit-exemption";

import {
  DRIVER_FAILURE_MARKER,
  currentAccountWorld,
  freshAccountWorld,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
  sha256Hex,
  type SeededAccount,
} from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

/**
 * M13 W7a adversarial pass over `limitExemptionOf` (ADR 0187 decisions 1 to 3; A7-1 to A7-5, A7a-2). What the
 * implementer's examples leave open: every role against every session state, the 250 ms boundary swept, a lookup that
 * fails late, two lookups at once, and cookies that are not the session cookie.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);

const NO_LOOKUP = "sessions.findLiveWithoutRetry";
/** The contract's figure (ADR 0187 decision 3), written out: a test that read it from the module would move with it. */
const DEADLINE_MS = 250;
const ANOTHER_PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"a".repeat(22)}$${"b".repeat(43)}`;
const ONE_HOUR_MS = 60 * 60 * 1000;
const ROLES = ["client", "operator", "administrator"] as const;
type RoleName = (typeof ROLES)[number];
const SESSION_STATES = [
  "live",
  "revoked",
  "idle-expired",
  "absolute-expired",
  "after-password-change",
] as const;
type SessionState = (typeof SESSION_STATES)[number];

function cookiesOf(value: string | undefined) {
  return {
    get: (name: string) =>
      name === SESSION_COOKIE_NAME && value !== undefined
        ? { value }
        : undefined,
  };
}

async function accountOf(
  role: RoleName,
  isVerified: boolean,
): Promise<SeededAccount> {
  const email = `${role}-${String(isVerified)}@example.test`;
  if (isVerified) return seedVerifiedAccount({ email, role });
  const account = await seedUnverifiedAccount(email);
  currentAccountWorld().accounts.setRoleOf(account.id, role);
  return account;
}

async function sessionInState(
  account: SeededAccount,
  state: SessionState,
): Promise<string> {
  const world = currentAccountWorld();
  if (state === "absolute-expired") {
    const value = "B".repeat(43);
    const created = await world.sessions.create({
      tokenHash: sha256Hex(value),
      accountId: account.id,
      expectedPasswordHash: account.passwordHash,
      absoluteExpiresAt: new Date(world.now().getTime() + ONE_HOUR_MS),
    });
    expect(created.kind).toBe("created");
    world.advance(2 * ONE_HOUR_MS);
    return value;
  }
  const { value } = await seedSession(account);
  if (state === "revoked") {
    await world.sessions.revokeAllForAccount(account.id);
  }
  if (state === "idle-expired") world.advance(31 * 24 * ONE_HOUR_MS);
  if (state === "after-password-change") {
    await world.accounts.changePassword({
      accountId: account.id,
      expectedPasswordHash: account.passwordHash,
      passwordHash: ANOTHER_PASSWORD_HASH,
    });
  }
  return value;
}

beforeEach(() => {
  freshAccountWorld();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("exempt exactly when staff, confirmed and live: every role against every session state (A7-1, A7-2)", () => {
  it("holds over the whole product of role, address and session state", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...ROLES),
        fc.boolean(),
        fc.constantFrom(...SESSION_STATES),
        async (role, isVerified, state) => {
          freshAccountWorld();
          const account = await accountOf(role, isVerified);
          const value = await sessionInState(account, state);

          const isExempt = await limitExemptionOf(
            LEMNARIA_ORGANIZATION_ID,
            cookiesOf(value),
          );

          expect(isExempt).toBe(
            role !== "client" && isVerified && state === "live",
          );
        },
      ),
      { numRuns: 60 },
    );
  });

  it("an operator is exempt one second inside the idle lifetime of 12 hours and not one second past it", async () => {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "op@example.test",
      role: "operator",
    });
    const { value } = await seedSession(account);

    world.advance(12 * ONE_HOUR_MS - 1000);
    expect(
      await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(value)),
    ).toBe(true);

    world.advance(2000);
    expect(
      await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(value)),
    ).toBe(false);
  });

  it("looking is not seeing: the exemption lookup does not keep an idle operator's session alive", async () => {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "op@example.test",
      role: "operator",
    });
    const { value, tokenHash } = await seedSession(account);
    const before = world.sessions
      .heldSessions()
      .find((s) => s.tokenHash === tokenHash);

    world.advance(6 * ONE_HOUR_MS);
    await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(value));

    const after = world.sessions
      .heldSessions()
      .find((s) => s.tokenHash === tokenHash);
    expect(after?.lastSeenAt).toEqual(before?.lastSeenAt);
    expect(world.calls).toEqual([NO_LOOKUP]);
  });

  it("a password change revokes the session, so the same cookie is limited at once", async () => {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "op@example.test",
      role: "operator",
    });
    const { value } = await seedSession(account);
    expect(
      await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(value)),
    ).toBe(true);

    await world.accounts.changePassword({
      accountId: account.id,
      expectedPasswordHash: account.passwordHash,
      passwordHash: ANOTHER_PASSWORD_HASH,
    });

    expect(
      await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(value)),
    ).toBe(false);
  });
});

describe("whatever the cookie holds, it answers a boolean and never throws (A7-3)", () => {
  it("an arbitrary value: false, no more than one lookup, and one only for a well-formed value", async () => {
    await fc.assert(
      fc.asyncProperty(fc.string({ maxLength: 120 }), async (value) => {
        freshAccountWorld();
        vi.spyOn(console, "error").mockImplementation(() => undefined);

        const answer = await limitExemptionOf(
          LEMNARIA_ORGANIZATION_ID,
          cookiesOf(value),
        );

        const isWellFormed = /^[A-Za-z0-9_-]{43}$/.test(value);
        expect(answer).toBe(false);
        expect(currentAccountWorld().calls).toEqual(
          isWellFormed ? [NO_LOOKUP] : [],
        );
      }),
      { numRuns: 200 },
    );
  });

  it("a well-formed value naming nothing: false after exactly one lookup", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        async (value) => {
          freshAccountWorld();

          expect(
            await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(value)),
          ).toBe(false);
          expect(currentAccountWorld().calls).toEqual([NO_LOOKUP]);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("a store that rejects with a non-Error, or with nothing, is not exempt either", async () => {
    const account = await seedVerifiedAccount({
      email: "op@example.test",
      role: "operator",
    });
    const { value } = await seedSession(account);

    for (const thrown of [
      undefined,
      null,
      "text",
      42,
      { marker: DRIVER_FAILURE_MARKER },
    ]) {
      currentAccountWorld().intercept(NO_LOOKUP, () => {
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
        return Promise.reject(thrown);
      });

      await expect(
        limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(value)),
      ).resolves.toBe(false);
    }
  });

  it("a store that answers something that is not a lookup is not exempt", async () => {
    const account = await seedVerifiedAccount({
      email: "op@example.test",
      role: "operator",
    });
    const { value } = await seedSession(account);

    for (const odd of [
      undefined,
      null,
      {},
      { kind: "unknown" },
      { kind: "live" },
    ]) {
      currentAccountWorld().intercept(NO_LOOKUP, () => Promise.resolve(odd));

      await expect(
        limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(value)),
      ).resolves.toBe(false);
    }
  });
});

describe("only the session cookie, under its own name, can be a session (A7-4)", () => {
  async function operatorValue(): Promise<string> {
    const account = await seedVerifiedAccount({
      email: "op@example.test",
      role: "operator",
    });
    return (await seedSession(account)).value;
  }

  function requestCarrying(cookie: string): NextRequest {
    return new NextRequest("https://lemnaria.test/api/designs", {
      headers: { cookie },
    });
  }

  it.each([
    "lemnaria_session",
    "_Host-lemnaria_session",
    "__Secure-lemnaria_session",
    "__host-lemnaria_session",
    "x-lemnaria_session",
  ])(
    "a valid operator session under the name %s is not exempt and nothing is looked up",
    async (name) => {
      const value = await operatorValue();
      currentAccountWorld().calls.length = 0;

      const isExempt = await limitExemptionOf(
        LEMNARIA_ORGANIZATION_ID,
        requestCarrying(`${name}=${value}`).cookies,
      );

      expect(isExempt).toBe(false);
      expect(currentAccountWorld().calls).toEqual([]);
    },
  );
});

describe("the 250 ms deadline, swept (A7-3, A7a-2)", () => {
  async function exemptOperatorWhoseLookupTakes(
    milliseconds: number,
  ): Promise<boolean> {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "op@example.test",
      role: "operator",
    });
    const { value } = await seedSession(account);
    world.intercept(NO_LOOKUP, async (real) => {
      await new Promise((resume) => setTimeout(resume, milliseconds));
      return real();
    });
    vi.useFakeTimers();
    try {
      const pending = limitExemptionOf(
        LEMNARIA_ORGANIZATION_ID,
        cookiesOf(value),
      );
      await vi.advanceTimersByTimeAsync(milliseconds + DEADLINE_MS + 1);
      return await pending;
    } finally {
      vi.useRealTimers();
    }
  }

  it.each([
    [0, true],
    [1, true],
    [DEADLINE_MS - 1, true],
    [DEADLINE_MS, false],
    [DEADLINE_MS + 1, false],
    [3000, false],
  ])(
    "a lookup answering live after %i ms: exempt is %s",
    async (milliseconds, expected) => {
      expect(await exemptOperatorWhoseLookupTakes(milliseconds)).toBe(expected);
    },
  );

  it("over every delay from 0 to 600 ms: exempt exactly when the answer is in before the deadline", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 0, max: 600 }),
        async (milliseconds) => {
          freshAccountWorld();
          vi.spyOn(console, "error").mockImplementation(() => undefined);

          const isExempt = await exemptOperatorWhoseLookupTakes(milliseconds);

          expect(isExempt).toBe(milliseconds < DEADLINE_MS);
        },
      ),
      { numRuns: 80 },
    );
  });

  it("a lookup that rejects after the deadline leaves no unhandled rejection behind", async () => {
    const unhandled: unknown[] = [];
    const record = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", record);
    try {
      const account = await seedVerifiedAccount({
        email: "op@example.test",
        role: "operator",
      });
      const { value } = await seedSession(account);
      currentAccountWorld().intercept(NO_LOOKUP, async () => {
        await new Promise((resume) => setTimeout(resume, 400));
        throw new Error(DRIVER_FAILURE_MARKER);
      });
      vi.useFakeTimers();

      const pending = limitExemptionOf(
        LEMNARIA_ORGANIZATION_ID,
        cookiesOf(value),
      );
      await vi.advanceTimersByTimeAsync(500);
      expect(await pending).toBe(false);
      vi.useRealTimers();
      await new Promise((resume) => setImmediate(resume));

      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", record);
    }
  });

  it("two requests at once do not share a deadline: the hung one is limited, the quick one exempt and un-aborted", async () => {
    const world = currentAccountWorld();
    const quickAccount = await seedVerifiedAccount({
      email: "quick@example.test",
      role: "operator",
    });
    const slowAccount = await seedVerifiedAccount({
      email: "slow@example.test",
      role: "operator",
    });
    const quick = await seedSession(quickAccount);
    const slow = await seedSession(slowAccount);
    const signals = new Map<string, AbortSignal>();
    world.intercept(NO_LOOKUP, (real, args) => {
      const { tokenHash } = args[0] as { tokenHash: string };
      signals.set(tokenHash, args[1] as AbortSignal);
      return tokenHash === slow.tokenHash
        ? new Promise<never>(() => undefined)
        : real();
    });
    vi.useFakeTimers();

    const both = Promise.all([
      limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(slow.value)),
      limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(quick.value)),
    ]);
    await vi.advanceTimersByTimeAsync(DEADLINE_MS + 10);

    expect(await both).toEqual([false, true]);
    expect(signals.get(slow.tokenHash)?.aborted).toBe(true);
    expect(signals.get(quick.tokenHash)?.aborted).toBe(false);
  });

  it("a failed lookup is asked once: no repeat, however it fails", async () => {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "op@example.test",
      role: "operator",
    });
    const { value } = await seedSession(account);
    world.failOn(NO_LOOKUP);

    await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(value));

    expect(world.calls.filter((call) => call.startsWith("sessions."))).toEqual([
      NO_LOOKUP,
    ]);
  });
});
