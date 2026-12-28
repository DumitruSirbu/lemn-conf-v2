import {
  DailyAllowanceStoreError,
  FakeDailyAllowanceStore,
  FakeDailyAllowanceTables,
} from "@lemnaria/persistence";
import type {
  DailyAllowanceStore,
  OrganizationId,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "../../../../../src/app/api/cron/prune-daily-allowance/route";
import {
  directoryHolding,
  LEMNARIA,
  PLATFORM,
  SECOND_CONSUMER,
} from "../../../../lib/server/entitlement/directory-of-consumers-for-tests";
import {
  authorizedRequestWith,
  plantUsage,
  PRUNE_DAILY_ALLOWANCE_URL,
  spiesOnTheConsole,
  usageRowCountOf,
} from "../../../../support/prune-daily-allowance-route-support";
import { useOrganizationDirectory } from "../../../../support/request-world";

type PruneStore = Pick<DailyAllowanceStore, "pruneDaysBefore">;

/** The job executor is a carrier of its organization, and the store built over it is the test world's fake. */
const world = vi.hoisted(() => ({
  storeOf: undefined as
    | undefined
    | ((organization: OrganizationId) => PruneStore),
  executorsOpenedFor: [] as OrganizationId[],
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lemnaria/persistence")>()),
  openJobScopedExecutor: (organizationId: OrganizationId) => {
    world.executorsOpenedFor.push(organizationId);
    return { organizationId };
  },
  NeonDailyAllowanceStore: function (executor: {
    readonly organizationId: OrganizationId;
  }) {
    if (world.storeOf === undefined) throw new Error("no world");
    return world.storeOf(executor.organizationId);
  },
}));

const CRON_SECRET = "cron-secret-for-tests-7731";
const NOW = new Date("2026-10-09T03:50:00.000Z");
const URL_OF_THE_ROUTE = PRUNE_DAILY_ALLOWANCE_URL;
const ACCOUNT = "b".repeat(21);
const OLD_DAY = "2026-09-03";
const FIRST_KEPT_DAY = "2026-09-04";
const SEED = 20_261_226;

let tables: FakeDailyAllowanceTables;

function authorizedRequest(
  url = URL_OF_THE_ROUTE,
  headers: Record<string, string> = {},
): NextRequest {
  return authorizedRequestWith(CRON_SECRET, url, headers);
}

const plant = (organization: OrganizationId, days: string[]) =>
  plantUsage(tables, organization, days, ACCOUNT);
const rowCountOf = (organization: OrganizationId) =>
  usageRowCountOf(tables, organization);

beforeEach(() => {
  tables = new FakeDailyAllowanceTables();
  world.executorsOpenedFor = [];
  world.storeOf = (organization) =>
    new FakeDailyAllowanceStore(organization, tables);
  useOrganizationDirectory(directoryHolding([PLATFORM, LEMNARIA]).directory);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/cron/prune-daily-allowance: who may call it", () => {
  it.each([
    ["no authorization header", {}],
    ["the wrong secret", { authorization: "Bearer not-the-secret" }],
    ["the secret without its scheme", { authorization: CRON_SECRET }],
    ["an empty header", { authorization: "" }],
  ])(
    "answers 401 for %s and lists and opens nothing",
    async (_label, headers) => {
      const { directory, listOrganizations } = directoryHolding([PLATFORM]);
      useOrganizationDirectory(directory);
      await plant(PLATFORM.id, [OLD_DAY]);

      const response = await GET(
        new NextRequest(URL_OF_THE_ROUTE, { headers }),
      );

      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Unauthorized" });
      expect(listOrganizations).not.toHaveBeenCalled();
      expect(world.executorsOpenedFor).toEqual([]);
      expect(rowCountOf(PLATFORM.id)).toBe(1);
    },
  );

  it("answers 401 for every caller when no secret is configured, even one that sends a bearer token", async () => {
    vi.stubEnv("CRON_SECRET", "");
    const { directory, listOrganizations } = directoryHolding([PLATFORM]);
    useOrganizationDirectory(directory);

    const response = await GET(authorizedRequest());

    expect(response.status).toBe(401);
    expect(listOrganizations).not.toHaveBeenCalled();
  });
});

describe("GET /api/cron/prune-daily-allowance: the night's answer", () => {
  it("answers 200 with the rows removed as at least, prunes the consumer and gives Lemnaria no transaction", async () => {
    await plant(PLATFORM.id, [OLD_DAY, FIRST_KEPT_DAY, "2026-10-09"]);
    await plant(LEMNARIA.id, [OLD_DAY]);
    spiesOnTheConsole();

    const response = await GET(authorizedRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      removedAtLeast: 1,
      organizations: [
        { organizationId: PLATFORM.id, status: "pruned", removedAtLeast: 1 },
      ],
    });
    expect(rowCountOf(PLATFORM.id)).toBe(2);
    expect(rowCountOf(LEMNARIA.id)).toBe(1);
    expect(world.executorsOpenedFor).toEqual([PLATFORM.id]);
  });

  it("asks the directory once, for consumer organizations of every status, and never resolves a host", async () => {
    const { directory, listOrganizations } = directoryHolding([PLATFORM]);
    const resolved = vi.spyOn(directory, "resolveHost");
    useOrganizationDirectory(directory);

    await GET(authorizedRequest(URL_OF_THE_ROUTE, { host: "acme.example" }));

    expect(listOrganizations).toHaveBeenCalledExactlyOnceWith({
      kinds: ["consumer"],
      statuses: "every",
    });
    expect(resolved).not.toHaveBeenCalled();
  });

  it("opens one executor for each organization for the run, never one for a manufacturer", async () => {
    useOrganizationDirectory(
      directoryHolding([PLATFORM, LEMNARIA, SECOND_CONSUMER]).directory,
    );

    await GET(authorizedRequest());

    expect(world.executorsOpenedFor).toEqual([PLATFORM.id, SECOND_CONSUMER.id]);
  });

  it("prunes from the server's clock and from nothing the request carries, however it is dressed", async () => {
    await plant(PLATFORM.id, [OLD_DAY, FIRST_KEPT_DAY]);
    const pruned = vi.spyOn(
      FakeDailyAllowanceStore.prototype,
      "pruneDaysBefore",
    );

    await GET(
      authorizedRequest(
        `${URL_OF_THE_ROUTE}?now=2030-01-01T00:00:00Z&cutoff=2030-01-01&day=2030-01-01&organization=2`,
        {
          date: "Tue, 01 Jan 2030 00:00:00 GMT",
          "x-now": "2030-01-01T00:00:00Z",
          host: "lemnaria.example",
        },
      ),
    );

    expect(pruned.mock.calls).toEqual([[FIRST_KEPT_DAY]]);
    expect(rowCountOf(PLATFORM.id)).toBe(1);
  });

  it("takes neither its cutoff nor its organizations from any query string or extra header, over a swept set of names and values", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          query: fc.webQueryParameters(),
          headerName: fc.stringMatching(/^x-[a-z]{1,12}$/),
          value: fc.string({ minLength: 1, maxLength: 20 }),
        }),
        async ({ query, headerName, value }) => {
          const pruned = vi.spyOn(
            FakeDailyAllowanceStore.prototype,
            "pruneDaysBefore",
          );
          pruned.mockClear();
          useOrganizationDirectory(
            directoryHolding([PLATFORM, LEMNARIA]).directory,
          );
          world.executorsOpenedFor = [];

          await GET(
            authorizedRequest(`${URL_OF_THE_ROUTE}?${query}`, {
              [headerName]: encodeURIComponent(value),
            }),
          );

          expect(pruned.mock.calls).toEqual([[FIRST_KEPT_DAY]]);
          expect(world.executorsOpenedFor).toEqual([PLATFORM.id]);
        },
      ),
      { seed: SEED, numRuns: 40 },
    );
  });
});

