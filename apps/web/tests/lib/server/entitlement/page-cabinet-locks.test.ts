import { KITCHEN_L_DESIGN, cabinetTierOf } from "@lemnaria/configurator-domain";
import type { CabinetTiering } from "@lemnaria/configurator-domain";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cabinetTieringOf } from "@/lib/server/entitlement/cabinet-tiering";
import { cabinetLocksOf } from "@/lib/server/entitlement/page-cabinet-locks";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";

import {
  currentAccountWorld,
  freshAccountWorld,
} from "../../../support/account-world";
import {
  FIGURE_VARIABLE,
  NOON_UTC_MS,
  signedInClient,
  signedInStaff,
  signedInUnconfirmedClient,
  startConsumerMintWorld,
  type ConsumerMintWorld,
} from "../../../support/consumer-mint-world";
import { PREMIUM_TYPE_ID } from "../../../support/premium-candidates";
import { readSource } from "../server-source-support";
import { CONSUMER } from "../organization/directory-for-tests";

/**
 * Which cabinet types a page's visitor may not add (M21 W5, S4), decided from the session cookie alone. The tiering is
 * handed in, so a test makes a type premium without touching the live tier map: `wall-lift`, and then
 * `tall-fridge-housing` to show nothing here belongs to the first.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);

const asked = vi.hoisted(() => ({ passStore: 0, allowanceStore: 0 }));

vi.mock("@/lib/server/entitlement/premium-pass-store-instance", async () => {
  const world = await import("../../../support/request-world");
  return {
    getPremiumPassStore: (
      organization: Parameters<typeof world.premiumPassStoreOf>[0],
    ) => {
      asked.passStore += 1;
      return world.premiumPassStoreOf(organization);
    },
  };
});

vi.mock("@/lib/server/entitlement/daily-allowance-store-instance", async () => {
  const world = await import("../../../support/request-world");
  return {
    getDailyAllowanceStore: (
      organization: Parameters<typeof world.dailyAllowanceStoreOf>[0],
    ) => {
      asked.allowanceStore += 1;
      return world.dailyAllowanceStoreOf(organization);
    },
  };
});

const SESSION_READ = "sessions.findLive";
const ONE_MS = 1;
const OTHER_PREMIUM_TYPE_ID = "tall-fridge-housing";

function tieringWithPremium(...premiumTypes: string[]): CabinetTiering {
  const real = cabinetTieringOf(KITCHEN_L_DESIGN);
  return {
    catalog: real.catalog,
    tierOf: (buildId) =>
      premiumTypes.includes(buildId) ? "premium" : cabinetTierOf(buildId),
  };
}

function cookiesOf(...pairs: (string | undefined)[]) {
  const cookie = pairs.filter((pair) => pair !== undefined).join("; ");
  return new NextRequest("https://consumer.example/ro/d/x", {
    headers: cookie === "" ? {} : { cookie },
  }).cookies;
}

function sessionReads(): number {
  return currentAccountWorld().calls.filter((call) => call === SESSION_READ)
    .length;
}

async function locksFor(
  tiering: CabinetTiering,
  ...cookies: (string | undefined)[]
) {
  return cabinetLocksOf({
    organization: await resolveRequestOrganization(),
    readCookies: () => {
      cookieReads += 1;
      return Promise.resolve(cookiesOf(...cookies));
    },
    nowMs: NOON_UTC_MS,
    tiering,
  });
}

let world: ConsumerMintWorld;
let cookieReads: number;

beforeEach(() => {
  cookieReads = 0;
  asked.passStore = 0;
  asked.allowanceStore = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("a manufacturer organization", () => {
  it("locks nothing and reads no session, no pass and no allowance, even for a signed-in cookie", async () => {
    freshAccountWorld();
    const client = await signedInClient();
    const readsBefore = sessionReads();

    const locks = await locksFor(
      tieringWithPremium(PREMIUM_TYPE_ID),
      client.cookie,
    );

    expect(locks).toEqual([]);
    expect(sessionReads() - readsBefore).toBe(0);
    expect(cookieReads).toBe(0);
    expect(asked).toEqual({ passStore: 0, allowanceStore: 0 });
  });
});

describe("an organization whose kind this code does not know", () => {
  it("refuses to answer, never reading it as either kind", async () => {
    freshAccountWorld();
    const known = await resolveRequestOrganization();

    await expect(
      cabinetLocksOf({
        organization: { ...known, kind: "mystery" as never },
        readCookies: () => Promise.resolve(cookiesOf()),
        nowMs: NOON_UTC_MS,
        tiering: tieringWithPremium(PREMIUM_TYPE_ID),
      }),
    ).rejects.toThrow(/mystery/);
  });
});

describe("a consumer organization", () => {
  beforeEach(() => {
    world = startConsumerMintWorld();
  });

  it("locks nothing while no type is premium, and reads no session and no pass (launch day)", async () => {
    const client = await signedInClient();
    const readsBefore = sessionReads();

    const locks = await locksFor(
      cabinetTieringOf(KITCHEN_L_DESIGN),
      client.cookie,
    );

    expect(locks).toEqual([]);
    expect(sessionReads() - readsBefore).toBe(0);
    expect(cookieReads).toBe(0);
    expect(asked).toEqual({ passStore: 0, allowanceStore: 0 });
  });

  it.each([PREMIUM_TYPE_ID, OTHER_PREMIUM_TYPE_ID])(
    "locks the premium type %s for a visitor with no session, and asks for no pass",
    async (premiumType) => {
      const locks = await locksFor(tieringWithPremium(premiumType));

      expect(locks).toEqual([premiumType]);
      expect(asked.passStore).toBe(0);
    },
  );

  it("locks a premium type for a signed-in client who holds no pass, after asking for it once", async () => {
    const client = await signedInClient();

    const locks = await locksFor(
      tieringWithPremium(PREMIUM_TYPE_ID),
      client.cookie,
    );

    expect(locks).toEqual([PREMIUM_TYPE_ID]);
    expect(asked.passStore).toBe(1);
  });

  it("unlocks every premium type for a client whose pass has not ended", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );

    const locks = await locksFor(
      tieringWithPremium(PREMIUM_TYPE_ID, OTHER_PREMIUM_TYPE_ID),
      client.cookie,
    );

    expect(locks).toEqual([]);
  });

  it("locks every premium type, and only those, once the pass ends at this very millisecond", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS),
    );

    const locks = await locksFor(
      tieringWithPremium(PREMIUM_TYPE_ID, OTHER_PREMIUM_TYPE_ID),
      client.cookie,
    );

    expect([...locks].sort()).toEqual(
      [OTHER_PREMIUM_TYPE_ID, PREMIUM_TYPE_ID].sort(),
    );
  });

  it("locks premium for an unconfirmed account that holds a pass, which may not edit a design", async () => {
    const unconfirmed = await signedInUnconfirmedClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      unconfirmed.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );

    const locks = await locksFor(
      tieringWithPremium(PREMIUM_TYPE_ID),
      unconfirmed.cookie,
    );

    expect(locks).toEqual([PREMIUM_TYPE_ID]);
    expect(asked.passStore).toBe(0);
  });

  it.each(["operator", "administrator"] as const)(
    "locks premium for a signed-in %s, who edits no design as a client does",
    async (role) => {
      const staff = await signedInStaff(role);
      world.premiumPassTables.plant(
        CONSUMER.id,
        staff.account.id,
        new Date(NOON_UTC_MS + ONE_MS),
      );

      const locks = await locksFor(
        tieringWithPremium(PREMIUM_TYPE_ID),
        staff.cookie,
      );

      expect(locks).toEqual([PREMIUM_TYPE_ID]);
      expect(asked.passStore).toBe(0);
    },
  );

  it("takes the account from the session cookie alone, whatever else the request carries", async () => {
    const passHolder = await signedInClient("holder@example.test");
    world.premiumPassTables.plant(
      CONSUMER.id,
      passHolder.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );

    const locks = await locksFor(
      tieringWithPremium(PREMIUM_TYPE_ID),
      `accountId=${passHolder.account.id}`,
      "premiumPassExpiresAt=9999999999999",
      "unlockedTiers=premium",
      "organizationKind=manufacturer",
    );

    expect(locks).toEqual([PREMIUM_TYPE_ID]);
  });

  it("opens the page with every premium type locked when the session store fails", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    currentAccountWorld().failOn(SESSION_READ);

    const locks = await locksFor(
      tieringWithPremium(PREMIUM_TYPE_ID),
      client.cookie,
    );

    expect(locks).toEqual([PREMIUM_TYPE_ID]);
  });

  it("opens the page with every premium type locked when the pass store fails", async () => {
    const client = await signedInClient();
    vi.spyOn(world.premiumPassStore, "expiryOf").mockRejectedValue(
      new Error("pass store down"),
    );

    const locks = await locksFor(
      tieringWithPremium(PREMIUM_TYPE_ID),
      client.cookie,
    );

    expect(locks).toEqual([PREMIUM_TYPE_ID]);
  });

  it("reads a pass end it cannot use as no pass, and still opens", async () => {
    const client = await signedInClient();
    vi.spyOn(world.premiumPassStore, "expiryOf").mockResolvedValue({
      kind: "expires",
      expiresAt: new Date(Number.NaN),
    });

    const locks = await locksFor(
      tieringWithPremium(PREMIUM_TYPE_ID),
      client.cookie,
    );

    expect(locks).toEqual([PREMIUM_TYPE_ID]);
  });

  it.each(["not-a-number", "", "-1", "1e3"])(
    "never reads the daily figure: %j in its variable changes neither the unlock nor the lock",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, figure);
      const client = await signedInClient();
      world.premiumPassTables.plant(
        CONSUMER.id,
        client.account.id,
        new Date(NOON_UTC_MS + ONE_MS),
      );

      const unlocked = await locksFor(
        tieringWithPremium(PREMIUM_TYPE_ID),
        client.cookie,
      );
      const locked = await locksFor(tieringWithPremium(PREMIUM_TYPE_ID));

      expect(unlocked).toEqual([]);
      expect(locked).toEqual([PREMIUM_TYPE_ID]);
      expect(asked.allowanceStore).toBe(0);
    },
  );
});

describe("the lock list's source", () => {
  it("imports neither the daily figure nor the allowance store", () => {
    const source = readSource("lib/server/entitlement/page-cabinet-locks.ts");

    expect(source).not.toMatch(/free-allowance-figure/);
    expect(source).not.toMatch(/daily-allowance-store-instance/);
    expect(source).not.toMatch(/consumerEntitlementsOf/);
  });
});
