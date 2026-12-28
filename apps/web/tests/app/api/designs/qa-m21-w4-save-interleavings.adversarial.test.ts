// M21 W4, QA. `PUT` and `PATCH /api/designs/{id}` in the consumer organization: how a save that adds a premium cabinet
// is judged when writers, revisions and cabinet types move under it. What the implementer's own save tests could not
// catch, because their doubles answer whoever asks:
// - the premium set is mutable, so a type can be premium through a catalogue equivalent, and two types can be traded;
// - a concurrent writer is let in after each await of the check, not only before the write;
// - the revision the caller names is swept over shapes no example named.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { paramsOf } from "../../../support/consumer-copy-world";
import {
  saveRequest,
  seedTokenDesign,
  tokenCookieOf,
} from "../../../support/consumer-save-world";
import {
  PREMIUM_TYPE_ID,
  SEEDED_KITCHEN,
  kitchenHoldingPremium,
  kitchenHoldingTwoPremium,
  swappedInto,
} from "../../../support/premium-candidates";
import { type OrganizationAwareConsumerWorld } from "../../../support/qa-m21-w4-organization-aware-world";
import {
  clientWithPass,
  countsOf,
  countsOfStored,
  held,
  startSaveWorld,
} from "../../../support/qa-m21-w4-save-world";
import { CONSUMER } from "../../../lib/server/organization/directory-for-tests";
import {} from "../../../support/consumer-mint-world";
import { WRITE_TOKEN } from "../../../support/consumer-save-world";
import {} from "../../../support/request-world";
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";

const OTHER_WRITER = { ...SEEDED_KITCHEN, presetId: "the-other-writer" };

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/qa-m21-w4-save-world").then((world) =>
    world.saveRepositoryModule(),
  ),
);
vi.mock("@/lib/server/entitlement/cabinet-tiering", (importOriginal) =>
  import("../../../support/qa-m21-w4-save-world").then((world) =>
    world.mutablePremiumTieringModule(
      importOriginal as Parameters<typeof world.mutablePremiumTieringModule>[0],
    ),
  ),
);

const { PATCH, PUT } = await import(
  "../../../../src/app/api/designs/[id]/route"
);

let world: OrganizationAwareConsumerWorld;
let stores: OrganizationAwareConsumerWorld["stores"];
let accounts: OrganizationAwareConsumerWorld["accounts"];

