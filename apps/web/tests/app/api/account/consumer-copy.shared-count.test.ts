import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  currentAccountWorld,
  type SeededAccount,
} from "../../../support/account-world";
import {
  copyRequest,
  ownKitchen,
  paramsOf,
  startConsumerCopyWorld,
} from "../../../support/consumer-copy-world";
import {
  FIGURE_VARIABLE,
  consumerMintTrace,
  mintRequest,
  signedInClient,
  type ConsumerMintWorld,
} from "../../../support/consumer-mint-world";

/**
 * A copy and a mint are one count (M21 W4, S3; W4-3): both are a new kitchen, and both routes spend the same account's
 * unit of the same UTC day. Both routes are the real ones.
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
vi.mock("@/lib/server/price-dashboard/new-kitchen-defaults", () =>
  import("../../../support/consumer-mint-world").then((world) =>
    world.newKitchenDefaultsModule(),
  ),
);
vi.mock("@/lib/server/visitor", async (importOriginal) =>
  (await import("../../../support/consumer-mint-world")).visitorModule(
    importOriginal,
  ),
);
vi.mock("@/lib/server/write-token", async (importOriginal) =>
  (await import("../../../support/consumer-mint-world")).writeTokenModule(
    importOriginal,
  ),
);

const { POST: duplicateRoute } = await import(
  "@/app/api/account/kitchens/[id]/duplicate/route"
);
const { POST: mintRoute } = await import("@/app/api/designs/route");

let world: ConsumerMintWorld;
let client: SeededAccount;
let cookie: string;
let sourceId: string;

beforeEach(async () => {
  world = startConsumerCopyWorld();
  ({ account: client, cookie } = await signedInClient());
  sourceId = ownKitchen(client);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const mint = () => mintRoute(mintRequest(cookie));
const copy = () =>
  duplicateRoute(copyRequest(sourceId, cookie), paramsOf(sourceId));

async function codeOf(answer: Response): Promise<string | undefined> {
  return ((await answer.json()) as { code?: string }).code;
}

describe("a copy and a mint share the day's one count", () => {
  it("refuses the copy after a mint at figure 1, and copies nothing", async () => {
    const minted = await mint();
    const held = await currentAccountWorld().kitchens.countListed(client.id);

    const copied = await copy();

    expect(minted.status).toBe(201);
    expect(copied.status).toBe(429);
    expect(await copied.json()).toEqual({ status: "rate-limited" });
    expect(await currentAccountWorld().kitchens.countListed(client.id)).toBe(
      held,
    );
  });

  it("refuses the mint after a copy at figure 1, and mints nothing", async () => {
    const copied = await copy();
    const mintedBefore = consumerMintTrace.minted.length;

    const minted = await mint();

    expect(copied.status).toBe(201);
    expect(minted.status).toBe(429);
    expect(await codeOf(minted)).toBe("DAILY_ALLOWANCE_REACHED");
    expect(consumerMintTrace.minted).toHaveLength(mintedBefore);
  });

  it("counts both toward one figure of 2: a mint and a copy, then each is refused", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "2");

    const statuses = [
      (await mint()).status,
      (await copy()).status,
      (await mint()).status,
      (await copy()).status,
    ];

    expect(statuses).toEqual([201, 201, 429, 429]);
    expect(
      await world.dailyAllowanceStore.usedOn({
        accountId: client.id,
        day: "2026-12-26",
      }),
    ).toBe(2);
  });
});
