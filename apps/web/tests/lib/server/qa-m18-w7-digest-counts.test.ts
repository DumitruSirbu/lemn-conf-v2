import type { KitchenChangeStore, OrganizationId } from "@lemnaria/persistence";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as staffChangeDigest } from "../../../src/app/api/cron/staff-change-digest/route";
import {
  createFakeMailSender,
  type FakeMailSender,
} from "../../../src/lib/server/mail/fake-mail-sender";
import { PUBLIC_ORIGIN_VARIABLE } from "../../../src/lib/server/public-origin-variable";
import {
  LEMNARIA_SETTINGS,
  seedSettings,
  settingsStoreOfTest,
} from "../../support/organization-settings-world";
import { aDesignId, freshAccountWorld } from "../../support/account-world";
import { useOrganizationDirectory } from "../../support/request-world";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenWorldOf,
} from "../../support/staff-seen-world";
import { ACME, BETA } from "./organization/directory-for-tests";

/**
 * M18 W7 C1.4 for the staff-change digest, on fakes (slice B1). The digest's per-organization count is its answer's
 * `kitchenCount`, and the oracle is the kitchens this file planted in each organization's own fake world, asserted
 * greater than 0 before any comparison (a store that listed nothing would equal an unplanted organization). The route is
 * the real one over `openJobScopedExecutor`, with the executor and the store replaced by the world's fakes: the
 * statements are covered at the wire in `qa-m18-w7-digest-job-wire.test.ts`. A store that drops one kitchen, or is wired
 * to the other organization, turns the comparison red; moving one planted kitchen from the first organization to the
 * second changes both counts and stays green.
 *
 * The two-test-manufacturer arm on Neon is `qa-m18-w8a-digest-job-counts.live.test.ts` in the persistence package: a
 * round is keyed by `(organization_id, day_key)`, so two organizations can both claim one `day_key` on one database.
 */
const controls = vi.hoisted(() => ({
  mail: { sender: undefined as unknown },
  /** What each organization's store is made into before the job uses it; the honest one is the identity. */
  shape: (_organization: number, store: unknown): unknown => store,
}));

vi.mock("@lemnaria/persistence", async (importOriginal) =>
  (
    await import("../../support/fake-job-kitchen-change-stores")
  ).withFakeJobKitchenChangeStores(
    await importOriginal<typeof import("@lemnaria/persistence")>(),
    (organization: OrganizationId): KitchenChangeStore =>
      controls.shape(
        organization,
        seenWorldOf(organization).port,
      ) as KitchenChangeStore,
    (organization: OrganizationId) => settingsStoreOfTest(organization),
  ),
);
vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => ({ kind: "sender", sender: controls.mail.sender }),
}));
vi.mock("@/lib/server/translations/effective-messages", async () => {
  const messages = (await import("@/messages/ro.json")).default;
  return {
    loadEffectiveMessages: () => Promise.resolve(messages),
    loadJobMailMessages: () => Promise.resolve(messages),
  };
});

const CRON_SECRET = "cron-secret-for-the-digest-counts-2290";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const [FIRST, SECOND] = [ACME.id, BETA.id];
const CHANGED_REVISION = "6";
const KITCHENS_OF_FIRST = 3;
const KITCHENS_OF_SECOND = 2;

/** The design ids planted in each organization: the oracle every count is compared with. */
type Planted = Record<number, string[]>;

let sender: FakeMailSender;