describe("GET /api/cron/prune-daily-allowance: a night that fails", () => {
  it("answers 503 with its own code, each organization's result, and the others still pruned", async () => {
    useOrganizationDirectory(
      directoryHolding([PLATFORM, SECOND_CONSUMER]).directory,
    );
    await plant(SECOND_CONSUMER.id, [OLD_DAY]);
    world.storeOf = (organization) =>
      organization === PLATFORM.id
        ? {
            pruneDaysBefore: () =>
              Promise.reject(new Error("postgres://u:ROUTE-MARKER-9@h/db")),
          }
        : new FakeDailyAllowanceStore(organization, tables);
    const console_ = spiesOnTheConsole();

    const response = await GET(authorizedRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "failed",
      errorCode: "DAILY_ALLOWANCE_PRUNE_FAILED",
      removedAtLeast: 1,
      organizations: [
        { organizationId: PLATFORM.id, status: "failed", removedAtLeast: 0 },
        {
          organizationId: SECOND_CONSUMER.id,
          status: "pruned",
          removedAtLeast: 1,
        },
      ],
    });
    expect(rowCountOf(SECOND_CONSUMER.id)).toBe(0);
    expect(console_.error.mock.calls).toEqual([
      [
        "[daily-allowance]",
        { event: "daily-allowance-prune-failed", organizationId: PLATFORM.id },
      ],
    ]);
    expect(JSON.stringify(console_.error.mock.calls)).not.toContain("MARKER");
  });

  it("answers 503, not 200, when the directory lists no consumer organization", async () => {
    useOrganizationDirectory(directoryHolding([LEMNARIA]).directory);
    const console_ = spiesOnTheConsole();

    const response = await GET(authorizedRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "failed",
      errorCode: "DAILY_ALLOWANCE_PRUNE_FAILED",
      removedAtLeast: 0,
      organizations: [],
    });
    expect(console_.error.mock.calls).toEqual([
      [
        "[daily-allowance]",
        {
          event: "daily-allowance-prune-organizations-unavailable",
          organizationId: "unresolved",
          cause: "none-listed",
        },
      ],
    ]);
  });

  it("answers 503, not a bare 500, when the directory cannot be asked at all", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("not asked")),
      listOrganizations: () =>
        Promise.reject(new Error("the directory is down")),
    });
    spiesOnTheConsole();

    const response = await GET(authorizedRequest());

    expect(response.status).toBe(503);
  });

  it("writes a context mismatch's line once, marks that organization in the answer, and does not repeat the prune", async () => {
    await plant(PLATFORM.id, [OLD_DAY]);
    const mismatch = new DailyAllowanceStoreError("prune ended days", {
      cause: { name: "JobContextMismatchError", code: "CONTEXT_MISMATCH" },
    });
    const attempts = vi.fn(() => Promise.reject(mismatch));
    world.storeOf = () => ({ pruneDaysBefore: attempts });
    const console_ = spiesOnTheConsole();

    const response = await GET(authorizedRequest());

    expect(response.status).toBe(503);
    expect(attempts).toHaveBeenCalledTimes(1);
    expect(await response.json()).toEqual({
      status: "failed",
      errorCode: "DAILY_ALLOWANCE_PRUNE_FAILED",
      removedAtLeast: 0,
      organizations: [
        {
          organizationId: PLATFORM.id,
          status: "failed",
          removedAtLeast: 0,
          failureCause: "context-mismatch",
        },
      ],
    });
    expect(console_.error.mock.calls).toEqual([
      [
        "[daily-allowance]",
        { event: "daily-allowance-prune-failed", organizationId: PLATFORM.id },
      ],
      [
        "[daily-allowance]",
        {
          event: "daily-allowance-prune-context-mismatch",
          organizationId: PLATFORM.id,
          failureCause: "context-mismatch",
        },
      ],
    ]);
  });

  it("marks no organization as refused for a failure that is not a context mismatch", async () => {
    await plant(PLATFORM.id, [OLD_DAY]);
    world.storeOf = () => ({
      pruneDaysBefore: () => Promise.reject(new Error("the store is down")),
    });
    const console_ = spiesOnTheConsole();

    const response = await GET(authorizedRequest());

    expect(JSON.stringify(await response.json())).not.toContain("failureCause");
    expect(
      console_.error.mock.calls.map(
        ([, line]) => (line as { event: string }).event,
      ),
    ).toEqual(["daily-allowance-prune-failed"]);
  });

  it("still answers when the transport throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("the transport is down");
    });
    useOrganizationDirectory(directoryHolding([LEMNARIA]).directory);

    const response = await GET(authorizedRequest());

    expect(response.status).toBe(503);
  });
});

