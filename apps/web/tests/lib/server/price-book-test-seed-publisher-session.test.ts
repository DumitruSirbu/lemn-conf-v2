import type { LiveSessionLookup } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { seedFakePriceStores } from "@/lib/server/price-book-test-seed";

import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";

// The seed publisher's session is live for 24 hours after seeding and not after, in whichever organization asks.

const SEEDED_AT = new Date("2030-01-01T00:00:00.000Z");
const TWENTY_FOUR_HOURS_MS = 86_400_000;
const IDLE_LIFETIMES = { client: 30, operator: 20, administrator: 10 };

/** What the seed's ledger was handed: its sessions, and the hash the seed's own publish presented to them. */
const seeded = vi.hoisted(() => ({
  sessions: undefined as LiveSessionLookup | undefined,
  publisherTokenHash: undefined as string | undefined,
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const persistence =
    await importOriginal<typeof import("@lemnaria/persistence")>();
  class SessionCapturingLedger extends persistence.FakeDashboardAuditLedger {
    constructor(
      options: ConstructorParameters<
        typeof persistence.FakeDashboardAuditLedger
      >[0],
    ) {
      super(options);
      const { sessions } = options;
      const findLive = sessions.findLive.bind(sessions);
      sessions.findLive = (request) => {
        seeded.publisherTokenHash ??= request.tokenHash;
        return findLive(request);
      };
      seeded.sessions = sessions;
    }
  }
  return { ...persistence, FakeDashboardAuditLedger: SessionCapturingLedger };
});

vi.mock("@/lib/server/account/session-store-instance", () => ({
  getSessionStore: () => {
    throw new Error("the seed publisher's session is not the app's to answer");
  },
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(SEEDED_AT);
  seeded.sessions = undefined;
  seeded.publisherTokenHash = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

async function lookUpPublisherAfter(
  millisecondsSinceSeeding: number,
): Promise<string> {
  await seedFakePriceStores(LEMNARIA_ORGANIZATION_ID);
  const { sessions, publisherTokenHash } = seeded;
  if (sessions === undefined || publisherTokenHash === undefined) {
    throw new Error("the seed's publish never asked its sessions");
  }
  vi.setSystemTime(SEEDED_AT.getTime() + millisecondsSinceSeeding);
  const lookup = await sessions.findLive({
    tokenHash: publisherTokenHash,
    idleLifetimeSeconds: IDLE_LIFETIMES,
  });
  return lookup.kind;
}

describe("the seed publisher's session lifetime", () => {
  it("is live one millisecond before 24 hours after seeding", async () => {
    expect(await lookUpPublisherAfter(TWENTY_FOUR_HOURS_MS - 1)).toBe("live");
  });

  it("answers no session at 24 hours after seeding", async () => {
    expect(await lookUpPublisherAfter(TWENTY_FOUR_HOURS_MS)).toBe("none");
  });
});
