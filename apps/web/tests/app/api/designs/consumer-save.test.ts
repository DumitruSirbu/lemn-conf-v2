import { InvalidDesignError } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  currentAccountWorld,
  limiterLedger,
} from "../../../support/account-world";
import { sha256Hex } from "@/lib/server/sha256-hex";
import {
  NOON_UTC_MS,
  sessionReads,
  signedInClient,
  signedInStaff,
} from "../../../support/consumer-mint-world";
import {
  WRITE_TOKEN,
  tieringTrace,
  seedAccountDesign,
  seedTokenDesign,
  saveRequest,
  startConsumerSaveWorld,
  tokenCookieOf,
  type ConsumerSaveWorld,
} from "../../../support/consumer-save-world";
import {
  BASIC_WALL_TYPE_ID,
  SECOND_WALL_UNIT,
  SEEDED_KITCHEN,
  kitchenHoldingPremium,
  kitchenHoldingTwoPremium,
  premiumPlacementIdsOf,
  swappedInto,
} from "../../../support/premium-candidates";
import {
  CONSUMER,
  LEMNARIA,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

/**
 * `PUT` and `PATCH /api/designs/{id}` in the consumer organization (M21 W4, S4; W4-4). `wall-lift` is injected as the
 * premium type through the one seam production has for tiers; every candidate is built by the domain's own insert
 * command. The route, the session lookup, the entitlements and the response builders are the real ones. What is faked is
 * the database: the sessions, the pass table and a `designs` table whose `loadEditable` and `saveAuthorized` follow the
 * real statements' predicates (the persistence package's in-memory repository holds no credential or revision).
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/consumer-save-world").then((world) =>
    world.repositoryModule(),
  ),
);
vi.mock("@/lib/server/entitlement/cabinet-tiering", async (importOriginal) =>
  (
    await import("../../../support/consumer-save-world")
  ).premiumWallLiftTieringModule(importOriginal),
);

const { PATCH, PUT } = await import(
  "../../../../src/app/api/designs/[id]/route"
);

const ONE_MS = 1;
const FIGURE_VARIABLE = "CONSUMER_FREE_NEW_KITCHENS_PER_DAY";

let world: ConsumerSaveWorld;
let warnLines: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  world = startConsumerSaveWorld();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  warnLines = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** The pass table is asked through the store the route's getter returns; this counts what it was asked. */
function passReads() {
  return vi.spyOn(world.premiumPassStore, "expiryOf");
}

/** A signed-in client whose pass would be read if a save asked for it: a save that must not ask carries this one. */
async function signedInClientWithPass() {
  const client = await signedInClient("holder@example.test");
  world.premiumPassTables.plant(
    CONSUMER.id,
    client.account.id,
    new Date(NOON_UTC_MS + ONE_MS),
  );
  return client;
}

function holdsPremium(id: string): string[] {
  return premiumPlacementIdsOf(world.designs.storedDesign(id));
}

describe("the refusal of a premium addition", () => {
  it("is logged as an operation save with its code and the organization, and names no cabinet type", async () => {
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    await put(id, kitchenHoldingPremium(), { cookies: [tokenCookieOf(id)] });

    expect(warnLines).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        event: "design-operation-refused",
        organizationId: CONSUMER.id,
        operation: "save",
        refusalCode: "PREMIUM_CABINET_LOCKED",
        status: 422,
      }),
    );
    expect(JSON.stringify(warnLines.mock.calls)).not.toContain("wall-lift");
  });
});

describe.each([
  ["PUT", PUT],
  ["PATCH", PATCH],
] as const)(
  "%s by a free token holder who adds a premium cabinet",
  (method, handler) => {
    it("answers 422 PREMIUM_CABINET_LOCKED, names no type, and leaves the stored design and revision alone", async () => {
      const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

      const answer = await handler(
        saveRequest(id, kitchenHoldingPremium(), {
          method,
          cookies: [tokenCookieOf(id)],
        }),
        { params: Promise.resolve({ id }) },
      );

      expect(answer.status).toBe(422);
      const body = (await answer.json()) as Record<string, string>;
      expect(Object.keys(body).sort()).toEqual(["code", "error"]);
      expect(body.code).toBe("PREMIUM_CABINET_LOCKED");
      expect(JSON.stringify(body)).not.toContain("wall-lift");
      expect(world.designs.count("saveAuthorized")).toBe(0);
      expect(world.designs.storedDesign(id)).toEqual(SEEDED_KITCHEN);
      expect(world.designs.revisionOf(id)).toBe("1");
    });
  },
);

