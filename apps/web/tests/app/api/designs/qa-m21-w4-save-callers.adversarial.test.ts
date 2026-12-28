// M21 W4, QA. `PUT` and `PATCH /api/designs/{id}` in the consumer organization: whose session and pass a save is judged
// by, which organization every collaborator is asked for, and what organization 2 sees. The session store, the pass store
// and the `designs` table are all scoped by the organization they are asked for, and the test records which organization
// every call named, so a call site that passes the wrong one fails where the shared worlds' doubles would answer anyway.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { seedSignedInAccountOf } from "../../../support/account-world";
import { paramsOf } from "../../../support/consumer-copy-world";
import {
  saveRequest,
  seedAccountDesign,
  seedTokenDesign,
  tokenCookieOf,
} from "../../../support/consumer-save-world";
import {
  PREMIUM_TYPE_ID,
  SEEDED_KITCHEN,
  kitchenHoldingPremium,
} from "../../../support/premium-candidates";
import {
  clientOf,
  staffOf,
  unconfirmedClientOf,
  type OrganizationAwareConsumerWorld,
} from "../../../support/qa-m21-w4-organization-aware-world";
import {
  clientWithPass,
  countsOfStored,
  held,
  plantPass,
  startSaveWorld,
} from "../../../support/qa-m21-w4-save-world";
import {
  CONSUMER,
  LEMNARIA,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import { FIGURE_VARIABLE } from "../../../support/consumer-mint-world";
import { SAME_ORIGIN } from "../../../support/consumer-save-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  CURRENT_SCHEMA_VERSION,
  InvalidDesignError,
  migrateDesign,
  type Design,
} from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";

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

describe("the organization every collaborator of a consumer save is asked for", () => {
  it("is the consumer organization for the row read, the write, the session and the pass", async () => {
    const client = await clientWithPass(stores, "holder@example.test");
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
    plantPass(stores, foreign.accountId);
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), foreign.cookie],
    });

    expect(answer.status).toBe(422);
    expect(countsOfStored(id, PREMIUM_TYPE_ID)).toBe(0);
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
    const unconfirmed = await unconfirmedClientOf(
      accounts,
      "unconfirmed@example.test",
    );
    plantPass(stores, unconfirmed.accountId);
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), unconfirmed.cookie],
    });

    expect(answer.status).toBe(422);
  });

  it.each(["operator", "administrator"] as const)(
    "gives a signed-in %s no pass on the token arm, whatever the table holds for it",
    async (role) => {
      const staff = await staffOf(accounts, role);
      plantPass(stores, staff.accountId);
      const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

      const answer = await put(id, kitchenHoldingPremium(), {
        cookies: [tokenCookieOf(id), staff.cookie],
      });

      expect(answer.status).toBe(422);
    },
  );

  it("counts the pass of a confirmed client on the same request, which proves the two cases above are not refused for another reason", async () => {
    const client = await clientWithPass(stores, "control@example.test");
    const id = seedTokenDesign(designs(), SEEDED_KITCHEN);

    const answer = await put(id, kitchenHoldingPremium(), {
      cookies: [tokenCookieOf(id), client.cookie],
    });

    expect(answer.status).toBe(200);
  });

  it("reads the pass of the account the save is made as, not of the owner, when two clients hold the design's two credentials", async () => {
    const owner = await clientWithPass(stores, "owner@example.test");
    const stranger = await clientOf("stranger@example.test");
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

describe("an id that cannot name a row, on a candidate that holds a gated cabinet", () => {
  const WELL_FORMED_BUT_UNKNOWN = "u".repeat(21);
  const NOT_A_DESIGN_ID = [
    "not-a-design-id",
    "n".repeat(20),
    "n".repeat(22),
    `${"n".repeat(20)}.`,
    `${"n".repeat(20)}~`,
  ];

  async function answerOf(
    id: string,
    method: "PUT" | "PATCH",
    cookies: string[],
  ) {
    const request = saveRequest(id, kitchenHoldingPremium(), {
      method,
      cookies,
    });
    const answer = await (method === "PUT" ? PUT : PATCH)(
      request,
      paramsOf(id),
    );
    return {
      status: answer.status,
      body: await answer.text(),
      cache: answer.headers.get("Cache-Control"),
    };
  }

  it.each(NOT_A_DESIGN_ID)(
    "answers %j with the very 403 a well-formed id nobody holds gets, for a free saver and a pass holder, on both methods and both credentials",
    async (id) => {
      const holder = await clientWithPass(stores, "holder@example.test");
      const free = await clientOf("free@example.test");
      const callers = [
        (design: string) => [`lemnaria_write_token_${design}=anything`],
        (design: string) => [
          `lemnaria_write_token_${design}=anything`,
          holder.cookie,
        ],
        () => [free.cookie],
        () => [holder.cookie],
      ];

      for (const method of ["PUT", "PATCH"] as const) {
        for (const cookiesOf of callers) {
          const asked = await answerOf(id, method, cookiesOf(id));
          const reference = await answerOf(
            WELL_FORMED_BUT_UNKNOWN,
            method,
            cookiesOf(WELL_FORMED_BUT_UNKNOWN),
          );

          expect(asked.status).toBe(403);
          expect(reference.status).toBe(403);
          expect(asked).toEqual(reference);
        }
      }
      // Only the eight reference reads named a row; the malformed ids named none.
      expect(held.designs.count("loadEditable")).toBe(8);
      expect(held.designs.count("saveAuthorized")).toBe(0);
    },
  );

  it("reads no pass and lands nothing for such an id, whoever asks", async () => {
    const holder = await clientWithPass(stores, "holder@example.test");
    const reads = vi.spyOn(stores.premiumPassStore, "expiryOf");
    const id = "not-a-design-id";

    await answerOf(id, "PUT", [
      `lemnaria_write_token_${id}=anything`,
      holder.cookie,
    ]);
    await answerOf(id, "PATCH", [holder.cookie]);

    expect(reads).not.toHaveBeenCalled();
    expect(held.designs.count("loadEditable")).toBe(0);
  });

  it("still lets the same id through to today's path when the candidate holds nothing gated", async () => {
    const id = "not-a-design-id";

    const answer = await put(id, SEEDED_KITCHEN, {
      cookies: [`lemnaria_write_token_${id}=anything`],
    });

    expect(answer.status).toBe(403);
    expect(held.designs.count("saveAuthorized")).toBe(1);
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
