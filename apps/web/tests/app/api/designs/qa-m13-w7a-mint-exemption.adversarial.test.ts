import { fc } from "@fast-check/vitest";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MINT_POLICY_NAME,
  currentAccountWorld,
  freshAccountWorld,
  limiterLedger,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
} from "../../../support/account-world";

/**
 * M13 W7a adversarial pass over `POST /api/designs` and the exemption (ADR 0187 decisions 1 to 4; A7-1 to A7-6, A7a-2).
 * The implementer's world test covers who is exempt and the throw and the hang. This one asks: is the refusal of
 * everyone else byte-identical, is the cross-site guard still first, does an exempt mint leave no trace, can anything a
 * request carries (but its session) exempt it, and does a lookup that ends just inside or outside the deadline decide
 * the mint as it should.
 */
const NO_LOOKUP = "sessions.findLiveWithoutRetry";
/** The contract's figure (ADR 0187 decision 3), written out: a test that read it from the module would move with it. */
const DEADLINE_MS = 250;
const OWNERSHIP_LOOKUP = "sessions.findLive";
const FIXED_INSTANT = new Date("2026-11-15T10:00:00.000Z");

const minted = vi.hoisted(() => ({ requests: [] as { accountId?: string }[] }));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () => ({
  getRepository: () => ({
    mint: (request: { accountId?: string }) => {
      minted.requests.push(request);
      return Promise.resolve({ id: "design-0", revision: "1" });
    },
  }),
}));
vi.mock("@/lib/server/price-dashboard/new-kitchen-defaults", () => ({
  readNewKitchenDefaults: () => Promise.resolve({}),
}));

const { POST } = await import("../../../../src/app/api/designs/route");

function mintRequest(
  cookie: string | undefined,
  extra: Record<string, string> = {},
  { search = "", body }: { search?: string; body?: string } = {},
): NextRequest {
  return new NextRequest(`https://lemnaria.test/api/designs${search}`, {
    method: "POST",
    headers: {
      "sec-fetch-site": "same-origin",
      ...(cookie === undefined ? {} : { cookie }),
      ...extra,
    },
    ...(body === undefined ? {} : { body }),
  });
}

async function operatorCookie(): Promise<string> {
  const account = await seedVerifiedAccount({
    email: "operator@example.test",
    role: "operator",
  });
  return (await seedSession(account)).cookie;
}

async function clientCookie(): Promise<string> {
  const account = await seedVerifiedAccount({ email: "client@example.test" });
  return (await seedSession(account)).cookie;
}

interface Snapshot {
  readonly status: number;
  readonly body: string;
  readonly headers: readonly (readonly [string, string])[];
}

async function snapshotOf(answer: Response): Promise<Snapshot> {
  return {
    status: answer.status,
    body: await answer.text(),
    headers: [...answer.headers.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    ),
  };
}

function sessionCalls(): string[] {
  return currentAccountWorld().calls.filter((call) =>
    call.startsWith("sessions."),
  );
}

beforeEach(() => {
  freshAccountWorld();
  minted.requests.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("a refusal of anyone not exempt is the refusal it always was (A7a-2)", () => {
  async function answerOf(request: NextRequest): Promise<Snapshot> {
    return snapshotOf(await POST(request));
  }

  it("a 429 reads the same for a visitor and for every kind of session that is not exempt, headers and body included", async () => {
    const unconfirmed = await seedUnverifiedAccount("unconfirmed@example.test");
    currentAccountWorld().accounts.setRoleOf(unconfirmed.id, "operator");
    const unconfirmedCookie = (await seedSession(unconfirmed)).cookie;
    const client = await clientCookie();
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
    vi.useFakeTimers({ now: FIXED_INSTANT });

    const visitor = await answerOf(mintRequest(undefined));
    const others = [
      await answerOf(mintRequest(client)),
      await answerOf(mintRequest(unconfirmedCookie)),
    ];

    expect(visitor.status).toBe(429);
    expect(visitor.headers.map(([name]) => name)).toContain("retry-after");
    expect(visitor.headers.map(([name]) => name)).not.toContain("set-cookie");
    for (const other of others) expect(other).toEqual(visitor);
  });

  it("a staff 429 after a failed exemption lookup, thrown or hung, is the visitor's 429 byte for byte", async () => {
    const cookie = await operatorCookie();
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
    vi.useFakeTimers({ now: FIXED_INSTANT });
    const visitor = await answerOf(mintRequest(undefined));

    currentAccountWorld().failOn(NO_LOOKUP);
    const thrown = await answerOf(mintRequest(cookie));

    currentAccountWorld().intercept(
      NO_LOOKUP,
      () => new Promise<never>(() => undefined),
    );
    const pending = POST(mintRequest(cookie));
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    const hung = await snapshotOf(await pending);

    expect(thrown).toEqual(visitor);
    expect(hung).toEqual(visitor);
  });

  it("a 503 (the limit cannot be judged) reads the same for a visitor and a client, and so does the log", async () => {
    const client = await clientCookie();
    limiterLedger.unavailable.add(MINT_POLICY_NAME);
    vi.useFakeTimers({ now: FIXED_INSTANT });

    const visitor = await answerOf(mintRequest(undefined));
    const visitorLog = JSON.stringify(vi.mocked(console.error).mock.calls);
    vi.mocked(console.error).mockClear();
    const signedIn = await answerOf(mintRequest(client));

    expect(visitor.status).toBe(503);
    expect(signedIn).toEqual(visitor);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).toBe(
      visitorLog,
    );
    expect(minted.requests).toHaveLength(0);
  });

  it("a client whose exemption lookup is the only thing that fails still mints, owned by its account", async () => {
    const account = await seedVerifiedAccount({
      email: "client2@example.test",
    });
    const { cookie } = await seedSession(account);
    currentAccountWorld().failOn(NO_LOOKUP);

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(201);
    expect(minted.requests[0]?.accountId).toBe(account.id);
  });
});

describe("an exempt mint leaves no trace in the limiter's ledger or the logs (A7-1)", () => {
  it("is neither judged nor counted, even when the limiter's own store is down, and logs nothing", async () => {
    const cookie = await operatorCookie();
    limiterLedger.unavailable.add(MINT_POLICY_NAME);
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
    limiterLedger.counted.length = 0;

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(201);
    expect(limiterLedger.counted).toEqual([]);
    for (const channel of [console.error, console.warn, console.info]) {
      expect(vi.mocked(channel).mock.calls).toEqual([]);
    }
  });

  it("many exempt mints at once are all admitted, none counted", async () => {
    const cookie = await operatorCookie();
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 8 }), async (concurrent) => {
        limiterLedger.counted.length = 0;
        const answers = await Promise.all(
          Array.from({ length: concurrent }, () => POST(mintRequest(cookie))),
        );

        expect(answers.map((answer) => answer.status)).toEqual(
          Array.from({ length: concurrent }, () => 201),
        );
        expect(limiterLedger.counted).toEqual([]);
      }),
      { numRuns: 15 },
    );
  });
});