async function put(
  id: string,
  candidate: Parameters<typeof saveRequest>[1],
  init: Parameters<typeof saveRequest>[2] = {},
) {
  return PUT(saveRequest(id, candidate, init), {
    params: Promise.resolve({ id }),
  });
}

describe("a save that holds premium cabinets the stored design already holds", () => {
  it("answers 200 for an unrelated edit of a stored design that holds the premium cabinet", async () => {
    const stored = kitchenHoldingPremium();
    const id = seedTokenDesign(world.designs, stored);

    const answer = await put(
      id,
      { ...stored, presetId: "edited" },
      { cookies: [tokenCookieOf(id)] },
    );

    expect(answer.status).toBe(200);
    expect(world.designs.revisionOf(id)).toBe("2");
  });

  it("answers 200 when the premium cabinet is moved", async () => {
    const stored = kitchenHoldingPremium();
    const id = seedTokenDesign(world.designs, stored);
    const moved = {
      ...stored,
      placements: stored.placements.map((placement) =>
        placement.id === premiumPlacementIdsOf(stored)[0]
          ? { ...placement, alongMm: placement.alongMm + 1 }
          : placement,
      ),
    };

    const answer = await put(id, moved, { cookies: [tokenCookieOf(id)] });

    expect(answer.status).toBe(200);
  });

  it("answers 200 when one of two premium cabinets is removed for a basic one", async () => {
    const stored = kitchenHoldingTwoPremium();
    const id = seedTokenDesign(world.designs, stored);
    const [, second] = premiumPlacementIdsOf(stored);
    const candidate = swappedInto(stored, second ?? "", BASIC_WALL_TYPE_ID);

    const answer = await put(id, candidate, { cookies: [tokenCookieOf(id)] });

    expect(answer.status).toBe(200);
    expect(holdsPremium(id)).toHaveLength(1);
  });

  it("answers 200 when a premium cabinet is swapped for a premium cabinet of the same type elsewhere", async () => {
    const stored = kitchenHoldingPremium();
    const id = seedTokenDesign(world.designs, stored);
    const [original] = premiumPlacementIdsOf(stored);
    const elsewhere = swappedInto(
      swappedInto(stored, SECOND_WALL_UNIT, "wall-lift"),
      original ?? "",
      BASIC_WALL_TYPE_ID,
    );

    const answer = await put(id, elsewhere, { cookies: [tokenCookieOf(id)] });

    expect(answer.status).toBe(200);
    expect(holdsPremium(id)).toHaveLength(1);
  });

  it("answers 422 when a second premium cabinet is added to a design that holds one", async () => {
    const id = seedTokenDesign(world.designs, kitchenHoldingPremium());

    const answer = await put(id, kitchenHoldingTwoPremium(), {
      cookies: [tokenCookieOf(id)],
    });

    expect(answer.status).toBe(422);
  });
});

