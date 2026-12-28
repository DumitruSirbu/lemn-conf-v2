import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OrganizationId } from "@lemnaria/persistence";

import {
  captureConsole,
  currentAccountWorld,
  seedKitchen,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
  type SeededAccount,
} from "../../../support/account-world";
import {
  consumerCopyTrace,
  copyRequest,
  ownKitchen,
  paramsOf,
  startConsumerCopyWorld,
} from "../../../support/consumer-copy-world";
import {
  FIGURE_VARIABLE,
  SECONDS_TO_MIDNIGHT_FROM_NOON,
  signedInClient,
  signedInStaff,
  type ConsumerMintWorld,
} from "../../../support/consumer-mint-world";
import {
  directoryWithFallback,
  CONSUMER,
} from "../../../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

/**
 * `POST /api/account/kitchens/:id/duplicate` in the consumer organization (M21 W4, S3; W4-3). The route, the session
 * lookup, the buckets' decision, the allowance's decision and the response builders are the real ones; what is faked is
 * the database: the stores, the counters, and the existence read, which answers as `loadEditable` does for an account.
 */
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountKitchenStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/consumer-copy-world").then((world) =>
    world.repositoryWithExistenceModule(),
  ),
);

const { POST: duplicateRoute } = await import(
  "@/app/api/account/kitchens/[id]/duplicate/route"
);

const MIDNIGHT_AFTER_NOON_MS = Date.parse("2026-12-27T00:00:00.000Z");
const TODAY = "2026-12-26";
const UNKNOWN_ID = "zyxwvutsrqponmlkjihgf";
const BUCKETS_THEN_EXISTENCE = ["bucket", "bucket", "existence"];

let world: ConsumerMintWorld;
let client: SeededAccount;
let cookie: string;
let lines: ReturnType<typeof captureConsole>;

beforeEach(async () => {
  world = startConsumerCopyWorld();
  lines = captureConsole();
  ({ account: client, cookie } = await signedInClient());
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** `as` is the session cookie the copy carries: the client's own unless another is given, or `null` for none. */
function copy(id: string, as: string | null = cookie): Promise<Response> {
  return duplicateRoute(copyRequest(id, as ?? undefined), paramsOf(id));
}

async function copiesHeldBy(account: SeededAccount): Promise<number> {
  return currentAccountWorld().kitchens.countListed(account.id);
}

async function spentToday(account: SeededAccount): Promise<number> {
  return world.dailyAllowanceStore.usedOn({
    accountId: account.id,
    day: TODAY,
  });
}

describe("a copy in a consumer organization", () => {
  it("asks the buckets, then the source, then spends, and only then copies", async () => {
    const id = ownKitchen(client);

    const answer = await copy(id);

    expect(answer.status).toBe(201);
    expect(consumerCopyTrace.order).toEqual([
      ...BUCKETS_THEN_EXISTENCE,
      "allowance.spend",
      "kitchens.duplicate",
    ]);
  });

  it("stores the copy under the session's account and spends one unit for it", async () => {
    const id = ownKitchen(client);

    const answer = await copy(id);

    const { id: copyId } = (await answer.json()) as { id: string };
    expect(currentAccountWorld().kitchens.held(copyId)?.accountId).toBe(
      client.id,
    );
    expect(await spentToday(client)).toBe(1);
  });

  it("copies a kitchen that was sent, as a copy always could", async () => {
    const id = ownKitchen(client, { sentAt: new Date("2026-12-20T09:00:00Z") });

    const answer = await copy(id);

    expect(answer.status).toBe(201);
    expect(await spentToday(client)).toBe(1);
  });

  it.each([0, 1, 2, 3])(
    "admits %i copies of a UTC day and answers the next with 429 rate-limited, copying nothing",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, String(figure));
      const id = ownKitchen(client);
      const statuses: number[] = [];
      for (let attempt = 0; attempt < figure; attempt += 1) {
        statuses.push((await copy(id)).status);
      }
      const held = await copiesHeldBy(client);
      consumerCopyTrace.order.length = 0;

      const refused = await copy(id);

      expect(statuses).toEqual(Array.from({ length: figure }, () => 201));
      expect(refused.status).toBe(429);
      expect(await refused.json()).toEqual({ status: "rate-limited" });
      expect(refused.headers.get("retry-after")).toBe(
        String(SECONDS_TO_MIDNIGHT_FROM_NOON),
      );
      expect(await copiesHeldBy(client)).toBe(held);
      expect(consumerCopyTrace.order).toEqual([
        ...BUCKETS_THEN_EXISTENCE,
        "allowance.spend",
      ]);
    },
  );

  it("writes the refusal down as a refused copy under the daily-allowance policy, naming nothing else", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "0");
    const id = ownKitchen(client);

    await copy(id);

    expect(lines.accountLines()).toContainEqual({
      organizationId: CONSUMER.id,
      event: "kitchen-duplicate",
      outcome: "refused",
      policy: "daily-allowance",
    });
  });

  it("changes the day at UTC midnight: the count is full a millisecond before it and starts again at it", async () => {
    const id = ownKitchen(client);
    vi.setSystemTime(MIDNIGHT_AFTER_NOON_MS - 1);

    const last = await copy(id);
    const sameMillisecond = await copy(id);
    vi.setSystemTime(MIDNIGHT_AFTER_NOON_MS);
    const first = await copy(id);

    expect([last.status, sameMillisecond.status, first.status]).toEqual([
      201, 429, 201,
    ]);
    expect(sameMillisecond.headers.get("retry-after")).toBe("1");
  });
});

