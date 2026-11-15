import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LIMIT_EXEMPTION_DEADLINE_MS } from "@/lib/server/rate-limit/limit-exemption";

import {
  MINT_POLICY_NAME,
  currentAccountWorld,
  freshAccountWorld,
  limiterLedger,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
  type SeededAccount,
} from "../../../support/account-world";

/**
 * `POST /api/designs` and the exemption (ADR 0187; M13 W7a, A7-1 to A7-6, A7a-2). The limiter's decision, the session
 * lookup and the capability table are the real ones; what is faked is the database: the session and account stores, the
 * limiter's counters, and the repository the design is written to.
 */
const NO_LOOKUP = "sessions.findLiveWithoutRetry";
const OWNERSHIP_LOOKUP = "sessions.findLive";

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
  body?: string,
): NextRequest {
  return new NextRequest("https://lemnaria.test/api/designs", {
    method: "POST",
    headers: {
      "sec-fetch-site": "same-origin",
      ...(cookie === undefined ? {} : { cookie }),
      ...extra,
    },
    ...(body === undefined ? {} : { body }),
  });
}

async function signedIn(
  role: "client" | "operator" | "administrator",
): Promise<{ account: SeededAccount; cookie: string }> {
  const account = await seedVerifiedAccount({
    email: `${role}@example.test`,
    role,
  });
  return { account, cookie: (await seedSession(account)).cookie };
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

describe("an exempt session is never refused by the mint limit and is not counted (A7-1)", () => {
  it.each(["operator", "administrator"] as const)(
    "a %s mints while the mint limit refuses everyone else, and no mint bucket is counted",
    async (role) => {
      const { cookie } = await signedIn(role);
      limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
      limiterLedger.counted.length = 0;

      const answer = await POST(mintRequest(cookie));

      expect(answer.status).toBe(201);
      expect(minted.requests).toHaveLength(1);
      expect(limiterLedger.counted).toEqual([]);
    },
  );

  it("is not counted either when the limit would have allowed it", async () => {
    const { cookie } = await signedIn("operator");
    limiterLedger.counted.length = 0;

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(201);
    expect(limiterLedger.counted).toEqual([]);
  });

  it("asks for the exemption before it judges, and keeps its own ownership read after: two lookups, in that order", async () => {
    const { cookie } = await signedIn("operator");
    currentAccountWorld().calls.length = 0;

    await POST(mintRequest(cookie));

    expect(sessionCalls()).toEqual([NO_LOOKUP, OWNERSHIP_LOOKUP]);
  });

  it("a staff mint stays a visitor's: the exemption gives the design no account", async () => {
    const { cookie } = await signedIn("administrator");

    await POST(mintRequest(cookie));

    expect(minted.requests).toHaveLength(1);
    expect(minted.requests[0]).not.toHaveProperty("accountId");
  });
});

describe("everyone else is judged as before (A7-2)", () => {
  it("a client is counted, and refused when the limit refuses", async () => {
    const { cookie } = await signedIn("client");
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(429);
    expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
    expect(minted.requests).toHaveLength(0);
  });

  it("a client the limit allows is counted and mints, owned by its account", async () => {
    const { account, cookie } = await signedIn("client");

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(201);
    expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
    expect(minted.requests[0]?.accountId).toBe(account.id);
  });

  it("a visitor is counted and refused, and no session is looked up for it", async () => {
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

    const answer = await POST(mintRequest(undefined));

    expect(answer.status).toBe(429);
    expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
    expect(sessionCalls()).toEqual([]);
  });

  it("a staff account whose address is not confirmed is counted and refused", async () => {
    const account = await seedUnverifiedAccount("operator@example.test");
    currentAccountWorld().accounts.setRoleOf(account.id, "operator");
    const { cookie } = await seedSession(account);
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(429);
    expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
  });
});

describe("nothing a request says makes it exempt (A7-4)", () => {
  it("a visitor naming itself exempt in headers, query and body is still refused", async () => {
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
    const forged = {
      "x-rate-limit-exempt": "true",
      "x-lemnaria-role": "administrator",
      "x-capabilities": "rate-limit.exempt",
      authorization: "Bearer administrator",
    };
    const request = new NextRequest(
      "https://lemnaria.test/api/designs?exempt=1&role=administrator",
      {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin", ...forged },
        body: JSON.stringify({ exempt: true, role: "administrator" }),
      },
    );

    const answer = await POST(request);

    expect(answer.status).toBe(429);
    expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
  });

  it("a client with the same forgeries is still counted", async () => {
    const { cookie } = await signedIn("client");
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

    const answer = await POST(
      mintRequest(cookie, {
        "x-rate-limit-exempt": "true",
        "x-lemnaria-role": "operator",
      }),
    );

    expect(answer.status).toBe(429);
  });
});

describe("a demoted role is limited on its next request (A7-5)", () => {
  it("mints while an operator, and is refused the moment its role is a client's", async () => {
    const { account, cookie } = await signedIn("operator");
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
    expect((await POST(mintRequest(cookie))).status).toBe(201);

    currentAccountWorld().accounts.setRoleOf(account.id, "client");

    expect((await POST(mintRequest(cookie))).status).toBe(429);
  });
});

describe("a failed exemption leaves the request judged as it was (A7-3)", () => {
  it("a store that throws: the operator is counted and refused as anyone is", async () => {
    const { cookie } = await signedIn("operator");
    limiterLedger.refusing.set(MINT_POLICY_NAME, 1);
    currentAccountWorld().failOn(NO_LOOKUP);

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(429);
    expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
  });

  it("a store that throws: the operator the limit allows mints, and is counted", async () => {
    const { cookie } = await signedIn("operator");
    currentAccountWorld().failOn(NO_LOOKUP);

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(201);
    expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
  });

  describe("a cookie reader that throws on the exemption's read", () => {
    function requestWhoseFirstCookieReadThrows(cookie: string): NextRequest {
      const request = mintRequest(cookie);
      vi.spyOn(request.cookies, "get").mockImplementationOnce(() => {
        throw new Error("the cookie reader failed");
      });
      return request;
    }

    it("is judged as ever: the limit's refusal is a 429, not a 500", async () => {
      const { cookie } = await signedIn("operator");
      limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

      const answer = await POST(requestWhoseFirstCookieReadThrows(cookie));

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
    });

    it("is judged as ever: a limiter that cannot count answers its unavailable, not a 500", async () => {
      const { cookie } = await signedIn("operator");
      limiterLedger.unavailable.add(MINT_POLICY_NAME);

      const answer = await POST(requestWhoseFirstCookieReadThrows(cookie));

      expect(answer.status).toBe(503);
    });
  });

  describe("a lookup that outlives its deadline", () => {
    async function mintWithAHungExemptionLookup(cookie: string) {
      currentAccountWorld().intercept(
        NO_LOOKUP,
        () => new Promise<never>(() => undefined),
      );
      vi.useFakeTimers();
      const pending = POST(mintRequest(cookie));
      await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS);
      return pending;
    }

    it("is not exempt: the operator is counted and refused", async () => {
      const { cookie } = await signedIn("operator");
      limiterLedger.refusing.set(MINT_POLICY_NAME, 1);

      const answer = await mintWithAHungExemptionLookup(cookie);

      expect(answer.status).toBe(429);
      expect(limiterLedger.counted).toEqual([MINT_POLICY_NAME]);
    });

    it("changes neither the owner nor the account of the design a client mints", async () => {
      const { account, cookie } = await signedIn("client");

      const answer = await mintWithAHungExemptionLookup(cookie);

      expect(answer.status).toBe(201);
      expect(minted.requests).toHaveLength(1);
      expect(minted.requests[0]?.accountId).toBe(account.id);
    });

    it("changes nothing of the design a staff member mints: still no account", async () => {
      const { cookie } = await signedIn("operator");

      const answer = await mintWithAHungExemptionLookup(cookie);

      expect(answer.status).toBe(201);
      expect(minted.requests[0]).not.toHaveProperty("accountId");
    });
  });
});
