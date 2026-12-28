import { isValidElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { currentAccountWorld } from "../../support/account-world";
import {
  FIGURE_VARIABLE,
  NOON_UTC_MS,
  signedInClient,
  startConsumerMintWorld,
  type ConsumerMintWorld,
} from "../../support/consumer-mint-world";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";

import { freshDesignPageWorld } from "../../support/design-page-first-frame";
import { PREMIUM_TYPE_ID } from "../../support/premium-candidates";
import { asRequest } from "../../support/request-cookies";
import {
  serveRequestsFrom,
  setRequestHeaders,
} from "../../support/request-world";
import {
  CONSUMER,
  CONSUMER_HOST,
  LEMNARIA,
} from "../../lib/server/organization/directory-for-tests";

/**
 * The editor page tells the screen which cabinet types its visitor may not add (M21 W5, S4). `wall-lift` is made premium
 * by replacing the tiering seam; the page is served as a consumer organization over the persistence fakes.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../support/design-page-first-frame").then((world) =>
    world.loadOwnedRepositoryModule(),
  ),
);
vi.mock("next/headers", () =>
  import("../../support/request-cookies").then((world) =>
    world.requestCookiesModule(),
  ),
);
vi.mock("@/lib/server/entitlement/cabinet-tiering", async (importOriginal) =>
  (
    await import("../../support/consumer-save-world")
  ).premiumWallLiftTieringModule(importOriginal),
);

const asked = vi.hoisted(() => ({ passStore: 0, allowanceStore: 0 }));

vi.mock("@/lib/server/entitlement/premium-pass-store-instance", async () => {
  const world = await import("../../support/request-world");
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
  const world = await import("../../support/request-world");
  return {
    getDailyAllowanceStore: (
      organization: Parameters<typeof world.dailyAllowanceStoreOf>[0],
    ) => {
      asked.allowanceStore += 1;
      return world.dailyAllowanceStoreOf(organization);
    },
  };
});

const { default: DesignPage } = await import("@/app/[locale]/d/[id]/page");

const DESIGN_ID = "V1StGXR8Z5jdHi6BmyT_a";
const ONE_MS = 1;
const UNMAPPED_HOST = "unmapped.example";
const SESSION_READ = "sessions.findLive";

let world: ConsumerMintWorld;

beforeEach(() => {
  world = startConsumerMintWorld();
  freshDesignPageWorld();
  vi.setSystemTime(NOON_UTC_MS);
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

/** What the page hands `HydrateAndConfigure`, as the browser receives it: serialised, so only what can cross is read. */
async function cabinetLocksOfPage(session?: string): Promise<unknown> {
  const page = await asRequest({ session }, () =>
    DesignPage({ params: Promise.resolve({ locale: "ro", id: DESIGN_ID }) }),
  );
  if (!isValidElement<{ children: unknown }>(page)) {
    throw new Error("The design page returned no element");
  }
  const screen = page.props.children;
  if (!isValidElement<{ cabinetLocks?: unknown }>(screen)) {
    throw new Error("The price book wraps no screen");
  }
  return JSON.parse(JSON.stringify(screen.props.cabinetLocks ?? []));
}

describe("the editor page of a consumer organization", () => {
  it("hands a visitor with no session the premium type as locked", async () => {
    expect(await cabinetLocksOfPage()).toEqual([PREMIUM_TYPE_ID]);
  });

  it("hands a client with no pass the premium type as locked, and one whose pass has not ended an empty list", async () => {
    const client = await signedInClient();
    const session = sessionValueOf(client.cookie);
    expect(await cabinetLocksOfPage(session)).toEqual([PREMIUM_TYPE_ID]);

    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );

    expect(await cabinetLocksOfPage(session)).toEqual([]);
  });

  it("ignores every header and cookie a visitor sends to name another kind, tier, pass or account", async () => {
    const forged = {
      host: CONSUMER_HOST,
      "x-organization-kind": "manufacturer",
      "x-unlocked-tiers": "premium",
      "x-premium-pass-expires-at": String(NOON_UTC_MS + 86_400_000),
      "x-account-id": "someone-with-a-pass",
      cookie: "unlockedTiers=premium; accountId=someone-with-a-pass",
    };
    serveRequestsFrom(CONSUMER_HOST);
    setRequestHeaders(forged);

    expect(await cabinetLocksOfPage()).toEqual([PREMIUM_TYPE_ID]);
  });

  it("still opens, with the premium type locked, when the session store, the pass store and the daily figure all fail", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );
    vi.spyOn(world.premiumPassStore, "expiryOf").mockRejectedValue(
      new Error("pass store down"),
    );
    vi.stubEnv(FIGURE_VARIABLE, "not-a-number");

    expect(await cabinetLocksOfPage(sessionValueOf(client.cookie))).toEqual([
      PREMIUM_TYPE_ID,
    ]);

    currentAccountWorld().failOn(SESSION_READ);

    expect(await cabinetLocksOfPage(sessionValueOf(client.cookie))).toEqual([
      PREMIUM_TYPE_ID,
    ]);
    expect(asked.allowanceStore).toBe(0);
  });
});

describe("the editor page of a manufacturer organization", () => {
  it("hands an empty list with wall-lift premium, and asks for no pass and no allowance", async () => {
    serveRequestsFrom(UNMAPPED_HOST);
    expect((await resolveRequestOrganization()).id).toBe(LEMNARIA.id);

    expect(await cabinetLocksOfPage()).toEqual([]);
    expect(asked).toEqual({ passStore: 0, allowanceStore: 0 });
  });
});

function sessionValueOf(cookie: string): string {
  return cookie.slice(cookie.indexOf("=") + 1);
}
