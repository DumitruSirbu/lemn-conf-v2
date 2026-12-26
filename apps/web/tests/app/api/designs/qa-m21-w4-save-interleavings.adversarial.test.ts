// M21 W4, QA. `PUT` and `PATCH /api/designs/{id}` in the consumer organization: what the implementer's own save tests
// could not catch because their doubles answer whoever asks.
//
// Differences from `consumer-save.test.ts`, each on purpose:
// - the session store, the pass store and the `designs` table are all scoped by the organization they are asked for, and
//   the test records which organization every call named, so a call site that passes the wrong one fails;
// - the premium set is mutable, so a type can be premium through a catalogue equivalent, and two types can be traded;
// - a concurrent writer is let in after each await of the check, not only before the write.
import {
  CURRENT_SCHEMA_VERSION,
  InvalidDesignError,
  KITCHEN_L_DESIGN,
  migrateDesign,
  type Design,
} from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SESSION_COOKIE_NAME,
  mintSessionValue,
} from "@/lib/server/account/session-cookie";
import { AuthorizedDesignStore } from "../../../support/authorized-design-store";
import {
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import {
  NOON_UTC_MS,
  FIGURE_VARIABLE,
} from "../../../support/consumer-mint-world";
import {
  SAME_ORIGIN,
  WRITE_TOKEN,
  saveRequest,
  seedAccountDesign,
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
import {
  CONSUMER,
  LEMNARIA,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
  useOrganizationDirectory,
  type ConsumerStores,
} from "../../../support/request-world";

const held = vi.hoisted(() => ({
  designs: undefined as unknown as { current: AuthorizedDesignStore },
  premium: new Set<string>(),
  repositoryAsks: [] as { getter: string; organization: number }[],
  afterLoad: undefined as (() => void) | undefined,
}));
held.designs = { current: undefined as unknown as AuthorizedDesignStore };

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () => ({
  getRepository: (organization: OrganizationId) => {
    held.repositoryAsks.push({ getter: "getRepository", organization });
    return held.designs.current.repositoryModule().getRepository(organization);
  },
  getEditableDesignRepository: (organization: OrganizationId) => {
    held.repositoryAsks.push({
      getter: "getEditableDesignRepository",
      organization,
    });
    const inner = held.designs.current
      .repositoryModule()
      .getEditableDesignRepository(organization);
    return {
      loadEditable: async (
        lookup: Parameters<typeof inner.loadEditable>[0],
      ) => {
        const answer = await inner.loadEditable(lookup);
        held.afterLoad?.();
        return answer;
      },
    };
  },
}));
vi.mock("@/lib/server/entitlement/cabinet-tiering", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/lib/server/entitlement/cabinet-tiering")
    >();
  return {
    ...original,
    cabinetTieringOf: (design: Design) => {
      const real = original.cabinetTieringOf(design);
      return {
        catalog: real.catalog,
        tierOf: (buildId: string) =>
          held.premium.has(buildId)
            ? ("premium" as const)
            : real.tierOf(buildId),
      };
    },
  };
});

const { PATCH, PUT } = await import(
  "../../../../src/app/api/designs/[id]/route"
);

const ONE_MS = 1;
const OTHER_WRITER = { ...SEEDED_KITCHEN, presetId: "the-other-writer" };

let stores: ConsumerStores;
let accounts: OrganizationAwareAccountWorld;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON_UTC_MS);
  vi.stubEnv(FIGURE_VARIABLE, "1");
  held.designs.current = new AuthorizedDesignStore();
  held.premium = new Set([PREMIUM_TYPE_ID]);
  held.repositoryAsks.length = 0;
  held.afterLoad = undefined;
  stores = serveRequestsAsConsumerOrganization();
  accounts = freshOrganizationAwareAccountWorld([CONSUMER.id, LEMNARIA.id]);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const designs = (): AuthorizedDesignStore => held.designs.current;

function put(
  id: string,
  design: Design,
  init: Parameters<typeof saveRequest>[2] = {},
): Promise<Response> {
  return PUT(saveRequest(id, design, init), {
    params: Promise.resolve({ id }),
  });
}

