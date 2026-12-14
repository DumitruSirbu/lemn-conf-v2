import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SAMPLE_PRICE_BOOK, type ItemRef } from "@lemnaria/configurator-domain";

import { STAFF_PRICE_USAGE_BY_ACCOUNT_POLICY } from "@/lib/server/rate-limit/limit-policy";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { readPublishPage } from "@/price-dashboard/publish-source";

import {
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
} from "../../../support/account-world";
import {
  saveBody,
  putDefaults,
} from "../../../support/kitchen-defaults-route-world";
import { deleting, plantDraft } from "../../../support/planted-draft";
import {
  changeDraft,
  currentDraftRevision,
  publishBody,
  publishDraft,
  readUsage,
} from "../../../support/price-dashboard-requests";
import {
  freshPriceDashboardWorld,
  type PriceDashboardWorld,
} from "../../../support/price-dashboard-world";
import { freshStaffWorld, signedInAs } from "../../../support/staff-world";
import { LEMNARIA_ORGANIZATION } from "../../../support/test-organizations";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffAuditStoreModule(),
  ),
);
vi.mock("@/lib/server/price-stores", () =>
  import("../../../support/price-dashboard-world").then((world) =>
    world.priceStoresModule(),
  ),
);

/**
 * A draft change or a publish that deletes a row the active book states counts the saved designs that use it, and that
 * count is charged to the account's item-usage bucket (ADR 0187): once, just before the count, so a
 * refused charge reads nothing and writes nothing. A request that runs no count is not charged.
 */

const USAGE_BUCKET = STAFF_PRICE_USAGE_BY_ACCOUNT_POLICY;
const VENEER: ItemRef = { kind: "material", tierId: "material.veneer" };
const PREMIUM: ItemRef = { kind: "hardware", tierId: "hardware.premium" };
const RATE_LIMITED = { status: "rate-limited" };
const UNAVAILABLE = { status: "unavailable" };
/** One line for the one refusal, under the bucket's own event: the draft event writes none for it. */
const USAGE_BUCKET_LIMITED_LINE = {
  organizationId: LEMNARIA_ORGANIZATION,
  event: "staff-price-usage",
  outcome: "limited",
  policy: USAGE_BUCKET.name,
};
const USAGE_BUCKET_UNAVAILABLE_LINE = {
  organizationId: LEMNARIA_ORGANIZATION,
  event: "staff-price-usage",
  outcome: "unavailable",
};

let prices: PriceDashboardWorld;
let cookie: string;
let tokenHash: string;
let logged: ReturnType<typeof captureConsole>;

