import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OrganizationId } from "@lemnaria/persistence";

import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import { currentAccountWorld } from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  FIGURE_VARIABLE,
  SECONDS_TO_MIDNIGHT_FROM_NOON,
  consumerMintTrace,
  mintRequest,
  sessionReads,
  signedInClient,
  signedInStaff,
  signedInUnconfirmedClient,
  startConsumerMintWorld,
  type ConsumerMintWorld,
} from "../../../support/consumer-mint-world";
import {
  CONSUMER,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";

/**
 * `POST /api/designs` in the consumer organization (M21 W4, S2; W4-2). The route, the session lookup, the capability
 * table, the allowance's decision and the response builders are the real ones; what is faked is the database: the
 * session store, the allowance store, the counters and the repository the design is written to.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/consumer-mint-world").then((world) =>
    world.repositoryModule(),
  ),
);
vi.mock("@/lib/server/price-dashboard/new-kitchen-defaults", () =>
  import("../../../support/consumer-mint-world").then((world) =>
    world.newKitchenDefaultsModule(),
  ),
);
vi.mock("@/lib/server/visitor", async (importOriginal) =>
  (await import("../../../support/consumer-mint-world")).visitorModule(
    importOriginal,
  ),
);
vi.mock("@/lib/server/write-token", async (importOriginal) =>
  (await import("../../../support/consumer-mint-world")).writeTokenModule(
    importOriginal,
  ),
);

const { POST } = await import("../../../../src/app/api/designs/route");

const MS_PER_DAY = 86_400_000;
const MIDNIGHT_AFTER_NOON_MS = Date.parse("2026-12-27T00:00:00.000Z");

let world: ConsumerMintWorld;
let errorLines: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  world = startConsumerMintWorld();
  errorLines = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function bodyKeysOf(answer: Response): Promise<string[]> {
  return Object.keys((await answer.json()) as object);
}

function setCookiesOf(answer: Response): string[] {
  return answer.headers.getSetCookie();
}

function expectNothingMinted(answer: Response): void {
  expect(consumerMintTrace.minted).toEqual([]);
  expect(setCookiesOf(answer)).toEqual([]);
  expect(consumerMintTrace.events).not.toContain("visitor");
  expect(consumerMintTrace.events).not.toContain("writeToken");
  expect(consumerMintTrace.events).not.toContain("defaults");
  expect(consumerMintTrace.events).not.toContain("repository.mint");
}

describe("the caller of a consumer organization's mint", () => {
  it("answers 401 SIGN_IN_REQUIRED to a visitor, counts it in the per-network bucket, and spends and mints nothing", async () => {
    const answer = await POST(mintRequest(undefined));

    expect(answer.status).toBe(401);
    expect(await answer.json()).toMatchObject({ code: "SIGN_IN_REQUIRED" });
    expect(world.bucketAsks()).toBe(1);
    expect(consumerMintTrace.events).toEqual([]);
    expect(world.dailyAllowanceTables.rowsByKey.size).toBe(0);
    expectNothingMinted(answer);
  });

  it("answers 401 to a session cookie that names no live session", async () => {
    const answer = await POST(
      mintRequest("__Host-lemnaria_session=not-a-session-anyone-holds"),
    );

    expect(answer.status).toBe(401);
    expectNothingMinted(answer);
  });

  it("answers 403 VERIFIED_CLIENT_ACCOUNT_REQUIRED to a client whose address is not confirmed, which the bucket counts", async () => {
    const { cookie } = await signedInUnconfirmedClient();

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(403);
    expect(await answer.json()).toMatchObject({
      code: "VERIFIED_CLIENT_ACCOUNT_REQUIRED",
    });
    expect(world.bucketAsks()).toBe(1);
    expect(consumerMintTrace.events).toEqual([]);
    expect(world.dailyAllowanceTables.rowsByKey.size).toBe(0);
    expectNothingMinted(answer);
  });

  it.each(["operator", "administrator"] as const)(
    "answers 403 to an exempt %s, who holds no design.edit.own, and spends nothing",
    async (role) => {
      const { cookie } = await signedInStaff(role);

      const answer = await POST(mintRequest(cookie));

      expect(answer.status).toBe(403);
      expect(world.bucketAsks()).toBe(0);
      expect(consumerMintTrace.events).toEqual([]);
      expect(world.dailyAllowanceTables.rowsByKey.size).toBe(0);
      expectNothingMinted(answer);
    },
  );

  it("names no reason a caller could use about anyone else: the 401 and the 403 carry a code and a sentence alone", async () => {
    const { cookie } = await signedInUnconfirmedClient();

    const signIn = await POST(mintRequest(undefined));
    const verified = await POST(mintRequest(cookie));

    expect(await bodyKeysOf(signIn)).toEqual(["error", "code"]);
    expect(await bodyKeysOf(verified)).toEqual(["error", "code"]);
    expect(signIn.headers.get("cache-control")).toBe("no-store");
    expect(verified.headers.get("cache-control")).toBe("no-store");
  });
});

describe("a confirmed client's mint and the day's allowance", () => {
  it("answers 201, stores the session's account on the row and spends one unit for that same account", async () => {
    const { account, cookie } = await signedInClient();

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual({ id: "design-0", revision: "1" });
    expect(consumerMintTrace.minted).toHaveLength(1);
    expect(consumerMintTrace.minted[0]?.accountId).toBe(account.id);
    expect(
      await world.dailyAllowanceStore.usedOn({
        accountId: account.id,
        day: "2026-12-26",
      }),
    ).toBe(1);
    expect(setCookiesOf(answer)).toHaveLength(2);
  });

  it("reads the session once: the account the allowance is spent for is the one the row is stored under", async () => {
    const { cookie } = await signedInClient();

    await POST(mintRequest(cookie));

    expect(sessionReads()).toBe(1);
  });

  it("asks the bucket, then the session, then spends, and only then resolves the token, the visitor and the defaults", async () => {
    const { cookie } = await signedInClient();

    await POST(mintRequest(cookie));

    expect(consumerMintTrace.events).toEqual([
      "allowance.spend",
      "writeToken",
      "visitor",
      "defaults",
      "repository.mint",
    ]);
  });

  it.each([0, 1, 2, 3])(
    "admits %i mints of a UTC day and answers the next with 429 DAILY_ALLOWANCE_REACHED, minting nothing for it",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, String(figure));
      const { cookie } = await signedInClient();
      const statuses: number[] = [];
      for (let attempt = 0; attempt <= figure; attempt += 1) {
        statuses.push((await POST(mintRequest(cookie))).status);
      }
      const mintedBefore = consumerMintTrace.minted.length;
      consumerMintTrace.events.length = 0;

      const refused = await POST(mintRequest(cookie));

      expect(statuses).toEqual([
        ...Array.from({ length: figure }, () => 201),
        429,
      ]);
      expect(refused.status).toBe(429);
      expect(await refused.json()).toMatchObject({
        code: "DAILY_ALLOWANCE_REACHED",
      });
      expect(consumerMintTrace.minted).toHaveLength(mintedBefore);
      expect(consumerMintTrace.events).toEqual(["allowance.spend"]);
    },
  );

  it("allows five mints a day when the variable is not set", async () => {
    vi.stubEnv(FIGURE_VARIABLE, undefined);
    const { cookie } = await signedInClient();

    const statuses: number[] = [];
    for (let attempt = 0; attempt < 6; attempt += 1) {
      statuses.push((await POST(mintRequest(cookie))).status);
    }

    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
  });

  it("tells the whole seconds to the next UTC midnight, and nothing else, in Retry-After", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "0");
    const { cookie } = await signedInClient();

    const refused = await POST(mintRequest(cookie));

    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe(
      String(SECONDS_TO_MIDNIGHT_FROM_NOON),
    );
    expect(refused.headers.get("cache-control")).toBe("no-store");
    expect(await bodyKeysOf(refused)).toEqual(["error", "code"]);
  });

  it("refuses a spend with no visitor, no defaults, no token, no row and no cookie", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "0");
    const { cookie } = await signedInClient();

    const refused = await POST(mintRequest(cookie));

    expect(consumerMintTrace.events).toEqual(["allowance.spend"]);
    expectNothingMinted(refused);
  });

  it("changes the day at UTC midnight: one millisecond before it the count is full and waits 1 second, at it the count starts again", async () => {
    const { cookie } = await signedInClient();
    vi.setSystemTime(MIDNIGHT_AFTER_NOON_MS - 1);

    const lastMillisecondOfTheDay = [await POST(mintRequest(cookie))];
    const sameMillisecondAgain = await POST(mintRequest(cookie));
    vi.setSystemTime(MIDNIGHT_AFTER_NOON_MS);
    const firstMillisecondOfTheNext = await POST(mintRequest(cookie));
    const nextRefused = await POST(mintRequest(cookie));

    expect(lastMillisecondOfTheDay[0]?.status).toBe(201);
    expect(sameMillisecondAgain.status).toBe(429);
    expect(sameMillisecondAgain.headers.get("retry-after")).toBe("1");
    expect(firstMillisecondOfTheNext.status).toBe(201);
    expect(nextRefused.status).toBe(429);
    expect(nextRefused.headers.get("retry-after")).toBe(
      String(MS_PER_DAY / 1000),
    );
  });

  it("counts each account's day apart", async () => {
    const first = await signedInClient("first@example.test");
    const second = await signedInClient("second@example.test");
    await POST(mintRequest(first.cookie));

    const answer = await POST(mintRequest(second.cookie));

    expect(answer.status).toBe(201);
    expect(
      consumerMintTrace.minted.map((request) => request.accountId),
    ).toEqual([first.account.id, second.account.id]);
  });
});

describe("the per-network bucket in front of the allowance", () => {
  it("refuses with MINT_LIMIT_REACHED before any session is read or any allowance is spent", async () => {
    const { cookie } = await signedInClient();
    world.refuseTheBucket();
    currentAccountWorld().calls.length = 0;

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(429);
    expect(await answer.json()).toMatchObject({ code: "MINT_LIMIT_REACHED" });
    expect(sessionReads()).toBe(0);
    expect(consumerMintTrace.events).toEqual([]);
    expect(world.dailyAllowanceTables.rowsByKey.size).toBe(0);
  });
});

describe("when the allowance cannot be judged", () => {
  const EVERY_UNJUDGEABLE_FIGURE = ["", " 1", "01", "1e3", "-1", "2147483648"];

  it.each(EVERY_UNJUDGEABLE_FIGURE)(
    "answers 503 MINT_UNAVAILABLE and mints nothing when the figure is %j, before the session is read",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, figure);
      const { cookie } = await signedInClient();
      currentAccountWorld().calls.length = 0;

      const answer = await POST(mintRequest(cookie));

      expect(answer.status).toBe(503);
      expect(await answer.json()).toMatchObject({ code: "MINT_UNAVAILABLE" });
      expect(sessionReads()).toBe(0);
      expect(consumerMintTrace.events).toEqual([]);
      expectNothingMinted(answer);
    },
  );

  it("never writes the variable's value into a log line", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "SECRET-FIGURE-TEXT");
    const warnLines = vi.spyOn(console, "warn");
    const { cookie } = await signedInClient();

    await POST(mintRequest(cookie));

    const written = JSON.stringify([
      ...warnLines.mock.calls,
      ...errorLines.mock.calls,
    ]);
    expect(written).not.toContain("SECRET-FIGURE-TEXT");
  });

  it("answers 503 and mints nothing when the session store fails, and reports the failure", async () => {
    const { cookie } = await signedInClient();
    currentAccountWorld().failOn("sessions.findLive");

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(503);
    expect(await answer.json()).toMatchObject({ code: "MINT_UNAVAILABLE" });
    expect(consumerMintTrace.events).toEqual([]);
    expect(errorLines).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        event: "design-operation-failed",
        operation: "mint",
        organizationId: CONSUMER.id,
      }),
    );
  });

  it("answers 503 and mints nothing when the allowance store fails, and reports the failure", async () => {
    const { cookie } = await signedInClient();
    vi.spyOn(world.dailyAllowanceStore, "spendOne").mockRejectedValue(
      new Error("the database is not answering"),
    );

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(503);
    expect(await answer.json()).toMatchObject({ code: "MINT_UNAVAILABLE" });
    expectNothingMinted(answer);
    expect(errorLines).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        event: "design-operation-failed",
        operation: "mint",
      }),
    );
  });

  it("answers 503 for a clock the allowance's day cannot name, and mints nothing", async () => {
    vi.setSystemTime(Date.parse("9999-12-31T23:59:59.999Z") + 1);
    const { cookie } = await signedInClient();

    const answer = await POST(mintRequest(cookie));

    expect(answer.status).toBe(503);
    expectNothingMinted(answer);
  });

  it("lets a failure of the insert after the spend end as it does today: the error is thrown and the unit stays spent", async () => {
    const { account, cookie } = await signedInClient();
    consumerMintTrace.mintFailure = new Error("the insert failed");

    await expect(POST(mintRequest(cookie))).rejects.toThrow(
      "the insert failed",
    );

    expect(
      await world.dailyAllowanceStore.usedOn({
        accountId: account.id,
        day: "2026-12-26",
      }),
    ).toBe(1);
    expect(errorLines).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        event: "design-operation-failed",
        operation: "mint",
      }),
    );
  });
});

describe("an organization that is not a consumer", () => {
  const FOREIGN_KIND = "reseller";

  function serveAsManufacturer(): void {
    useOrganizationDirectory(directoryWithFallback());
    serveRequestsFrom("unmapped.example");
  }

  it("mints for a visitor as it always did, even with the allowance figure misconfigured, and asks neither store", async () => {
    serveAsManufacturer();
    vi.stubEnv(FIGURE_VARIABLE, "not a figure");

    const answer = await POST(mintRequest(undefined));

    expect(answer.status).toBe(201);
    expect(consumerMintTrace.events).toEqual([
      "writeToken",
      "visitor",
      "defaults",
      "repository.mint",
    ]);
    expect(consumerMintTrace.minted[0]).not.toHaveProperty("accountId");
  });

  it("stores a signed-in client's account and gives a staff member's mint no account, without spending anything", async () => {
    serveAsManufacturer();
    const client = await signedInClient();
    const staff = await signedInStaff("operator");

    const clientAnswer = await POST(mintRequest(client.cookie));
    const staffAnswer = await POST(mintRequest(staff.cookie));

    expect([clientAnswer.status, staffAnswer.status]).toEqual([201, 201]);
    expect(consumerMintTrace.minted[0]?.accountId).toBe(client.account.id);
    expect(consumerMintTrace.minted[1]).not.toHaveProperty("accountId");
    expect(consumerMintTrace.events).not.toContain("allowance.spend");
  });

  function serveAsOrganizationOfForeignKind(): OrganizationId {
    const id = 9 as OrganizationId;
    useOrganizationDirectory({
      resolveHost: () =>
        Promise.resolve({
          id,
          slug: "foreign",
          kind: FOREIGN_KIND as "consumer",
          displayName: "foreign",
          status: "active",
        }),
      listOrganizations: () => Promise.resolve([]),
    });
    serveRequestsFrom("foreign.example");
    return id;
  }

  it("throws for a kind outside the union, and spends, reads and mints nothing", async () => {
    serveAsOrganizationOfForeignKind();
    const { cookie } = await signedInClient();
    currentAccountWorld().calls.length = 0;

    await expect(POST(mintRequest(cookie))).rejects.toThrow(
      /cannot place an organization of kind/,
    );

    expect(sessionReads()).toBe(0);
    expect(consumerMintTrace.events).toEqual([]);
    expect(errorLines).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        event: "design-operation-failed",
        operation: "mint",
      }),
    );
  });

  it("asks the bucket before it places the kind: a refused bucket answers 429 and nothing throws", async () => {
    const organization = serveAsOrganizationOfForeignKind();
    vi.spyOn(getRateLimitStore(organization), "recordHits").mockImplementation(
      (buckets) => Promise.resolve(buckets.map(() => Number.MAX_SAFE_INTEGER)),
    );

    const answer = await POST(mintRequest(undefined));

    expect(answer.status).toBe(429);
    expect(await answer.json()).toMatchObject({ code: "MINT_LIMIT_REACHED" });
  });
});