beforeEach(() => {
  freshAccountWorld();
  freshSeenWorld();
  for (const organization of [FIRST, SECOND]) {
    freshSeenWorldOfOrganization(organization);
    // The count is the subject, not the address: each organization uses the deployment's values as Lemnaria does.
    seedSettings(organization, LEMNARIA_SETTINGS);
  }
  useOrganizationDirectory(
    new FakeOrganizationDirectory({ organizations: [ACME, BETA], domains: [] }),
  );
  sender = createFakeMailSender();
  controls.mail.sender = sender;
  controls.shape = (_organization, store) => store;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "https://lemnaria.example");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(RUN_INSTANT);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function designIds(count: number): string[] {
  return Array.from({ length: count }, () => aDesignId());
}

function plant(planted: Planted): void {
  for (const organization of [FIRST, SECOND]) {
    for (const designId of planted[organization] ?? []) {
      plantSeenKitchenIn(seenWorldOf(organization), {
        designId,
        revision: CHANGED_REVISION,
        customerName: `Customer of ${designId}`,
      });
    }
  }
}

interface DigestRun {
  readonly kitchenCounts: Record<number, number | undefined>;
  readonly recorded: Record<number, string[]>;
}

async function runTheDigest(): Promise<DigestRun> {
  const response = await staffChangeDigest(
    new NextRequest("https://deployment.example/api/cron/staff-change-digest", {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    }),
  );
  const body = (await response.json()) as {
    organizations: { organizationId: number; kitchenCount?: number }[];
  };
  return {
    kitchenCounts: Object.fromEntries(
      body.organizations.map(({ organizationId, kitchenCount }) => [
        organizationId,
        kitchenCount,
      ]),
    ),
    recorded: Object.fromEntries(
      [FIRST, SECOND].map((organization) => [
        organization,
        seenWorldOf(organization)
          .store.heldDigestEntries()
          .map(({ designId }) => designId)
          .sort(),
      ]),
    ),
  };
}

/**
 * The comparison of C1.4: the oracle is non-zero for each organization, and the digest's count and the kitchens it
 * recorded for the organization are exactly the planted ones. Whether the run matched, so a wrong store can be shown red.
 */
function matchesPlanted(run: DigestRun, planted: Planted): boolean {
  for (const organization of [FIRST, SECOND]) {
    expect(planted[organization]?.length ?? 0).toBeGreaterThan(0);
  }
  return [FIRST, SECOND].every(
    (organization) =>
      run.kitchenCounts[organization] === planted[organization]?.length &&
      JSON.stringify(run.recorded[organization]) ===
        JSON.stringify([...(planted[organization] ?? [])].sort()),
  );
}

describe("the digest's count of each organization's kitchens (C1.4, on fakes)", () => {
  let planted: Planted;

  beforeEach(() => {
    planted = {
      [FIRST]: designIds(KITCHENS_OF_FIRST),
      [SECOND]: designIds(KITCHENS_OF_SECOND),
    };
  });

  it("plants a different, non-zero number of kitchens for each organization", () => {
    expect(planted[FIRST]).toHaveLength(KITCHENS_OF_FIRST);
    expect(planted[SECOND]).toHaveLength(KITCHENS_OF_SECOND);
    expect(KITCHENS_OF_FIRST).not.toBe(KITCHENS_OF_SECOND);
  });

  it("counts, and records, exactly each organization's own planted kitchens", async () => {
    plant(planted);

    const run = await runTheDigest();

    expect(matchesPlanted(run, planted)).toBe(true);
    expect(run.kitchenCounts).toEqual({
      [FIRST]: KITCHENS_OF_FIRST,
      [SECOND]: KITCHENS_OF_SECOND,
    });
    expect(sender.sent).toHaveLength(2);
  });

  describe("turns red for a store that is wrong", () => {
    it("drops one kitchen of the first organization's listing", async () => {
      plant(planted);
      controls.shape = (organization, store) =>
        organization === FIRST
          ? {
              ...(store as KitchenChangeStore),
              listDigestEligible: async (now: Date) =>
                (
                  await (store as KitchenChangeStore).listDigestEligible(now)
                ).slice(1),
            }
          : store;

      const run = await runTheDigest();

      expect(matchesPlanted(run, planted)).toBe(false);
    });

    it("is wired to the other organization's store", async () => {
      plant(planted);
      controls.shape = (organization) =>
        seenWorldOf(organization === FIRST ? SECOND : FIRST).port;

      const run = await runTheDigest();

      expect(matchesPlanted(run, planted)).toBe(false);
    });
  });

  it("changes both counts, and still equals each planted count, when one kitchen moves from the first organization to the second", async () => {
    const [moved = "", ...rest] = planted[FIRST] ?? [];
    const before = { ...planted };
    expect(moved).not.toBe("");
    const after: Planted = {
      [FIRST]: rest,
      [SECOND]: [...(planted[SECOND] ?? []), moved],
    };
    plant(after);

    const run = await runTheDigest();

    expect(matchesPlanted(run, after)).toBe(true);
    expect(run.kitchenCounts).toEqual({
      [FIRST]: (before[FIRST]?.length ?? 0) - 1,
      [SECOND]: (before[SECOND]?.length ?? 0) + 1,
    });
    expect(run.recorded[SECOND]).toContain(moved);
    expect(run.recorded[FIRST]).not.toContain(moved);
  });
});