describe("a source that cannot be copied", () => {
  let other: SeededAccount;

  beforeEach(async () => {
    other = await seedVerifiedAccount({ email: "other@example.test" });
  });

  function sourceOf(kind: string): string {
    switch (kind) {
      case "unknown":
        return UNKNOWN_ID;
      case "foreign":
        return ownKitchen(other);
      case "hidden":
        return ownKitchen(client, { hiddenAt: new Date() });
      default:
        return ownKitchen(client, { deletedAt: new Date() });
    }
  }

  it.each(["unknown", "foreign", "hidden", "deleted"])(
    "answers the one 404 for a %s kitchen and spends and copies nothing",
    async (kind) => {
      const id = sourceOf(kind);
      const held = await copiesHeldBy(client);

      const answer = await copy(id);

      expect(answer.status).toBe(404);
      expect(consumerCopyTrace.order).toEqual(BUCKETS_THEN_EXISTENCE);
      expect(world.dailyAllowanceTables.rowsByKey.size).toBe(0);
      expect(await copiesHeldBy(client)).toBe(held);
    },
  );

  it("answers the same body for every kind of source, so none is told from another", async () => {
    const bodies: string[] = [];
    for (const kind of ["unknown", "hidden", "deleted"]) {
      const id = sourceOf(kind);
      const answer = await copy(id);
      bodies.push(
        (await answer.text()).replace(id, "<id>").replace(UNKNOWN_ID, "<id>"),
      );
    }

    expect(new Set(bodies).size).toBe(1);
  });

  it("refuses an id that is not a design id's shape before any bucket is asked", async () => {
    const answer = await copy("short");

    expect(answer.status).toBe(404);
    expect(consumerCopyTrace.order).toEqual([]);
  });

  it("spends the unit and answers 404 when the source goes between the check and the copy", async () => {
    const id = ownKitchen(client);
    consumerCopyTrace.afterExistence = () => {
      seedKitchen({ id, accountId: client.id, deletedAt: new Date() });
    };

    const answer = await copy(id);

    expect(answer.status).toBe(404);
    expect(consumerCopyTrace.order).toEqual([
      ...BUCKETS_THEN_EXISTENCE,
      "allowance.spend",
      "kitchens.duplicate",
    ]);
    expect(await spentToday(client)).toBe(1);
  });
});