beforeEach(async () => {
  freshAccountWorld();
  freshStaffWorld();
  prices = await freshPriceDashboardWorld({ book: SAMPLE_PRICE_BOOK });
  logged = captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  const { session } = await signedInAs({ role: "administrator" });
  cookie = session.cookie;
  tokenHash = session.tokenHash;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function deleteRow(item: ItemRef): Promise<Response> {
  return changeDraft({
    cookie,
    json: {
      expectedDraftRevision: await currentDraftRevision(),
      change: { address: { kind: "item-deleted", item }, value: true },
    },
  });
}

async function publish(): Promise<Response> {
  return publishDraft({ cookie, json: await publishBody() });
}

function theDesignCountReader() {
  return vi.spyOn(prices.defaults, "countEach");
}

function usageChargesMade(): number {
  return limiterLedger.counted.filter((name) => name === USAGE_BUCKET.name)
    .length;
}

function spendTheUsageBucket(): void {
  limiterLedger.preload(USAGE_BUCKET.name, USAGE_BUCKET.figure);
}

async function whatIsStored() {
  return {
    versions: (await prices.stores.priceBook.listVersions({ page: 1 })).total,
    draft: await prices.stores.priceBook.readDraft(),
    auditRows: prices.ledger.heldEvents().length,
  };
}

describe("a draft change that deletes a row the book states", () => {
  it("is refused 429 with nothing counted and nothing written once the usage bucket is spent", async () => {
    spendTheUsageBucket();
    const countReader = theDesignCountReader();
    const before = await whatIsStored();

    const answer = await deleteRow(VENEER);

    expect(answer.status).toBe(429);
    expect(await jsonOf(answer)).toEqual(RATE_LIMITED);
    expect(logged.accountLines()).toEqual([USAGE_BUCKET_LIMITED_LINE]);
    expect(countReader).not.toHaveBeenCalled();
    expect(await whatIsStored()).toEqual(before);
  });

  it("is served at the figure-th charge and refused at the next, each charged once and the count run once", async () => {
    limiterLedger.preload(USAGE_BUCKET.name, USAGE_BUCKET.figure - 1);
    const countReader = theDesignCountReader();

    const atTheFigure = await deleteRow(VENEER);
    const pastTheFigure = await deleteRow(PREMIUM);

    expect([atTheFigure.status, pastTheFigure.status]).toEqual([200, 429]);
    expect(usageChargesMade()).toBe(2);
    expect(countReader).toHaveBeenCalledTimes(1);
  });

  it("is 503 with nothing counted and nothing written when the usage bucket cannot count: it fails closed", async () => {
    limiterLedger.unavailable.add(USAGE_BUCKET.name);
    const countReader = theDesignCountReader();
    const before = await whatIsStored();

    const answer = await deleteRow(VENEER);

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual(UNAVAILABLE);
    expect(logged.accountLines()).toEqual([USAGE_BUCKET_UNAVAILABLE_LINE]);
    expect(countReader).not.toHaveBeenCalled();
    expect(await whatIsStored()).toEqual(before);
  });

  it("draws on the bucket the item-usage question draws on", async () => {
    limiterLedger.preload(USAGE_BUCKET.name, USAGE_BUCKET.figure - 1);
    expect((await deleteRow(VENEER)).status).toBe(200);

    const question = await readUsage({ cookie, json: { items: [VENEER] } });

    expect(question.status).toBe(429);
  });
});

describe("a draft write that runs no count of saved designs", () => {
  it("is not charged, whether the usage bucket is spent or not: a change to a price", async () => {
    spendTheUsageBucket();
    limiterLedger.counted.length = 0;

    const answer = await changeDraft({
      cookie,
      json: {
        expectedDraftRevision: await currentDraftRevision(),
        change: { address: { kind: "provisional" }, value: false },
      },
    });

    expect(answer.status).toBe(200);
    expect(limiterLedger.counted).toEqual([]);
  });

  it("is not charged for the deletion of a saved default, which is refused before any count", async () => {
    const saved = await putDefaults({
      cookie,
      json: await saveBody({ hardwareTierId: PREMIUM.tierId }),
    });
    expect(saved.status).toBe(200);
    spendTheUsageBucket();
    limiterLedger.counted.length = 0;
    const countReader = theDesignCountReader();

    const answer = await deleteRow(PREMIUM);

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({
      status: "invalid-input",
      issues: [{ field: "change", code: "ITEM_IS_DEFAULT" }],
    });
    expect(limiterLedger.counted).toEqual([]);
    expect(countReader).not.toHaveBeenCalled();
  });
});

describe("a publish that deletes a row the book states", () => {
  it("is refused 429 with nothing counted and nothing written once the usage bucket is spent", async () => {
    await plantDraft(tokenHash, deleting(VENEER));
    spendTheUsageBucket();
    const countReader = theDesignCountReader();
    const storeAsked = vi.spyOn(prices.stores.priceBook, "publish");
    const before = await whatIsStored();

    const answer = await publish();

    expect(answer.status).toBe(429);
    expect(await jsonOf(answer)).toEqual(RATE_LIMITED);
    expect(logged.accountLines()).toEqual([USAGE_BUCKET_LIMITED_LINE]);
    expect(countReader).not.toHaveBeenCalled();
    expect(storeAsked).not.toHaveBeenCalled();
    expect(await whatIsStored()).toEqual(before);
  });

  it("is charged once and published while the bucket has room", async () => {
    await plantDraft(tokenHash, deleting(VENEER));
    limiterLedger.counted.length = 0;

    const answer = await publish();

    expect(answer.status).toBe(200);
    expect(usageChargesMade()).toBe(1);
  });

  it("is 503 with nothing counted and nothing written when the usage bucket cannot count: it fails closed", async () => {
    await plantDraft(tokenHash, deleting(VENEER));
    limiterLedger.unavailable.add(USAGE_BUCKET.name);
    const countReader = theDesignCountReader();
    const storeAsked = vi.spyOn(prices.stores.priceBook, "publish");
    const before = await whatIsStored();

    const answer = await publish();

    expect(answer.status).toBe(503);
    expect(await jsonOf(answer)).toEqual(UNAVAILABLE);
    expect(logged.accountLines()).toEqual([USAGE_BUCKET_UNAVAILABLE_LINE]);
    expect(countReader).not.toHaveBeenCalled();
    expect(storeAsked).not.toHaveBeenCalled();
    expect(await whatIsStored()).toEqual(before);
  });
});

describe("a publish that runs no count of saved designs", () => {
  it("is not charged when the draft deletes nothing, and says what is wrong with it, spent bucket or not", async () => {
    spendTheUsageBucket();
    limiterLedger.counted.length = 0;

    const answer = await publish();

    expect(answer.status).toBe(409);
    expect(limiterLedger.counted).toEqual([]);
  });

  it("is not charged when the draft changes a price and deletes nothing", async () => {
    expect(
      (
        await changeDraft({
          cookie,
          json: {
            expectedDraftRevision: await currentDraftRevision(),
            change: { address: { kind: "provisional" }, value: false },
          },
        })
      ).status,
    ).toBe(200);
    spendTheUsageBucket();
    limiterLedger.counted.length = 0;

    const answer = await publish();

    expect(answer.status).toBe(200);
    expect(limiterLedger.counted).toEqual([]);
  });
});

describe("the publish page", () => {
  it("counts the draft's deletions without charging the usage bucket: a render spends nothing", async () => {
    await plantDraft(tokenHash, deleting(VENEER));
    spendTheUsageBucket();
    limiterLedger.counted.length = 0;

    const page = await readPublishPage();

    expect(page.kind).toBe("ready");
    expect(limiterLedger.counted).toEqual([]);
  });
});
