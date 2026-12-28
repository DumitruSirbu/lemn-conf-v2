import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONSUMER } from "../../../lib/server/organization/directory-for-tests";
import { signedInClient } from "../../../support/consumer-mint-world";
import {
  seedAccountDesign,
  seedTokenDesign,
  saveRequest,
  startConsumerSaveWorld,
  tokenCookieOf,
  type ConsumerSaveWorld,
} from "../../../support/consumer-save-world";
import {
  DICTIONARY_NAMES,
  additions,
  cookieHeaderOf,
  queryStringOf,
  type Additions,
} from "../../../support/hostile-request-additions";
import {
  SEEDED_KITCHEN,
  kitchenHoldingPremium,
  premiumPlacementIdsOf,
} from "../../../support/premium-candidates";

/**
 * W4-5 for the consumer save: nothing a request adds changes whether premium may be added, whose pass counts, or what
 * the answer is. The names are the ones a leak would plausibly read; the values include the id of a second account that
 * holds an unexpired pass. An added top-level body member is refused by the strict schema and never accepted with premium.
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

const { PUT } = await import("../../../../src/app/api/designs/[id]/route");

const FAR_FUTURE = new Date("2099-01-01T00:00:00.000Z");
const PROPERTY_RUNS = 60;

let world: ConsumerSaveWorld;
let secondAccountId: string;

beforeEach(async () => {
  world = startConsumerSaveWorld();
  world.letTheBucketAdmit();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const second = await signedInClient("second@example.test");
  secondAccountId = second.account.id;
  world.premiumPassTables.plant(CONSUMER.id, secondAccountId, FAR_FUTURE);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

type Design = typeof SEEDED_KITCHEN;

function hasForeignBodyMember(extra: Additions): boolean {
  return extra.body.some(([name]) => !Object.hasOwn(SEEDED_KITCHEN, name));
}

/** Headers, cookies and query members only: every run is judged by the check, none stops at the schema. */
function aroundTheBody(): fc.Arbitrary<Additions> {
  return additions(secondAccountId).map((extra) => ({ ...extra, body: [] }));
}

/** At least one top-level body member the design does not have. */
function withForeignBodyMember(): fc.Arbitrary<Additions> {
  return additions(secondAccountId).filter(hasForeignBodyMember);
}

async function putWith(
  id: string,
  candidate: Design,
  { cookie, extra }: { cookie: string; extra: Additions },
) {
  const body = JSON.stringify({
    ...Object.fromEntries(extra.body),
    ...candidate,
  });
  return PUT(
    saveRequest(id, candidate, {
      body,
      revision: world.designs.revisionOf(id),
      cookies: [cookieHeaderOf(cookie, extra)],
      headers: Object.fromEntries(extra.headers),
      query: queryStringOf(extra),
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("nothing a request adds changes what a consumer save may add", () => {
  it("answers a free token holder's premium addition with 422 whatever it adds, though another account holds a pass", async () => {
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    await fc.assert(
      fc.asyncProperty(aroundTheBody(), async (extra) => {
        const answer = await putWith(id, kitchenHoldingPremium(), {
          cookie: tokenCookieOf(id),
          extra,
        });

        expect(answer.status).toBe(422);
        expect(world.designs.storedDesign(id)).toEqual(SEEDED_KITCHEN);
        expect(world.designs.count("saveAuthorized")).toBe(0);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("answers a free account's premium addition with 422 whatever it adds", async () => {
    const owner = await signedInClient("owner@example.test");
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      owner.account.id,
    );

    await fc.assert(
      fc.asyncProperty(aroundTheBody(), async (extra) => {
        const answer = await putWith(id, kitchenHoldingPremium(), {
          cookie: owner.cookie,
          extra,
        });

        expect(answer.status).toBe(422);
        expect(premiumPlacementIdsOf(world.designs.storedDesign(id))).toEqual(
          [],
        );
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("accepts a premium addition by the account that holds the pass whatever it adds", async () => {
    const owner = await signedInClient("holder@example.test");
    world.premiumPassTables.plant(CONSUMER.id, owner.account.id, FAR_FUTURE);

    await fc.assert(
      fc.asyncProperty(aroundTheBody(), async (extra) => {
        const id = seedAccountDesign(
          world.designs,
          SEEDED_KITCHEN,
          owner.account.id,
        );

        const answer = await putWith(id, kitchenHoldingPremium(), {
          cookie: owner.cookie,
          extra,
        });

        expect(answer.status).toBe(200);
        expect(
          premiumPlacementIdsOf(world.designs.storedDesign(id)),
        ).toHaveLength(1);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("does not count another account's pass for a free account, even when the request names that account", async () => {
    const free = await signedInClient("free@example.test");

    await fc.assert(
      fc.asyncProperty(aroundTheBody(), async (extra) => {
        const id = seedAccountDesign(
          world.designs,
          SEEDED_KITCHEN,
          free.account.id,
        );

        const answer = await putWith(id, kitchenHoldingPremium(), {
          cookie: free.cookie,
          extra,
        });

        expect(answer.status).toBe(422);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("refuses an added top-level body member with 400 and writes nothing, even for the account that holds the pass", async () => {
    const owner = await signedInClient("holder@example.test");
    world.premiumPassTables.plant(CONSUMER.id, owner.account.id, FAR_FUTURE);
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      owner.account.id,
    );

    await fc.assert(
      fc.asyncProperty(withForeignBodyMember(), async (extra) => {
        const answer = await putWith(id, kitchenHoldingPremium(), {
          cookie: owner.cookie,
          extra,
        });

        expect(answer.status).toBe(400);
        expect(world.designs.storedDesign(id)).toEqual(SEEDED_KITCHEN);
        expect(world.designs.count("saveAuthorized")).toBe(0);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("is a property that can fail: the dictionary names and the second account's id are among what it sends", () => {
    const samples = fc.sample(additions(secondAccountId), 300);
    const names = new Set(
      samples.flatMap(({ headers, cookies, query, body }) =>
        [...headers, ...cookies, ...query, ...body].map(([name]) => name),
      ),
    );
    const values = samples.flatMap(({ headers }) =>
      headers.map(([, value]) => value),
    );

    for (const name of DICTIONARY_NAMES) expect(names).toContain(name);
    expect(values).toContain(secondAccountId);
    expect(
      fc.sample(aroundTheBody(), 50).every(({ body }) => body.length === 0),
    ).toBe(true);
  });
});