describe("what stops a copy before the source is read", () => {
  it("answers 401 to a request with no session, asking nothing", async () => {
    const answer = await copy(ownKitchen(client), null);

    expect(answer.status).toBe(401);
    expect(consumerCopyTrace.order).toEqual([]);
  });

  it("answers 403 to an address that is not confirmed, and to staff, asking nothing", async () => {
    const unconfirmed = await seedUnverifiedAccount("unconfirmed@example.test");
    const staff = await signedInStaff("operator");
    const id = ownKitchen(client);

    const answers = [
      await copy(id, (await seedSession(unconfirmed)).cookie),
      await copy(id, staff.cookie),
    ];

    expect(answers.map((answer) => answer.status)).toEqual([403, 403]);
    expect(consumerCopyTrace.order).toEqual([]);
  });

  it.each([1, 2])(
    "answers 429 when bucket ask %i is refused, and reads and spends nothing after it",
    async (ask) => {
      consumerCopyTrace.refusedBucketAsk = ask;
      const id = ownKitchen(client);

      const answer = await copy(id);

      expect(answer.status).toBe(429);
      expect(consumerCopyTrace.order).toEqual(Array(ask).fill("bucket"));
      expect(world.dailyAllowanceTables.rowsByKey.size).toBe(0);
    },
  );
});

describe("when the copy cannot be judged", () => {
  it.each(["", " 1", "01", "2147483648"])(
    "answers 503 for the figure %j, after the buckets and before the source is read",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, figure);
      const id = ownKitchen(client);

      const answer = await copy(id);

      expect(answer.status).toBe(503);
      expect(await answer.json()).toEqual({ status: "unavailable" });
      expect(consumerCopyTrace.order).toEqual(["bucket", "bucket"]);
    },
  );

  it("reports a misconfigured figure as an unavailable kitchen-duplicate once, without a thrown error", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "one");
    const errorLines = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const id = ownKitchen(client);

    const answer = await copy(id);

    expect(answer.status).toBe(503);
    expect(errorLines).toHaveBeenCalledTimes(1);
    expect(errorLines).toHaveBeenCalledWith("[account]", {
      organizationId: CONSUMER.id,
      event: "kitchen-duplicate",
      outcome: "unavailable",
    });
  });

  it("answers 503, spending and copying nothing, when the source cannot be read", async () => {
    consumerCopyTrace.existenceFailure = new Error(
      "the stored row is unreadable",
    );
    const id = ownKitchen(client);

    const answer = await copy(id);

    expect(answer.status).toBe(503);
    expect(consumerCopyTrace.order).toEqual(BUCKETS_THEN_EXISTENCE);
    expect(world.dailyAllowanceTables.rowsByKey.size).toBe(0);
  });

  it("answers 503, copying nothing, when the allowance store fails", async () => {
    const id = ownKitchen(client);
    vi.spyOn(world.dailyAllowanceStore, "spendOne").mockRejectedValue(
      new Error("the database is not answering"),
    );

    const answer = await copy(id);

    expect(answer.status).toBe(503);
    expect(consumerCopyTrace.order).toEqual(BUCKETS_THEN_EXISTENCE);
  });
});

describe("an organization that is not a consumer", () => {
  function serveAsManufacturer(): void {
    useOrganizationDirectory(directoryWithFallback());
    serveRequestsFrom("unmapped.example");
  }

  it("copies as it always did, makes no source read, asks neither store, and ignores the allowance figure", async () => {
    serveAsManufacturer();
    vi.stubEnv(FIGURE_VARIABLE, "not a figure");
    consumerCopyTrace.order.length = 0;
    const id = ownKitchen(client);

    const answers = [await copy(id), await copy(id)];

    expect(answers.map((answer) => answer.status)).toEqual([201, 201]);
    expect(consumerCopyTrace.order).toEqual([
      "kitchens.duplicate",
      "kitchens.duplicate",
    ]);
  });

  it("answers an unknown kind with the route's 503 after the buckets, reading and spending nothing", async () => {
    useOrganizationDirectory({
      resolveHost: () =>
        Promise.resolve({
          id: 9 as OrganizationId,
          slug: "foreign",
          kind: "reseller" as "consumer",
          displayName: "foreign",
          status: "active",
        }),
      listOrganizations: () => Promise.resolve([]),
    });
    serveRequestsFrom("foreign.example");
    const id = ownKitchen(client);

    const answer = await copy(id);

    expect(answer.status).toBe(503);
    expect(consumerCopyTrace.order).not.toContain("existence");
    expect(consumerCopyTrace.order).not.toContain("allowance.spend");
    expect(consumerCopyTrace.order).not.toContain("kitchens.duplicate");
  });
});