describe("GET /api/cron/prune-daily-allowance: what it writes", () => {
  it("writes nothing on a night that prunes", async () => {
    await plant(PLATFORM.id, [OLD_DAY]);
    const console_ = spiesOnTheConsole();

    await GET(authorizedRequest());

    expect(console_.error).not.toHaveBeenCalled();
    expect(console_.info).not.toHaveBeenCalled();
    expect(console_.warn).not.toHaveBeenCalled();
    expect(console_.log).not.toHaveBeenCalled();
  });

  it("holds no secret and no account id in anything it writes or answers", async () => {
    await plant(PLATFORM.id, [OLD_DAY]);
    world.storeOf = () => ({
      pruneDaysBefore: () =>
        Promise.reject(new Error(`${CRON_SECRET} ${ACCOUNT}`)),
    });
    const console_ = spiesOnTheConsole();

    const response = await GET(authorizedRequest());

    const everything = JSON.stringify([
      await response.json(),
      console_.error.mock.calls,
    ]);
    expect(everything).not.toContain(CRON_SECRET);
    expect(everything).not.toContain(ACCOUNT);
  });
});

describe("the schedule in vercel.json", () => {
  const configuration = JSON.parse(
    readFileSync(
      join(import.meta.dirname, "../../../../../vercel.json"),
      "utf8",
    ),
  ) as { crons: { path: string; schedule: string }[] };

  it("is scheduled once, at 50 3 * * *", () => {
    expect(
      configuration.crons.filter(
        ({ path }) => path === "/api/cron/prune-daily-allowance",
      ),
    ).toEqual([
      { path: "/api/cron/prune-daily-allowance", schedule: "50 3 * * *" },
    ]);
  });
});