beforeEach(() => {
  world = startSaveWorld();
  ({ stores, accounts } = world);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const designs = () => held.designs;

function put(
  id: string,
  design: Design,
  init: Parameters<typeof saveRequest>[2] = {},
): Promise<Response> {
  return PUT(saveRequest(id, design, init), paramsOf(id));
}

describe("a concurrent writer let in after each step of the check", () => {
  const AFTER_EACH_STEP = [
    "the row is read",
    "the session is read",
    "the pass is read",
  ] as const;

  it.each(AFTER_EACH_STEP)(
    "ends in the other writer's design and a 409 for the saver, never a landed premium body: %s",
    async (step) => {
      const client = await clientWithPass(stores, "holder@example.test");
      const id = seedTokenDesign(designs(), SEEDED_KITCHEN);
      const concurrently = () => {
        designs().writeConcurrently(id, OTHER_WRITER);
      };
      if (step === "the row is read") held.afterLoad = concurrently;
      if (step === "the session is read") {
        const findLive = accounts
          .storesOf(CONSUMER.id)
          .sessions.findLive.bind(accounts.storesOf(CONSUMER.id).sessions);
        vi.spyOn(
          accounts.storesOf(CONSUMER.id).sessions,
          "findLive",
        ).mockImplementation(async (request) => {
          const answer = await findLive(request);
          concurrently();
          return answer;
        });
      }
      if (step === "the pass is read") {
        const expiryOf = stores.premiumPassStore.expiryOf.bind(
          stores.premiumPassStore,
        );
        vi.spyOn(stores.premiumPassStore, "expiryOf").mockImplementation(
          async (accountId) => {
            const answer = await expiryOf(accountId);
            concurrently();
            return answer;
          },
        );
      }

      const answer = await put(id, kitchenHoldingPremium(), {
        cookies: [tokenCookieOf(id), client.cookie],
      });

      expect(answer.status).toBe(409);
      expect(designs().storedDesign(id)).toEqual(OTHER_WRITER);
      expect(designs().revisionOf(id)).toBe("2");
    },
  );

  it("lets a harmless save win a race against a premium one that names the same revision, and refuses the loser", async () => {
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);
    const client = await clientWithPass(stores, "holder@example.test");

    const [harmless, premium] = await Promise.all([
      put(
        id,
        { ...SEEDED_KITCHEN, presetId: "harmless" },
        {
          cookies: [tokenCookieOf(id)],
        },
      ),
      put(id, kitchenHoldingPremium(), {
        cookies: [tokenCookieOf(id), client.cookie],
      }),
    ]);

    expect([harmless.status, premium.status].sort()).toEqual([200, 409]);
    expect(designs().revisionOf(id)).toBe("2");
  });

  it("lets exactly one of two premium saves by a pass holder land at one revision", async () => {
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);
    const client = await clientWithPass(stores, "holder@example.test");
    const cookies = [tokenCookieOf(id), client.cookie];

    const answers = await Promise.all([
      put(id, kitchenHoldingPremium(), { cookies }),
      put(id, kitchenHoldingTwoPremium(), { cookies }),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(designs().revisionOf(id)).toBe("2");
  });

  it("refuses both of two parallel premium saves by a free saver with 422 and writes neither", async () => {
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);
    const cookies = [tokenCookieOf(id)];

    const answers = await Promise.all([
      put(id, kitchenHoldingPremium(), { cookies }),
      put(id, kitchenHoldingTwoPremium(), { cookies }),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([422, 422]);
    expect(designs().revisionOf(id)).toBe("1");
    expect(designs().count("saveAuthorized")).toBe(0);
  });

  it("does not let a free saver land a premium body by naming the revision a concurrent save is about to create", async () => {
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);
    designs().beforeWrite = (savedId) => {
      designs().writeConcurrently(savedId, OTHER_WRITER);
    };

    const racing = await Promise.all([
      put(id, kitchenHoldingPremium(), {
        revision: "2",
        cookies: [tokenCookieOf(id)],
      }),
      put(
        id,
        { ...SEEDED_KITCHEN, presetId: "harmless" },
        { cookies: [tokenCookieOf(id)] },
      ),
    ]);

    expect(racing[0].status).toBe(409);
    expect(countsOfStored(id, PREMIUM_TYPE_ID)).toBe(0);
  });
});

describe("a revision the caller names", () => {
  const NOT_THE_STORED_ONE = [
    "2",
    "9",
    "10",
    "9223372036854775807",
    "9223372036854775808",
    "99999999999999999999999999",
    "01",
    "001",
    "0",
    "-1",
    "1.0",
    "1e0",
    "+1",
    "0x1",
    "",
  ];

  it.each(NOT_THE_STORED_ONE)(
    "%j never lands a premium body and never reaches the 422 for a free saver or the 200 for a pass holder",
    async (revision) => {
      const client = await clientWithPass(stores, "holder@example.test");
      const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

      const free = await put(id, kitchenHoldingPremium(), {
        revision,
        cookies: [tokenCookieOf(id)],
      });
      const holder = await put(id, kitchenHoldingPremium(), {
        revision,
        cookies: [tokenCookieOf(id), client.cookie],
      });

      expect([200, 422]).not.toContain(free.status);
      expect([200, 422]).not.toContain(holder.status);
      expect(free.status).toBe(holder.status);
      expect(countsOfStored(id, PREMIUM_TYPE_ID)).toBe(0);
      expect(designs().revisionOf(id)).toBe("1");
    },
  );

  it("is answered the same, with no 422, by a caller whose credential cannot write the design", async () => {
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

    const answer = await put(id, kitchenHoldingPremium(), {
      revision: "1",
      cookies: [`lemnaria_write_token_${id}=${WRITE_TOKEN}-not`],
    });

    expect(answer.status).toBe(403);
    expect(Object.keys((await answer.json()) as object)).toEqual(["error"]);
  });
});

describe("premium removed and added back, and one premium type traded for another", () => {
  it("refuses a free saver who removes the premium body in one save and puts it back in the next", async () => {
    const id = seedTokenDesign(designs(), kitchenHoldingPremium());
    const cookies = [tokenCookieOf(id)];

    const removal = await put(id, SEEDED_KITCHEN, { cookies });
    const readdition = await put(id, kitchenHoldingPremium(), {
      revision: "2",
      cookies,
    });

    expect([removal.status, readdition.status]).toEqual([200, 422]);
    expect(countsOfStored(id, PREMIUM_TYPE_ID)).toBe(0);
  });

  it("refuses the re-addition even though the very first revision held the type: the stored revision is the one named", async () => {
    const id = seedTokenDesign(designs(), kitchenHoldingPremium());
    await put(id, SEEDED_KITCHEN, { cookies: [tokenCookieOf(id)] });

    const stale = await put(id, kitchenHoldingPremium(), {
      revision: "1",
      cookies: [tokenCookieOf(id)],
    });

    expect(stale.status).toBe(409);
  });

  it("refuses to trade one premium type for another premium type", async () => {
    held.premium = new Set([PREMIUM_TYPE_ID, "wall-cabinet"]);
    const holdingFirst = kitchenHoldingPremium();
    const placementId = holdingFirst.placements.find(
      ({ body }) => body.buildId === PREMIUM_TYPE_ID,
    )?.id;
    expect(placementId).toBeDefined();
    const id = seedTokenDesign(designs(), holdingFirst);
    const traded = swappedInto(holdingFirst, placementId ?? "", "wall-cabinet");
    expect(countsOf(traded, "wall-cabinet")).toBeGreaterThan(0);
    expect(countsOf(traded, PREMIUM_TYPE_ID)).toBe(0);

    const answer = await put(id, traded, { cookies: [tokenCookieOf(id)] });

    expect(answer.status).toBe(422);
    expect(countsOfStored(id, PREMIUM_TYPE_ID)).toBe(1);
  });

  it("allows the pass holder the same trade", async () => {
    held.premium = new Set([PREMIUM_TYPE_ID, "wall-cabinet"]);
    const client = await clientWithPass(stores, "holder@example.test");
    const holdingFirst = kitchenHoldingPremium();
    const placementId =
      holdingFirst.placements.find(
        ({ body }) => body.buildId === PREMIUM_TYPE_ID,
      )?.id ?? "";
    const id = seedTokenDesign(designs(), holdingFirst);

    const answer = await put(
      id,
      swappedInto(holdingFirst, placementId, "wall-cabinet"),
      { cookies: [tokenCookieOf(id), client.cookie] },
    );

    expect(answer.status).toBe(200);
  });
});

describe("a type that is premium through a catalogue equivalent, not through the id it carries", () => {
  const SEEDED_SINK_ID = "base-sink-800";
  const SINK_TYPE_ID = "base-sink";

  function sinkPlacementId(design: Design): string {
    const found = design.placements.find(
      ({ body }) => body.buildId === SEEDED_SINK_ID,
    );
    if (found === undefined) throw new Error("the seeded kitchen has no sink");
    return found.id;
  }

  beforeEach(() => {
    held.premium = new Set([SINK_TYPE_ID]);
  });

  it("saves the seeded kitchen again for a free saver: the seeded sink it already holds is not an addition", async () => {
    const id = seedTokenDesign(designs(), KITCHEN_L_DESIGN);

    const answer = await put(
      id,
      { ...KITCHEN_L_DESIGN, presetId: "edited" },
      { cookies: [tokenCookieOf(id)] },
    );

    expect(answer.status).toBe(200);
    expect(designs().count("loadEditable")).toBe(1);
  });

  it("refuses a free saver a first sink in a design that held none", async () => {
    const without = {
      ...KITCHEN_L_DESIGN,
      placements: KITCHEN_L_DESIGN.placements.filter(
        ({ body }) => body.buildId !== SEEDED_SINK_ID,
      ),
    };
    const id = seedTokenDesign(designs(), without);

    const answer = await put(id, KITCHEN_L_DESIGN, {
      cookies: [tokenCookieOf(id)],
    });

    expect(answer.status).toBe(422);
  });

  it("counts a second sink next to the seeded one, whichever id it carries: the insertable id is an addition", async () => {
    const id = seedTokenDesign(designs(), KITCHEN_L_DESIGN);
    const second = swappedInto(KITCHEN_L_DESIGN, "p2", SINK_TYPE_ID);
    expect(countsOf(second, SEEDED_SINK_ID)).toBe(1);
    expect(countsOf(second, SINK_TYPE_ID)).toBe(1);

    const answer = await put(id, second, { cookies: [tokenCookieOf(id)] });

    expect(answer.status).toBe(422);
    expect(countsOfStored(id, SINK_TYPE_ID)).toBe(0);
  });

  it("does not count the sink's own rebuild (the seeded id swapped for the insertable one) as an addition", async () => {
    const id = seedTokenDesign(designs(), KITCHEN_L_DESIGN);
    const rebuilt = swappedInto(
      KITCHEN_L_DESIGN,
      sinkPlacementId(KITCHEN_L_DESIGN),
      SINK_TYPE_ID,
    );

    const answer = await put(id, rebuilt, { cookies: [tokenCookieOf(id)] });

    expect(answer.status).toBe(200);
  });
});

describe("PATCH, which shares the check", () => {
  it("refuses a free saver's premium addition and lets the pass holder's through, as PUT does", async () => {
    const client = await clientWithPass(stores, "holder@example.test");
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);
    const patch = (cookies: string[], revision: string) =>
      PATCH(
        saveRequest(id, kitchenHoldingPremium(), {
          method: "PATCH",
          revision,
          cookies,
        }),
        { params: Promise.resolve({ id }) },
      );

    const free = await patch([tokenCookieOf(id)], "1");
    const holder = await patch([tokenCookieOf(id), client.cookie], "1");

    expect([free.status, holder.status]).toEqual([422, 200]);
  });
});
