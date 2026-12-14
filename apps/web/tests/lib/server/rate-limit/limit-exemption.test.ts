import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import {
  LIMIT_EXEMPTION_DEADLINE_MS,
  limitExemptionOf,
  resetLimitExemptionReportsForTests,
} from "@/lib/server/rate-limit/limit-exemption";

import {
  DRIVER_FAILURE_MARKER,
  currentAccountWorld,
  freshAccountWorld,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
  type SeededAccount,
} from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
} from "../../../support/test-organizations";

/**
 * `limitExemptionOf` (ADR 0187 decisions 1-3; A7-1 to A7-5, A7a-2). The session store is the persistence
 * package's fake, joined to its account store as the database joins the tables; the lookup, the capability table and the
 * deadline are the real ones.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);

const NO_LOOKUP = "sessions.findLiveWithoutRetry";

function cookiesOf(header: string | undefined) {
  const value =
    header === undefined
      ? undefined
      : header.slice(`${SESSION_COOKIE_NAME}=`.length);
  return {
    get: (name: string) =>
      name === SESSION_COOKIE_NAME && value !== undefined
        ? { value }
        : undefined,
  };
}

async function sessionOf(account: SeededAccount) {
  return cookiesOf((await seedSession(account)).cookie);
}

beforeEach(() => {
  freshAccountWorld();
  resetLimitExemptionReportsForTests();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("who is exempt (A7-1, A7-2)", () => {
  it.each(["operator", "administrator"] as const)(
    "a signed-in %s with a confirmed address is exempt",
    async (role) => {
      const account = await seedVerifiedAccount({
        email: `${role}@example.test`,
        role,
      });

      expect(
        await limitExemptionOf(
          LEMNARIA_ORGANIZATION_ID,
          await sessionOf(account),
        ),
      ).toBe(true);
    },
  );

  it("a signed-in client is not exempt", async () => {
    const account = await seedVerifiedAccount({ email: "client@example.test" });

    expect(
      await limitExemptionOf(
        LEMNARIA_ORGANIZATION_ID,
        await sessionOf(account),
      ),
    ).toBe(false);
  });

  it.each(["operator", "administrator"] as const)(
    "a %s whose address is not confirmed is not exempt",
    async (role) => {
      const account = await seedUnverifiedAccount(`${role}@example.test`);
      currentAccountWorld().accounts.setRoleOf(account.id, role);

      expect(
        await limitExemptionOf(
          LEMNARIA_ORGANIZATION_ID,
          await sessionOf(account),
        ),
      ).toBe(false);
    },
  );

  it("a visitor, with no session cookie, is not exempt and nothing is looked up", async () => {
    expect(
      await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookiesOf(undefined)),
    ).toBe(false);
    expect(currentAccountWorld().calls).toEqual([]);
  });

  it.each([
    ["too short", "abc"],
    ["not base64url", "!".repeat(43)],
    ["one character too long", "a".repeat(44)],
    ["empty", ""],
  ])(
    "a malformed cookie (%s) is not exempt and nothing is looked up",
    async (_label, value) => {
      expect(
        await limitExemptionOf(
          LEMNARIA_ORGANIZATION_ID,
          cookiesOf(`${SESSION_COOKIE_NAME}=${value}`),
        ),
      ).toBe(false);
      expect(currentAccountWorld().calls).toEqual([]);
    },
  );

  it("a well-formed cookie naming no session is not exempt", async () => {
    expect(
      await limitExemptionOf(
        LEMNARIA_ORGANIZATION_ID,
        cookiesOf(`${SESSION_COOKIE_NAME}=${"A".repeat(43)}`),
      ),
    ).toBe(false);
    expect(currentAccountWorld().calls).toEqual([NO_LOOKUP]);
  });

  it("a revoked session is not exempt", async () => {
    const account = await seedVerifiedAccount({
      email: "operator@example.test",
      role: "operator",
    });
    const cookies = await sessionOf(account);
    await currentAccountWorld().sessions.revokeAllForAccount(account.id);

    expect(await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies)).toBe(
      false,
    );
  });

  it("a session idle past its role's lifetime is not exempt", async () => {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "operator@example.test",
      role: "operator",
    });
    const cookies = await sessionOf(account);
    world.advance(13 * 60 * 60 * 1000);

    expect(await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies)).toBe(
      false,
    );
  });
});

describe("a demoted role is limited on its next request (A7-5)", () => {
  it("is exempt, then not, with the same cookie, once the account's role is a client's", async () => {
    const account = await seedVerifiedAccount({
      email: "operator@example.test",
      role: "operator",
    });
    const cookies = await sessionOf(account);
    expect(await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies)).toBe(
      true,
    );

    currentAccountWorld().accounts.setRoleOf(account.id, "client");

    expect(await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies)).toBe(
      false,
    );
  });
});

describe("it reads once, without a retry and without a write (A7a-2)", () => {
  it("asks the no-retry lookup alone: never findLive, never a touch", async () => {
    const account = await seedVerifiedAccount({
      email: "operator@example.test",
      role: "operator",
    });
    const cookies = await sessionOf(account);
    currentAccountWorld().calls.length = 0;

    await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies);

    expect(currentAccountWorld().calls).toEqual([NO_LOOKUP]);
  });

  it("hands the lookup a signal that is not yet aborted", async () => {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "operator@example.test",
      role: "operator",
    });
    const cookies = await sessionOf(account);
    let given: AbortSignal | undefined;
    world.intercept(NO_LOOKUP, (real, args) => {
      given = args[1] as AbortSignal;
      return real();
    });

    await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies);

    expect(given).toBeInstanceOf(AbortSignal);
    expect(given?.aborted).toBe(false);
  });
});

describe("it fails toward limiting (A7-3)", () => {
  it("a store that throws is not exempt, and the answer resolves", async () => {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "operator@example.test",
      role: "operator",
    });
    const cookies = await sessionOf(account);
    world.failOn(NO_LOOKUP);

    await expect(
      limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies),
    ).resolves.toBe(false);
  });

  it("a store that throws synchronously is not exempt either", async () => {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "operator@example.test",
      role: "operator",
    });
    const cookies = await sessionOf(account);
    world.intercept(NO_LOOKUP, () => {
      throw new Error(DRIVER_FAILURE_MARKER);
    });

    await expect(
      limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies),
    ).resolves.toBe(false);
  });

  it("a throw is logged as a session read that was unavailable, naming nothing of the failure", async () => {
    const world = currentAccountWorld();
    const account = await seedVerifiedAccount({
      email: "operator@example.test",
      role: "operator",
    });
    const cookies = await sessionOf(account);
    world.failOn(NO_LOOKUP);

    await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies);

    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
      DRIVER_FAILURE_MARKER,
    );
    expect(vi.mocked(console.error).mock.calls).toEqual([
      [
        "[account]",
        {
          organizationId: LEMNARIA_ORGANIZATION_ID,
          event: "session-read",
          outcome: "unavailable",
        },
      ],
    ]);
  });

  it("a cookie reader that throws is not exempt, and the answer resolves, logged as unavailable", async () => {
    const throwingReader = {
      get: (): never => {
        throw new Error(DRIVER_FAILURE_MARKER);
      },
    };

    await expect(
      limitExemptionOf(LEMNARIA_ORGANIZATION_ID, throwingReader),
    ).resolves.toBe(false);

    expect(vi.mocked(console.error).mock.calls).toEqual([
      [
        "[account]",
        {
          organizationId: LEMNARIA_ORGANIZATION_ID,
          event: "session-read",
          outcome: "unavailable",
        },
      ],
    ]);
    expect(currentAccountWorld().calls).toEqual([]);
  });

  describe("a lookup that does not answer", () => {
    async function exemptCookiesWithAHungLookup() {
      const world = currentAccountWorld();
      const account = await seedVerifiedAccount({
        email: "operator@example.test",
        role: "operator",
      });
      const cookies = await sessionOf(account);
      const seen: { signal?: AbortSignal } = {};
      world.intercept(NO_LOOKUP, (_real, args) => {
        seen.signal = args[1] as AbortSignal;
        return new Promise<never>(() => undefined);
      });
      return { cookies, seen };
    }

    it("is not exempt once the deadline of 250 ms has lapsed, and not before", async () => {
      const { cookies } = await exemptCookiesWithAHungLookup();
      vi.useFakeTimers();
      const settled = vi.fn();

      const pending = limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies).then(
        settled,
      );
      await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS - 1);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await pending;

      expect(LIMIT_EXEMPTION_DEADLINE_MS).toBe(250);
      expect(settled).toHaveBeenCalledWith(false);
    });

    it("aborts the signal it gave the store at the deadline, so the request can stop", async () => {
      const { cookies, seen } = await exemptCookiesWithAHungLookup();
      vi.useFakeTimers();

      const pending = limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies);
      await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS);
      await pending;

      expect(seen.signal?.aborted).toBe(true);
    });

    it("is not exempt when the answer arrives after the deadline, however it arrives", async () => {
      const world = currentAccountWorld();
      const account = await seedVerifiedAccount({
        email: "operator@example.test",
        role: "operator",
      });
      const cookies = await sessionOf(account);
      world.intercept(NO_LOOKUP, async (real) => {
        await new Promise((resume) =>
          setTimeout(resume, LIMIT_EXEMPTION_DEADLINE_MS * 2),
        );
        return real();
      });
      vi.useFakeTimers();

      const pending = limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies);
      await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS * 2);

      await expect(pending).resolves.toBe(false);
    });

    it("leaves no timer behind once it has answered in time", async () => {
      const account = await seedVerifiedAccount({
        email: "operator@example.test",
        role: "operator",
      });
      const cookies = await sessionOf(account);
      vi.useFakeTimers();

      await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies);

      expect(vi.getTimerCount()).toBe(0);
    });
  });
});

describe("the failure line is written once for each cause in a process, never once for each request", () => {
  const UNAVAILABLE_LINE = [
    "[account]",
    {
      organizationId: LEMNARIA_ORGANIZATION_ID,
      event: "session-read",
      outcome: "unavailable",
    },
  ];

  async function operatorCookies() {
    const account = await seedVerifiedAccount({
      email: "operator@example.test",
      role: "operator",
    });
    return sessionOf(account);
  }

  async function exemptionAfterALapsedDeadline(
    cookies: Awaited<ReturnType<typeof operatorCookies>>,
  ): Promise<void> {
    currentAccountWorld().intercept(
      NO_LOOKUP,
      () => new Promise<never>(() => undefined),
    );
    vi.useFakeTimers();
    const pending = limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies);
    await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS);
    await pending;
  }

  it("a store that keeps throwing is logged for its first request only", async () => {
    const cookies = await operatorCookies();
    currentAccountWorld().failOn(NO_LOOKUP);

    for (let request = 0; request < 5; request += 1) {
      await expect(
        limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies),
      ).resolves.toBe(false);
    }

    expect(vi.mocked(console.error).mock.calls).toEqual([UNAVAILABLE_LINE]);
  });

  it("a lapsed deadline is a second cause: logged once, beside the store's failure", async () => {
    const cookies = await operatorCookies();
    currentAccountWorld().failOn(NO_LOOKUP);
    await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies);
    await limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies);

    await exemptionAfterALapsedDeadline(cookies);
    await exemptionAfterALapsedDeadline(cookies);

    expect(vi.mocked(console.error).mock.calls).toEqual([
      UNAVAILABLE_LINE,
      UNAVAILABLE_LINE,
    ]);
  });

  it("keeps A's first line from hiding B's, and still suppresses A's second", async () => {
    const throwingReader = {
      get: (): never => {
        throw new Error(DRIVER_FAILURE_MARKER);
      },
    };

    await limitExemptionOf(ACME_ORGANIZATION, throwingReader);
    await limitExemptionOf(ACME_ORGANIZATION, throwingReader);
    await limitExemptionOf(BETA_ORGANIZATION, throwingReader);
    await limitExemptionOf(BETA_ORGANIZATION, throwingReader);

    expect(vi.mocked(console.error).mock.calls).toEqual(
      [ACME_ORGANIZATION, BETA_ORGANIZATION].map((organizationId) => [
        "[account]",
        { organizationId, event: "session-read", outcome: "unavailable" },
      ]),
    );
  });

  it("a request the store answers writes no line, however many came before", async () => {
    const cookies = await operatorCookies();

    for (let request = 0; request < 3; request += 1) {
      await expect(
        limitExemptionOf(LEMNARIA_ORGANIZATION_ID, cookies),
      ).resolves.toBe(true);
    }

    expect(vi.mocked(console.error).mock.calls).toEqual([]);
  });
});