describe("the cross-site guard stays first (A7a-2)", () => {
  it.each(["cross-site", "same-site", "none"])(
    "an operator's request marked %s is refused 403 before any session is read or any bucket counted",
    async (site) => {
      const cookie = await operatorCookie();
      currentAccountWorld().calls.length = 0;
      limiterLedger.counted.length = 0;

      const answer = await POST(
        mintRequest(cookie, { "sec-fetch-site": site }),
      );

      expect(answer.status).toBe(403);
      expect(sessionCalls()).toEqual([]);
      expect(limiterLedger.counted).toEqual([]);
      expect(minted.requests).toHaveLength(0);
    },
  );
});

describe("the lookups an exemption adds, and the ones it must not change (A7a-2)", () => {
  it("a client's mint asks the no-retry lookup once and the ownership read once, in that order; a visitor's asks neither", async () => {
    const cookie = await clientCookie();
    currentAccountWorld().calls.length = 0;

    await POST(mintRequest(cookie));
    const clientCalls = sessionCalls();
    currentAccountWorld().calls.length = 0;
    await POST(mintRequest(undefined));

    expect(clientCalls).toEqual([NO_LOOKUP, OWNERSHIP_LOOKUP]);
    expect(sessionCalls()).toEqual([]);
  });

  it("a failed exemption lookup is not repeated, and the ownership read still happens once", async () => {
    const cookie = await operatorCookie();
    currentAccountWorld().failOn(NO_LOOKUP);
    currentAccountWorld().calls.length = 0;

    await POST(mintRequest(cookie));

    expect(sessionCalls()).toEqual([NO_LOOKUP, OWNERSHIP_LOOKUP]);
  });

  it("the ownership read is given no signal and is unaffected when the exemption lookup timed out", async () => {
    const account = await seedVerifiedAccount({
      email: "client3@example.test",
    });
    const { cookie } = await seedSession(account);
    const ownershipArguments: unknown[][] = [];
    currentAccountWorld().intercept(
      NO_LOOKUP,
      () => new Promise<never>(() => undefined),
    );
    currentAccountWorld().intercept(OWNERSHIP_LOOKUP, (real, args) => {
      ownershipArguments.push([...args]);
      return real();
    });
    vi.useFakeTimers();

    const pending = POST(mintRequest(cookie));
    await vi.advanceTimersByTimeAsync(DEADLINE_MS);
    const answer = await pending;

    expect(answer.status).toBe(201);
    expect(ownershipArguments).toHaveLength(1);
    expect(ownershipArguments[0]).toHaveLength(1);
    expect(minted.requests[0]?.accountId).toBe(account.id);
  });

  it("a demotion between the exemption lookup and the ownership read is honoured by the ownership read", async () => {
    const account = await seedVerifiedAccount({
      email: "op2@example.test",
      role: "operator",
    });
    const { cookie } = await seedSession(account);
    currentAccountWorld().intercept(NO_LOOKUP, async (real) => {
      const answer = await real();
      currentAccountWorld().accounts.setRoleOf(account.id, "client");
      return answer;
    });

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(201);
    expect(minted.requests[0]?.accountId).toBe(account.id);
  });
});