describe("the pass that decides a save", () => {
  it("accepts an addition while the signed-in client's pass lasts, one millisecond past now", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      client.account.id,
    );

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [client.cookie],
    });

    expect(answer.status).toBe(200);
    expect(holdsPremium(id)).toHaveLength(1);
  });

  it("refuses the addition at the instant the pass ends", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS),
    );
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      client.account.id,
    );

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [client.cookie],
    });

    expect(answer.status).toBe(422);
    expect(world.designs.revisionOf(id)).toBe("1");
  });

  it("refuses an account that holds no pass", async () => {
    const client = await signedInClient();
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      client.account.id,
    );

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [client.cookie],
    });

    expect(answer.status).toBe(422);
  });

  it("counts the signed-in client's pass on a same-site write-token save", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), client.cookie],
    });

    expect(answer.status).toBe(200);
  });

  it("refuses a write-token save from a signed-out browser although the design's owner holds a pass", async () => {
    const owner = await signedInClient("owner@example.test");
    world.premiumPassTables.plant(
      CONSUMER.id,
      owner.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN, {
      accountId: owner.account.id,
    });
    const reads = passReads();

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id)],
    });

    expect(answer.status).toBe(422);
    expect(reads).not.toHaveBeenCalled();
  });

  it("refuses a cross-site write-token save and reads no session for it, whatever session the browser carries", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);
    const readsBefore = sessionReads();
    const reads = passReads();

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), client.cookie],
      headers: { "sec-fetch-site": "cross-site" },
    });

    expect(answer.status).toBe(422);
    expect(sessionReads()).toBe(readsBefore);
    expect(reads).not.toHaveBeenCalled();
  });

  it("gives a staff member's session no pass on a write-token save: it holds no design.edit.own", async () => {
    const staff = await signedInStaff("operator");
    world.premiumPassTables.plant(
      CONSUMER.id,
      staff.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);
    const reads = passReads();

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), staff.cookie],
    });

    expect(answer.status).toBe(422);
    expect(reads).not.toHaveBeenCalled();
  });

  it("reads the pass of the account that saves and not that of a second account that holds one", async () => {
    const saver = await signedInClient("saver@example.test");
    const other = await signedInClient("other@example.test");
    world.premiumPassTables.plant(
      CONSUMER.id,
      other.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      saver.account.id,
    );

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [saver.cookie],
    });

    expect(answer.status).toBe(422);
  });
});

describe("a save that is refused before it is judged", () => {
  it.each([
    ["a stale revision", "1"],
    ["a future revision", "3"],
  ])(
    "answers 409 for %s even when it adds premium, and reads no pass",
    async (_label, revision) => {
      const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);
      world.designs.writeConcurrently(id, SEEDED_KITCHEN);
      const reads = passReads();

      const answer = await put(id, kitchenHoldingPremium(), {
        revision,
        cookies: [tokenCookieOf(id)],
      });

      expect(answer.status).toBe(409);
      expect(await answer.json()).toMatchObject({
        code: "DESIGN_REVISION_CONFLICT",
      });
      expect(world.designs.count("saveAuthorized")).toBe(0);
      expect(reads).not.toHaveBeenCalled();
    },
  );

  it("answers today's 403 for a wrong write token, even when it adds premium", async () => {
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [`lemnaria_write_token_${id}=not-the-token`],
    });

    expect(answer.status).toBe(403);
    expect(world.designs.count("saveAuthorized")).toBe(0);
  });

  it("answers 403 to another account's session on a design it does not own", async () => {
    const owner = await signedInClient("owner@example.test");
    const stranger = await signedInClient("stranger@example.test");
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      owner.account.id,
    );

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [stranger.cookie],
    });

    expect(answer.status).toBe(403);
  });

  it.each([
    ["write token", "hiddenAt"],
    ["write token", "deletedAt"],
    ["account", "hiddenAt"],
    ["account", "deletedAt"],
  ] as const)(
    "answers 403 on the %s arm for a design the client closed (%s), as it does without premium",
    async (arm, mark) => {
      const client = await signedInClient();
      const closed = { [mark]: new Date(NOON_UTC_MS) };
      const id =
        arm === "account"
          ? seedAccountDesign(
              world.designs,
              SEEDED_KITCHEN,
              client.account.id,
              closed,
            )
          : seedTokenDesign(world.designs, SEEDED_KITCHEN, closed);
      const cookies = arm === "account" ? [client.cookie] : [tokenCookieOf(id)];

      const withPremium = await put(id, kitchenHoldingPremium(), { cookies });
      const withoutPremium = await put(id, SEEDED_KITCHEN, { cookies });

      expect([withPremium.status, withoutPremium.status]).toEqual([403, 403]);
      expect(world.designs.count("saveAuthorized")).toBe(1);
    },
  );

  it("answers 403 for a design another organization holds, with the right token and premium added, as without it", async () => {
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN, {
      organizationId: LEMNARIA.id,
    });

    const withPremium = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id)],
    });
    const withoutPremium = await put(id, SEEDED_KITCHEN, {
      cookies: [tokenCookieOf(id)],
    });

    expect([withPremium.status, withoutPremium.status]).toEqual([403, 403]);
    expect(world.designs.storedDesign(id)).toEqual(SEEDED_KITCHEN);
  });

  it("judges a sent design as it always was: the 422 for a free saver, the save for a saver with a pass", async () => {
    const client = await signedInClient();
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN, {
      sentAt: new Date(NOON_UTC_MS),
    });

    const free = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id)],
    });
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const passHolder = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), client.cookie],
    });

    expect([free.status, passHolder.status]).toEqual([422, 200]);
  });

  it("answers 403 itself for a candidate that holds gated cabinets and an id that cannot name a row: no row is read, nothing is written", async () => {
    const id = "not-a-design-id";

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [`lemnaria_write_token_${id}=anything`],
    });

    expect(answer.status).toBe(403);
    expect(world.designs.count("loadEditable")).toBe(0);
    expect(world.designs.count("saveAuthorized")).toBe(0);
  });

  it("lets a candidate with nothing gated and a malformed id go on to today's path, which refuses it itself", async () => {
    const id = "not-a-design-id";

    const answer = await put(id, SEEDED_KITCHEN, {
      cookies: [`lemnaria_write_token_${id}=anything`],
    });

    expect(answer.status).toBe(403);
    expect(world.designs.count("loadEditable")).toBe(0);
    expect(world.designs.count("saveAuthorized")).toBe(1);
  });
});