async function clientWithPass(email: string) {
  const client = await seedSignedInAccountOf(CONSUMER.id, email);
  stores.premiumPassTables.plant(
    CONSUMER.id,
    client.accountId,
    new Date(NOON_UTC_MS + ONE_MS),
  );
  return client;
}

function countsOf(design: Design, buildId: string): number {
  return design.placements.filter(({ body }) => body.buildId === buildId)
    .length;
}

describe("the organization every collaborator of a consumer save is asked for", () => {
  it("is the consumer organization for the row read, the write, the session and the pass", async () => {
    const client = await clientWithPass("holder@example.test");
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);
    const reads = vi.spyOn(stores.premiumPassStore, "expiryOf");

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), client.cookie],
    });

    expect(answer.status).toBe(200);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(held.repositoryAsks.map(({ organization }) => organization)).toEqual(
      held.repositoryAsks.map(() => CONSUMER.id),
    );
    expect(accounts.asked.sessions.length).toBeGreaterThan(0);
    expect(new Set(accounts.asked.sessions)).toEqual(new Set([CONSUMER.id]));
  });

  it("does not count a pass a session of the other organization's account holds: the session is not found on this host", async () => {
    const foreign = await seedSignedInAccountOf(
      LEMNARIA.id,
      "foreign@example.test",
    );
    stores.premiumPassTables.plant(
      CONSUMER.id,
      foreign.accountId,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), foreign.cookie],
    });

    expect(answer.status).toBe(422);
    expect(countsOfStored(id, PREMIUM_TYPE_ID)).toBe(0);
  });
});

function countsOfStored(id: string, buildId: string): number {
  return countsOf(designs().storedDesign(id), buildId);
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
      const client = await clientWithPass("holder@example.test");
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
    const client = await clientWithPass("holder@example.test");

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
    const client = await clientWithPass("holder@example.test");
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
      const client = await clientWithPass("holder@example.test");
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
    const client = await clientWithPass("holder@example.test");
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

describe("what the real repository does with a stored row the double would have judged", () => {
  it("raises InvalidDesignError for a stored document holding an unplaceable body, which the route answers 500 for a gated candidate only", async () => {
    const [first, ...rest] = SEEDED_KITCHEN.placements;
    if (first === undefined) throw new Error("no placement");
    const stored = {
      ...SEEDED_KITCHEN,
      placements: [
        {
          ...first,
          body: { ...first.body, buildId: "a-body-nobody-declared" },
        },
        ...rest,
      ],
    };
    let failure: unknown;
    try {
      migrateDesign(CURRENT_SCHEMA_VERSION, JSON.parse(JSON.stringify(stored)));
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeInstanceOf(InvalidDesignError);
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);
    designs().loadFailure = failure as Error;

    const gated = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id)],
    });
    const plain = await put(id, SEEDED_KITCHEN, {
      cookies: [tokenCookieOf(id)],
    });

    expect([gated.status, plain.status]).toEqual([500, 200]);
  });
});

