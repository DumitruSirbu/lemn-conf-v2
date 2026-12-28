import {
  DailyAllowanceStoreError,
  FakeDailyAllowanceStore,
  FakeDailyAllowanceTables,
} from "@lemnaria/persistence";
import type {
  DailyAllowanceStore,
  OrganizationId,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as route from "../../../../../src/app/api/cron/prune-daily-allowance/route";
import {
  directoryHolding,
  LEMNARIA,
  PLATFORM,
  SECOND_CONSUMER,
} from "../../../../lib/server/entitlement/directory-of-consumers-for-tests";
import {
  authorizedRequestWith,
  plantUsage,
  spiesOnTheConsole,
  usageRowCountOf,
} from "../../../../support/prune-daily-allowance-route-support";
import { useOrganizationDirectory } from "../../../../support/request-world";

/**
 * M21 W3 S3, adversarial, on the route as a module. `route.test.ts` replaces both the executor and the store and builds
 * the context mismatch by hand. This file adds what it leaves: the routes' exports (a second verb would be a second way
 * in), an executor that cannot be opened at all, two nights at once sharing nothing, and what is written and answered
 * when the failure's own text holds a secret.
 */
type PruneStore = Pick<DailyAllowanceStore, "pruneDaysBefore">;

const world = vi.hoisted(() => ({
  storeOf: undefined as
    | undefined
    | ((organization: OrganizationId) => PruneStore),
  openExecutor: undefined as
    | undefined
    | ((organization: OrganizationId) => object),
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lemnaria/persistence")>()),
  openJobScopedExecutor: (organizationId: OrganizationId) => {
    if (world.openExecutor === undefined) throw new Error("no world");
    return world.openExecutor(organizationId);
  },
  NeonDailyAllowanceStore: function (executor: {
    readonly organizationId: OrganizationId;
  }) {
    if (world.storeOf === undefined) throw new Error("no world");
    return world.storeOf(executor.organizationId);
  },
}));

const CRON_SECRET = "cron-secret-for-tests-9941";
const NOW = new Date("2026-10-09T03:50:00.000Z");
const OLD_DAY = "2026-09-03";
const ACCOUNT = "d".repeat(21);
const MISMATCH = {
  name: "JobContextMismatchError",
  code: "CONTEXT_MISMATCH",
};

let tables: FakeDailyAllowanceTables;

const authorizedRequest = () => authorizedRequestWith(CRON_SECRET);
const rowCountOf = (organization: OrganizationId) =>
  usageRowCountOf(tables, organization);
const plant = (organization: OrganizationId) =>
  plantUsage(tables, organization, [OLD_DAY], ACCOUNT);

beforeEach(() => {
  tables = new FakeDailyAllowanceTables();
  world.openExecutor = (organizationId) => ({ organizationId });
  world.storeOf = (organization) =>
    new FakeDailyAllowanceStore(organization, tables);
  useOrganizationDirectory(
    directoryHolding([PLATFORM, LEMNARIA, SECOND_CONSUMER]).directory,
  );
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("what the route module offers", () => {
  it("exports a GET handler and the two segment settings, and no other verb that could reach the prune", () => {
    expect(Object.keys(route).sort()).toEqual(["GET", "dynamic", "runtime"]);
    expect(route.runtime).toBe("nodejs");
    expect(route.dynamic).toBe("force-dynamic");
  });
});

describe("an executor that cannot be opened", () => {
  it("answers 503 with the code, writes one line for that organization, and still prunes the next", async () => {
    await plant(SECOND_CONSUMER.id);
    world.openExecutor = (organization) => {
      if (organization === PLATFORM.id) {
        throw new Error(
          "DATABASE_URL postgres://u:OPEN-MARKER-5@h/db is not set",
        );
      }
      return { organizationId: organization };
    };
    const console_ = spiesOnTheConsole();

    const response = await route.GET(authorizedRequest());
    const answer: unknown = await response.json();

    expect(response.status).toBe(503);
    expect(answer).toEqual({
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
    expect(JSON.stringify([answer, console_.error.mock.calls])).not.toContain(
      "MARKER",
    );
  });
});

describe("two nights at once", () => {
  it("keeps one night's context mismatch out of the other's answer and lines", async () => {
    await plant(PLATFORM.id);
    let releaseTheFirst: () => void = () => undefined;
    const released = new Promise<void>((resolve) => {
      releaseTheFirst = resolve;
    });
    let started = 0;
    world.storeOf = (organization) => ({
      pruneDaysBefore: async (firstKeptDay) => {
        started += 1;
        if (started === 1) {
          await released;
          throw new DailyAllowanceStoreError("prune ended days", {
            cause: MISMATCH,
          });
        }
        releaseTheFirst();
        return new FakeDailyAllowanceStore(
          organization,
          tables,
        ).pruneDaysBefore(firstKeptDay);
      },
    });
    useOrganizationDirectory(directoryHolding([PLATFORM]).directory);
    const console_ = spiesOnTheConsole();

    const nights = await Promise.all([
      route.GET(authorizedRequest()),
      route.GET(authorizedRequest()),
    ]);

    const answers = await Promise.all(
      nights.map(async (night) => JSON.stringify(await night.json())),
    );
    expect(
      answers.filter((answer) => answer.includes("context-mismatch")),
    ).toHaveLength(1);
    expect(
      console_.error.mock.calls.filter(([, line]) =>
        JSON.stringify(line).includes("context-mismatch"),
      ),
    ).toHaveLength(1);
  });
});

describe("what a failure's own text can reach", () => {
  const SECRETS = [CRON_SECRET, ACCOUNT, OLD_DAY, "postgres://", "LEAK-MARKER"];

  it.each([
    ["an error whose message holds them", new Error(SECRETS.join(" "))],
    [
      "a store error whose cause holds them",
      new DailyAllowanceStoreError("prune ended days", {
        cause: { name: SECRETS.join(" ") },
      }),
    ],
    ["a thrown string", SECRETS.join(" ")],
    ["a thrown object", { message: SECRETS.join(" "), toJSON: () => SECRETS }],
  ])(
    "writes and answers none of them when the prune rejects with %s",
    async (_label, thrown) => {
      await plant(PLATFORM.id);
      world.storeOf = () => ({
        // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store may reject with anything.
        pruneDaysBefore: () => Promise.reject(thrown),
      });
      const console_ = spiesOnTheConsole();

      const response = await route.GET(authorizedRequest());

      const everything = JSON.stringify([
        await response.json(),
        console_.error.mock.calls,
        console_.info.mock.calls,
      ]);
      for (const secret of SECRETS) {
        expect(everything).not.toContain(secret);
      }
      expect(response.status).toBe(503);
    },
  );
});