describe("the check and the write are not one step, so the write's own predicate decides a race", () => {
  it("turns a concurrent save between the check and the write into today's 409 and keeps the other writer's design", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);
    const concurrent = { ...SEEDED_KITCHEN, presetId: "the-other-writer" };
    world.designs.beforeWrite = (savedId) => {
      world.designs.writeConcurrently(savedId, concurrent);
    };

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), client.cookie],
    });

    expect(answer.status).toBe(409);
    expect(world.designs.storedDesign(id)).toEqual(concurrent);
    expect(world.designs.revisionOf(id)).toBe("2");
  });
});

describe("what a save asks for, and when", () => {
  it("reads no row, no session and no pass for a candidate that holds no gated cabinet", async () => {
    const client = await signedInClientWithPass();
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);
    const reads = passReads();
    const sessionReadsBefore = sessionReads();

    const answer = await put(
      id,
      { ...SEEDED_KITCHEN, presetId: "edited" },
      { cookies: [tokenCookieOf(id), client.cookie] },
    );

    expect(answer.status).toBe(200);
    expect(world.designs.count("loadEditable")).toBe(0);
    expect(sessionReads()).toBe(sessionReadsBefore);
    expect(reads).not.toHaveBeenCalled();
  });

  it("reads the row but no session and no pass for a candidate that holds premium and adds none", async () => {
    const client = await signedInClientWithPass();
    const stored = kitchenHoldingPremium();
    const id = seedTokenDesign(world.designs, stored);
    const reads = passReads();
    const sessionReadsBefore = sessionReads();

    const answer = await put(
      id,
      { ...stored, presetId: "edited" },
      { cookies: [tokenCookieOf(id), client.cookie] },
    );

    expect(answer.status).toBe(200);
    expect(world.designs.count("loadEditable")).toBe(1);
    expect(sessionReads()).toBe(sessionReadsBefore);
    expect(reads).not.toHaveBeenCalled();
  });

  it("reads the session once, and only when a write-token save adds premium", async () => {
    const client = await signedInClient();
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);
    const plain = await put(
      id,
      { ...SEEDED_KITCHEN, presetId: "edited" },
      { cookies: [tokenCookieOf(id), client.cookie] },
    );
    const readsAfterPlain = sessionReads();

    await put(id, kitchenHoldingPremium(), {
      revision: "2",
      cookies: [tokenCookieOf(id), client.cookie],
    });

    expect(plain.status).toBe(200);
    expect(sessionReads() - readsAfterPlain).toBe(1);
  });
});