describe("a credential that could write but no pass the request can claim", () => {
  it("gives an unconfirmed client's session no pass on the token arm, whatever the table holds for it", async () => {
    const unconfirmed = await seedUnconfirmedClientWithPass();
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), unconfirmed.cookie],
    });

    expect(answer.status).toBe(422);
  });

  async function seedUnconfirmedClientWithPass() {
    const { accounts: accountStore, sessions } = accounts.storesOf(CONSUMER.id);
    const created = await accountStore.createUnverified({
      email: "unconfirmed@example.test",
      emailNormalForm: "unconfirmed@example.test",
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "placeholder",
      passwordHash:
        "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    });
    if (created.kind !== "created") throw new Error("seed refused");
    stores.premiumPassTables.plant(
      CONSUMER.id,
      created.accountId,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const value = mintSessionValue();
    const { createHash } = await import("node:crypto");
    const session = await sessions.create({
      tokenHash: createHash("sha256").update(value, "utf8").digest("hex"),
      accountId: created.accountId,
      expectedPasswordHash:
        "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      absoluteExpiresAt: new Date(NOON_UTC_MS + 86_400_000),
    });
    expect(session.kind).toBe("created");
    return { cookie: `${SESSION_COOKIE_NAME}=${value}` };
  }

  it.each(["operator", "administrator"] as const)(
    "gives a signed-in %s no pass on the token arm, whatever the table holds for it",
    async (role) => {
      const staff = await clientWithPass(`${role}@example.test`);
      accounts.storesOf(CONSUMER.id).accounts.setRoleOf(staff.accountId, role);
      const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

      const answer = await put(id, kitchenHoldingPremium(), {
        cookies: [tokenCookieOf(id), staff.cookie],
      });

      expect(answer.status).toBe(422);
    },
  );

  it("counts the pass of a confirmed client on the same request, which proves the two cases above are not refused for another reason", async () => {
    const client = await clientWithPass("control@example.test");
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), client.cookie],
    });

    expect(answer.status).toBe(200);
  });

  it("reads the pass of the account the save is made as, not of the owner, when two clients hold the design's two credentials", async () => {
    const owner = await clientWithPass("owner@example.test");
    const stranger = await seedSignedInAccountOf(
      CONSUMER.id,
      "stranger@example.test",
    );
    const id = seedAccountDesign(designs(), SEEDED_KITCHEN, owner.accountId);

    const asStranger = await put(id, kitchenHoldingPremium(), {
      cookies: [stranger.cookie],
    });
    const asOwner = await put(id, kitchenHoldingPremium(), {
      cookies: [owner.cookie],
    });

    expect([asStranger.status, asOwner.status]).toEqual([403, 200]);
  });
});

describe("a kind the route cannot place", () => {
  it("writes nothing and answers no success for a kind outside the union: the save is never made unjudged", async () => {
    const foreign = 9 as OrganizationId;
    useOrganizationDirectory({
      resolveHost: () =>
        Promise.resolve({
          id: foreign,
          slug: "foreign",
          kind: "something-else" as "consumer",
          displayName: "foreign",
          status: "active",
        }),
      listOrganizations: () => Promise.resolve([]),
    });
    serveRequestsFrom("foreign.example");
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN, {
      organizationId: foreign,
    });

    const outcome = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id)],
    }).then(
      (answer) => ({ answered: answer.status }),
      (failure: unknown) => ({ threw: String(failure) }),
    );

    expect(designs().count("saveAuthorized")).toBe(0);
    expect(designs().revisionOf(id)).toBe("1");
    expect(countsOfStored(id, PREMIUM_TYPE_ID)).toBe(0);
    expect(
      "answered" in outcome ? outcome.answered : 500,
    ).toBeGreaterThanOrEqual(400);
  });
});

describe("PATCH, which shares the check", () => {
  it("refuses a free saver's premium addition and lets the pass holder's through, as PUT does", async () => {
    const client = await clientWithPass("holder@example.test");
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

describe("the organization 2 save is untouched even with the consumer figure malformed", () => {
  it.each([
    ["PUT", PUT],
    ["PATCH", PATCH],
  ] as const)(
    "%s adds the premium body, reads no row, no session and no pass, and answers 200",
    async (method, handler) => {
      vi.stubEnv(FIGURE_VARIABLE, "garbage");
      useOrganizationDirectory(directoryWithFallback());
      serveRequestsFrom("unmapped.example");
      const id = seedTokenDesign(designs(), SEEDED_KITCHEN, {
        organizationId: LEMNARIA.id,
      });
      const request = saveRequest(id, kitchenHoldingPremium(), {
        method,
        cookies: [tokenCookieOf(id)],
        headers: SAME_ORIGIN,
      });

      const answer = await handler(request, {
        params: Promise.resolve({ id }),
      });

      expect(answer.status).toBe(200);
      expect(designs().count("loadEditable")).toBe(0);
      expect(accounts.asked.sessions).toEqual([]);
    },
  );
});