describe("the deadline decides the mint at its edge (A7-3)", () => {
  async function mintWhoseExemptionLookupTakes(
    milliseconds: number,
  ): Promise<number> {
    const cookie = await operatorCookie();
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
    currentAccountWorld().intercept(NO_LOOKUP, async (real) => {
      await new Promise((resume) => setTimeout(resume, milliseconds));
      return real();
    });
    vi.useFakeTimers();
    const pending = POST(mintRequest(cookie));
    await vi.advanceTimersByTimeAsync(milliseconds + DEADLINE_MS + 1);
    return (await pending).status;
  }

  it.each([
    [DEADLINE_MS - 1, 201],
    [DEADLINE_MS, 429],
    [DEADLINE_MS + 1, 429],
  ])(
    "an exemption answered after %i ms, where the limit refuses: %i",
    async (milliseconds, status) => {
      expect(await mintWhoseExemptionLookupTakes(milliseconds)).toBe(status);
      expect(limiterLedger.counted).toEqual(
        status === 201 ? [] : [MINT_POLICY_NAME],
      );
    },
  );
});

describe("nothing a request carries but its session can exempt it (A7-4)", () => {
  const FORGED_NAMES = [
    "x-rate-limit-exempt",
    "x-lemnaria-exempt",
    "x-capabilities",
    "x-role",
    "x-forwarded-user",
    "x-middleware-subrequest",
    "x-account-id",
    "authorization",
    "x-vercel-sc-headers",
  ];

  const headerValue = fc.stringMatching(/^[!-~]{1,40}$/);
  const headerSet = fc.dictionary(
    fc.oneof(
      fc.constantFrom(...FORGED_NAMES),
      fc.stringMatching(/^x-[a-z0-9-]{1,20}$/),
    ),
    headerValue,
    { maxKeys: 6 },
  );
  const querySet = fc
    .array(
      fc.tuple(
        fc.stringMatching(/^[a-z]{1,10}$/),
        fc.stringMatching(/^[a-z0-9]{0,10}$/),
      ),
      { maxLength: 4 },
    )
    .map((pairs) =>
      pairs.length === 0
        ? ""
        : `?${pairs.map(([key, value]) => `${key}=${value}`).join("&")}`,
    );
  const bodyText = fc.oneof(
    fc.string({ maxLength: 60 }),
    fc.json(),
    fc.constant(
      JSON.stringify({
        exempt: true,
        role: "administrator",
        capabilities: ["rate-limit.exempt"],
      }),
    ),
  );

  it("a visitor's request, whatever its headers, query and body say, is counted and refused", async () => {
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

    await fc.assert(
      fc.asyncProperty(
        headerSet,
        querySet,
        bodyText,
        async (headers, search, body) => {
          limiterLedger.counted.length = 0;

          const answer = await POST(
            mintRequest(undefined, headers, { search, body }),
          );

          expect(answer.status).toBe(429);
          expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
        },
      ),
      { numRuns: 80 },
    );
  });

  it("a client's request, with the same forgeries and a forged role in a second cookie, is counted and refused", async () => {
    const cookie = await clientCookie();
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

    await fc.assert(
      fc.asyncProperty(
        headerSet,
        querySet,
        bodyText,
        async (headers, search, body) => {
          limiterLedger.counted.length = 0;

          const answer = await POST(
            mintRequest(`${cookie}; role=administrator; exempt=1`, headers, {
              search,
              body,
            }),
          );

          expect(answer.status).toBe(429);
          expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
        },
      ),
      { numRuns: 50 },
    );
  });

  it("an operator's valid session value under a name that is not the session cookie's does not exempt", async () => {
    const value = (await operatorCookie()).split("=")[1] ?? "";
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

    for (const name of [
      "lemnaria_session",
      "__Secure-lemnaria_session",
      "session",
    ]) {
      limiterLedger.counted.length = 0;

      const answer = await POST(mintRequest(`${name}=${value}`));

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
    }
  });
});

describe("the forgeries a person would try first (A7-4)", () => {
  it.each([
    "?exempt=1",
    "?exempt=true",
    "?rate-limit.exempt=1",
    "?role=administrator&exempt=1",
    "?capabilities=rate-limit.exempt",
  ])(
    "a visitor and a client asking with the query %s are counted and refused",
    async (search) => {
      const cookie = await clientCookie();
      limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

      for (const sender of [undefined, cookie]) {
        limiterLedger.counted.length = 0;

        const answer = await POST(mintRequest(sender, {}, { search }));

        expect(answer.status).toBe(429);
        expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
      }
    },
  );

  it("a visitor whose body names a design document that claims staff authorship is counted and refused", async () => {
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
    const document = JSON.stringify({
      design: { createdBy: "operator", exempt: true },
      role: "administrator",
    });

    const answer = await POST(mintRequest(undefined, {}, { body: document }));

    expect(answer.status).toBe(429);
    expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
  });
});