describe("what goes wrong while a save is judged", () => {
  it("answers 503 SAVE_UNAVAILABLE and writes nothing when the pass store fails", async () => {
    const client = await signedInClient();
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      client.account.id,
    );
    vi.spyOn(world.premiumPassStore, "expiryOf").mockRejectedValue(
      new Error("pass table down"),
    );

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [client.cookie],
    });

    expect(answer.status).toBe(503);
    expect(await answer.json()).toMatchObject({ code: "SAVE_UNAVAILABLE" });
    expect(world.designs.count("saveAuthorized")).toBe(0);
  });

  it("answers 503 and writes nothing when a write-token save adds premium and the session store fails", async () => {
    const client = await signedInClient();
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);
    currentAccountWorld().failOn("sessions.findLive");

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), client.cookie],
    });

    expect(answer.status).toBe(503);
    expect(world.designs.count("saveAuthorized")).toBe(0);
  });

  it("answers 503 for a misconfigured allowance figure only once premium is added", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "not a figure");
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    const plain = await put(
      id,
      { ...SEEDED_KITCHEN, presetId: "edited" },
      { cookies: [tokenCookieOf(id)] },
    );
    const adding = await put(id, kitchenHoldingPremium(), {
      revision: "2",
      cookies: [tokenCookieOf(id)],
    });

    expect([plain.status, adding.status]).toEqual([200, 503]);
    expect(world.designs.count("saveAuthorized")).toBe(1);
  });

  it("answers 500 for a stored row that cannot be read, only when the candidate holds gated cabinets", async () => {
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);
    world.designs.loadFailure = new InvalidDesignError("bad row");

    const holding = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id)],
    });
    const plain = await put(id, SEEDED_KITCHEN, {
      cookies: [tokenCookieOf(id)],
    });

    expect([holding.status, plain.status]).toEqual([500, 200]);
  });
});

describe("an organization that is not a consumer", () => {
  // The unregistered pass store getter throws "not a consumer", so a 200 here also proves it was never asked.
  function serveAsManufacturer(): void {
    limiterLedger.subjects.push({
      kind: "write-credential",
      subject: sha256Hex(WRITE_TOKEN),
    });
    useOrganizationDirectory(directoryWithFallback());
    serveRequestsFrom("unmapped.example");
  }

  it.each([
    ["PUT", PUT],
    ["PATCH", PATCH],
  ] as const)(
    "%s adds the injected premium cabinet and answers 200 with no row, session or pass read, though a signed-in client's session is carried",
    async (method, handler) => {
      serveAsManufacturer();
      const client = await signedInClientWithPass();
      const id = seedTokenDesign(world.designs, SEEDED_KITCHEN, {
        organizationId: LEMNARIA.id,
      });
      const reads = passReads();
      const sessionReadsBefore = sessionReads();

      const answer = await handler(
        saveRequest(id, kitchenHoldingPremium(), {
          method,
          cookies: [tokenCookieOf(id), client.cookie],
        }),
        { params: Promise.resolve({ id }) },
      );

      expect(answer.status).toBe(200);
      expect(world.designs.count("loadEditable")).toBe(0);
      expect(sessionReads()).toBe(sessionReadsBefore);
      expect(reads).not.toHaveBeenCalled();
      expect(tieringTrace.asks).toBe(0);
      expect(holdsPremium(id)).toHaveLength(1);
    },
  );

  it("lets a gated candidate with a malformed id go on to today's path, which refuses it itself", async () => {
    serveAsManufacturer();
    const id = "not-a-design-id";

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [`lemnaria_write_token_${id}=${WRITE_TOKEN}`],
    });

    expect(answer.status).toBe(403);
    expect(world.designs.count("saveAuthorized")).toBe(1);
  });

  it("saves with a misconfigured allowance figure as it always did", async () => {
    serveAsManufacturer();
    vi.stubEnv(FIGURE_VARIABLE, "not a figure");
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN, {
      organizationId: LEMNARIA.id,
    });

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id)],
    });

    expect(answer.status).toBe(200);
  });
});
