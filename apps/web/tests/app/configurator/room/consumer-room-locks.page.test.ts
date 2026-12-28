import { isValidElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RoomScreen } from "@/room/room-screen";

import {
  NOON_UTC_MS,
  signedInClient,
  startConsumerMintWorld,
  type ConsumerMintWorld,
} from "../../../support/consumer-mint-world";
import { PREMIUM_TYPE_ID } from "../../../support/premium-candidates";
import { asRequest } from "../../../support/request-cookies";
import { serveRequestsFrom } from "../../../support/request-world";
import { CONSUMER } from "../../../lib/server/organization/directory-for-tests";

/**
 * The room page tells its screen which cabinet types the visitor may not add (M21 W5, S4): judged on the seeded kitchen,
 * the one a kitchen made here starts as, since no design exists yet. The screen takes the list as a prop and nothing more.
 */
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("next/headers", () =>
  import("../../../support/request-cookies").then((world) =>
    world.requestCookiesModule(),
  ),
);
vi.mock("@/lib/server/entitlement/cabinet-tiering", async (importOriginal) =>
  (
    await import("../../../support/consumer-save-world")
  ).premiumWallLiftTieringModule(importOriginal),
);
vi.mock("@/lib/server/price-dashboard/new-kitchen-defaults", () => ({
  readNewKitchenDefaults: () => Promise.resolve(undefined),
}));

const asked = vi.hoisted(() => ({ passStore: 0 }));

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

const { default: RoomPage } = await import(
  "@/app/[locale]/configurator/room/page"
);

const UNMAPPED_HOST = "unmapped.example";
const ONE_MS = 1;

let world: ConsumerMintWorld;

beforeEach(() => {
  world = startConsumerMintWorld();
  asked.passStore = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

async function roomPropsFor(
  session?: string,
): Promise<Record<string, unknown>> {
  const page = await asRequest({ session }, () =>
    RoomPage({ params: Promise.resolve({ locale: "ro" }) }),
  );
  if (
    !isValidElement<Record<string, unknown>>(page) ||
    page.type !== RoomScreen
  ) {
    throw new Error("The room page returned no room screen");
  }
  return JSON.parse(JSON.stringify(page.props)) as Record<string, unknown>;
}

describe("the room page of a consumer organization", () => {
  it("hands a visitor with no session the premium type as locked", async () => {
    expect((await roomPropsFor()).cabinetLocks).toEqual([PREMIUM_TYPE_ID]);
  });

  it("hands a client whose pass has not ended no lock at all, and no prop", async () => {
    const client = await signedInClient();
    world.premiumPassTables.plant(
      CONSUMER.id,
      client.account.id,
      new Date(NOON_UTC_MS + ONE_MS),
    );

    const props = await roomPropsFor(
      client.cookie.slice(client.cookie.indexOf("=") + 1),
    );

    expect(props).not.toHaveProperty("cabinetLocks");
  });
});

describe("the room page of a manufacturer organization", () => {
  it("hands no lock and asks for no pass, though wall-lift is premium", async () => {
    serveRequestsFrom(UNMAPPED_HOST);

    const props = await roomPropsFor();

    expect(props).not.toHaveProperty("cabinetLocks");
    expect(asked.passStore).toBe(0);
  });
});
