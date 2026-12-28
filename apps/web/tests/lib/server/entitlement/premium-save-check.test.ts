import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  refusalOfLockedAdditions,
  type PremiumSave,
} from "@/lib/server/entitlement/premium-save-check";

import { currentAccountWorld } from "../../../support/account-world";
import {
  NOON_UTC_MS,
  signedInClient,
} from "../../../support/consumer-mint-world";
import {
  WRITE_TOKEN,
  seedAccountDesign,
  seedTokenDesign,
  startConsumerSaveWorld,
  tokenCookieOf,
  type ConsumerSaveWorld,
} from "../../../support/consumer-save-world";
import {
  SEEDED_KITCHEN,
  kitchenHoldingPremium,
} from "../../../support/premium-candidates";
import { CONSUMER } from "../organization/directory-for-tests";
import { sha256Hex } from "@/lib/server/sha256-hex";

/**
 * The save check on its own (M21 W4, S4): what it answers and, as much, the order in which it asks. The route's
 * suites say the same things through `PUT`; these say them at the function, where an ask made out of order shows
 * as a different list.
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

const SESSION_READ = "sessions.findLive";
const ROW_READ = "loadEditable";
const PASS_READ = "premiumPass.expiryOf";
const ONE_MS = 1;

let world: ConsumerSaveWorld;
let asked: string[];

beforeEach(() => {
  world = startConsumerSaveWorld();
  asked = [];
  const expiryOf = world.premiumPassStore.expiryOf.bind(world.premiumPassStore);
  vi.spyOn(world.premiumPassStore, "expiryOf").mockImplementation((account) => {
    asked.push(PASS_READ);
    return expiryOf(account);
  });
  const recordRowRead = world.designs.calls.push.bind(world.designs.calls);
  vi.spyOn(world.designs.calls, "push").mockImplementation((...calls) => {
    asked.push(...calls.filter((call) => call === ROW_READ));
    return recordRowRead(...calls);
  });
  currentAccountWorld().intercept(SESSION_READ, (real) => {
    asked.push(SESSION_READ);
    return real();
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Runs the check with the asks forgotten, so what a test seeds is not counted among what the check asked. */
async function checkOf(save: PremiumSave) {
  asked.length = 0;
  return refusalOfLockedAdditions(save);
}

function tokenSave(
  id: string,
  overrides: Partial<PremiumSave>,
  cookie?: string,
): PremiumSave {
  return {
    organization: CONSUMER.id,
    request: new NextRequest(`https://consumer.example/api/designs/${id}`, {
      method: "PUT",
      headers: {
        "sec-fetch-site": "same-origin",
        cookie: [tokenCookieOf(id), cookie]
          .filter((pair) => pair !== undefined)
          .join("; "),
      },
    }),
    id,
    candidate: kitchenHoldingPremium(),
    credential: { kind: "write-token", hash: sha256Hex(WRITE_TOKEN) },
    expectedRevision: "1",
    ...overrides,
  };
}

describe("a candidate that holds nothing gated", () => {
  it("is let through before any row, session or pass is asked for", async () => {
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    const refusal = await checkOf(tokenSave(id, { candidate: SEEDED_KITCHEN }));

    expect(refusal).toBeUndefined();
    expect(asked).toEqual([]);
  });
});

describe("a candidate that holds gated cabinets", () => {
  it("asks the row first and nothing else when the row is not the credential's", async () => {
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    const refusal = await checkOf(
      tokenSave(id, { credential: { kind: "write-token", hash: "wrong" } }),
    );

    expect(refusal?.status).toBe(403);
    expect(asked).toEqual([ROW_READ]);
  });

  it("asks the row first and nothing else when the revision is not the stored one", async () => {
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    const refusal = await checkOf(tokenSave(id, { expectedRevision: "2" }));

    expect(refusal?.status).toBe(409);
    expect(asked).toEqual([ROW_READ]);
  });

  it("asks the row, then the session, then the pass, when a write-token save adds premium", async () => {
    const client = await signedInClient();
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    const refusal = await checkOf(tokenSave(id, {}, client.cookie));

    expect(refusal?.status).toBe(422);
    expect(asked).toEqual([ROW_READ, SESSION_READ, PASS_READ]);
  });

  it("takes the account arm's own id and reads no session of its own", async () => {
    const owner = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      owner.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      owner.account.id,
    );

    const refusal = await checkOf(
      tokenSave(id, {
        credential: { kind: "account", accountId: owner.account.id },
      }),
    );

    expect(refusal).toBeUndefined();
    expect(asked).toEqual([ROW_READ, PASS_READ]);
  });

  it("reads no pass when the stored row already holds what the candidate holds", async () => {
    const stored = kitchenHoldingPremium();
    const id = seedTokenDesign(world.designs, stored);

    const refusal = await checkOf(
      tokenSave(id, { candidate: { ...stored, presetId: "edited" } }),
    );

    expect(refusal).toBeUndefined();
    expect(asked).toEqual([ROW_READ]);
  });

  it("refuses a cabinet type the catalogue does not hold whatever the pass, and reads no pass for it", async () => {
    const owner = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      owner.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    const id = seedAccountDesign(
      world.designs,
      SEEDED_KITCHEN,
      owner.account.id,
    );
    const [first, ...rest] = SEEDED_KITCHEN.placements;
    if (first === undefined) throw new Error("the seeded kitchen is empty");
    const unresolved = {
      ...SEEDED_KITCHEN,
      placements: [
        { ...first, body: { ...first.body, buildId: "no-such-cabinet" } },
        ...rest,
      ],
    };

    const refusal = await checkOf(
      tokenSave(id, {
        candidate: unresolved,
        credential: { kind: "account", accountId: owner.account.id },
      }),
    );

    expect(refusal?.status).toBe(422);
    expect(asked).toEqual([ROW_READ]);
  });

  it("answers a 422 that carries a code and a sentence and no cabinet type", async () => {
    const id = seedTokenDesign(world.designs, SEEDED_KITCHEN);

    const refusal = await checkOf(tokenSave(id, {}));

    const body = (await refusal?.json()) as Record<string, string>;
    expect(Object.keys(body).sort()).toEqual(["code", "error"]);
    expect(JSON.stringify(body)).not.toContain("wall-lift");
    expect(refusal?.headers.get("cache-control")).toBe("no-store");
  });
});
