// Adversarial QA of M20 W3 S2: "drawn if and only if eligible, every fact read, a link made and a step open", swept
// through the server read and the domain rule together, with the reads each outcome costs counted.
import {
  CAPABILITIES,
  gettingStartedStepsOf,
  type Capability,
  type GettingStartedViewer,
} from "@lemnaria/configurator-domain";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  OrganizationId,
  OrganizationSettings,
  StaffPresetListing,
  StaffPresetStore,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readGettingStartedFacts } from "@/lib/server/staff/getting-started";

import {
  probeSettingsStore,
  resetSettingsWorld,
} from "../../../support/organization-settings-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { staffPresetStoreOf } from "../../../support/staff-preset-store-registry";
import {
  countingDirectory,
  LEMNARIA,
} from "../organization/directory-for-tests";

const prices = vi.hoisted(() => ({
  readActivePriceSequence: vi.fn<() => Promise<number | undefined>>(),
}));
const presets = vi.hoisted(() => ({
  getStaffPresetStore: vi.fn<() => StaffPresetStore>(),
}));

vi.mock("@/price-dashboard/publish-source", () => prices);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () => presets);

const listLive = vi.fn<() => Promise<StaffPresetListing>>();

const HOST = "workshop.example";

const WORKSHOP: FakeOrganization = {
  id: 7 as OrganizationId,
  slug: "workshop",
  kind: "manufacturer",
  displayName: "workshop",
  status: "active",
  isFallbackForUnmappedHosts: false,
};

const PROVISIONED: OrganizationSettings = {
  locales: ["ro", "ru"],
  defaultLocale: "ro",
  displayName: "Workshop",
  notificationAddress: "owner@workshop.example",
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};

const ADMINISTRATOR: GettingStartedViewer = {
  kind: "manufacturer",
  capabilities: CAPABILITIES,
};

const NO_FLAG = {
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};

interface World {
  readonly settings: OrganizationSettings | undefined;
  readonly canonicalHost: string;
  readonly isCanonical: boolean;
  readonly sequence: number | undefined;
  readonly hasPublishedPreset: boolean;
}

interface Reads {
  settings: () => number;
  hostAsks: () => number;
  entryReads: () => number;
  priceReads: () => number;
  presetReads: () => number;
}

/** A process that has read nothing: the settings slot is emptied, so no run sees another's row. */
function install({
  settings,
  canonicalHost,
  isCanonical,
  sequence,
  hasPublishedPreset,
}: World): Reads {
  resetSettingsWorld();
  prices.readActivePriceSequence.mockReset().mockResolvedValue(sequence);
  listLive.mockReset().mockResolvedValue({
    kind: "listed",
    presets: [
      {
        id: "preset-1",
        position: 1,
        status: hasPublishedPreset ? "published" : "hidden",
        shape: "linear",
        walls: { aMm: 3600 },
        heightMm: 2500,
        thumbnailType: "image/webp",
      },
    ],
  });
  presets.getStaffPresetStore
    .mockReset()
    .mockImplementation(() => staffPresetStoreOf({ listLive }));
  const store = probeSettingsStore(WORKSHOP.id, () =>
    settings === undefined
      ? Promise.reject(new Error("no row"))
      : Promise.resolve(settings),
  );
  const directory = new FakeOrganizationDirectory({
    organizations: [LEMNARIA, WORKSHOP],
    domains: [
      { host: canonicalHost, organizationId: WORKSHOP.id, isCanonical },
      { host: "alias.example", organizationId: WORKSHOP.id },
    ],
  });
  const entries = vi.spyOn(directory, "readHostDirectory");
  const counted = countingDirectory(directory);
  useOrganizationDirectory(
    Object.assign(counted, {
      readHostDirectory: () => directory.readHostDirectory(),
    }),
  );
  serveRequestsFrom("alias.example");
  return {
    settings: store.reads,
    hostAsks: () => counted.askedHosts.length,
    entryReads: () => entries.mock.calls.length,
    priceReads: () => prices.readActivePriceSequence.mock.calls.length,
    presetReads: () => listLive.mock.calls.length,
  };
}

const READABLE_WORLD: World = {
  settings: PROVISIONED,
  canonicalHost: HOST,
  isCanonical: true,
  sequence: 1,
  hasPublishedPreset: false,
};

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

/** Weighted towards the eligible side, so both outcomes are common. */
const viewers = fc.record({
  kind: fc.oneof(
    { weight: 4, arbitrary: fc.constant("manufacturer" as const) },
    { weight: 1, arbitrary: fc.constant("consumer" as const) },
  ),
  capabilities: fc.oneof(
    { weight: 3, arbitrary: fc.constant<readonly Capability[]>(CAPABILITIES) },
    { weight: 1, arbitrary: fc.subarray([...CAPABILITIES]) },
  ),
});

const flags = fc.oneof(
  { weight: 3, arbitrary: fc.constant(NO_FLAG) },
  {
    weight: 1,
    arbitrary: fc.record({
      usesDeploymentNotificationAddress: fc.boolean(),
      usesDeploymentShopPhone: fc.boolean(),
      usesDeploymentOrigin: fc.boolean(),
    }),
  },
);

const settingsRows = fc.option(
  fc
    .record({
      flags,
      defaultLocale: fc.constantFrom("ro", "ru"),
    })
    .map(({ flags: held, defaultLocale }) => ({
      ...PROVISIONED,
      ...held,
      defaultLocale,
    })),
  { nil: undefined, freq: 8 },
);

const worlds = fc.record({
  settings: settingsRows,
  canonicalHost: fc.constantFrom(HOST, "atelier-nord.example.md"),
  isCanonical: fc.oneof(
    { weight: 5, arbitrary: fc.constant(true) },
    { weight: 1, arbitrary: fc.constant(false) },
  ),
  sequence: fc.option(
    fc.oneof(fc.constantFrom(1, 2), fc.integer({ min: 1, max: 1_000_000 })),
    { nil: undefined, freq: 8 },
  ),
  hasPublishedPreset: fc.boolean(),
});

const totals = fc.option(
  fc.oneof(fc.constantFrom(0, 1), fc.integer({ min: 0, max: 1_000_000 })),
  { nil: undefined, freq: 8 },
);

function holdsEveryRequired(capabilities: readonly Capability[]): boolean {
  return (["price.edit", "preset.create", "preset.manage"] as const).every(
    (required) => capabilities.includes(required),
  );
}

function read(viewer: GettingStartedViewer) {
  return readGettingStartedFacts({ viewer, organization: WORKSHOP.id });
}

function isEligible(viewer: GettingStartedViewer, world: World): boolean {
  const { settings } = world;
  return (
    viewer.kind === "manufacturer" &&
    holdsEveryRequired(viewer.capabilities) &&
    settings !== undefined &&
    !settings.usesDeploymentNotificationAddress &&
    !settings.usesDeploymentShopPhone &&
    !settings.usesDeploymentOrigin
  );
}

describe("drawn exactly when eligible, every fact read, a link made and a step open", () => {
  it("holds over viewers, settings rows, canonical hosts, price sequences and sent totals", async () => {
    const seen = { drawn: 0, absent: 0, ineligible: 0 };
    await fc.assert(
      fc.asyncProperty(
        viewers,
        worlds,
        totals,
        async (viewer, world, sentKitchenTotal) => {
          const reads = install(world);

          const facts = await read(viewer);
          const steps = gettingStartedStepsOf({ facts, sentKitchenTotal });

          const eligible = isEligible(viewer, world);
          const hasFacts =
            eligible && world.sequence !== undefined && world.isCanonical;
          expect(facts).toEqual(
            hasFacts
              ? {
                  activePriceSequence: world.sequence,
                  hasPublishedPreset: world.hasPublishedPreset,
                  shareLink: `https://${world.canonicalHost}/${world.settings?.defaultLocale ?? ""}`,
                }
              : undefined,
          );
          const drawn =
            hasFacts &&
            sentKitchenTotal !== undefined &&
            ((world.sequence ?? 0) < 2 ||
              !world.hasPublishedPreset ||
              sentKitchenTotal === 0);
          expect(steps.length > 0).toBe(drawn);
          if (!eligible) {
            expect(reads.priceReads()).toBe(0);
            expect(reads.presetReads()).toBe(0);
            expect(reads.entryReads()).toBe(0);
          }
          seen[drawn ? "drawn" : "absent"] += 1;
          if (!eligible) seen.ineligible += 1;
        },
      ),
      { numRuns: 500 },
    );
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(30);
  });
});

describe("what a viewer costs", () => {
  it("is one or more of every read for an eligible viewer, so the zero counts below mean something", async () => {
    const reads = install(READABLE_WORLD);

    expect(await read(ADMINISTRATOR)).toBeDefined();

    expect(reads.settings()).toBeGreaterThan(0);
    // The organization is handed in, so the request's host is never asked.
    expect(reads.hostAsks()).toBe(0);
    expect(reads.entryReads()).toBeGreaterThan(0);
    expect(reads.priceReads()).toBe(1);
    expect(reads.presetReads()).toBe(1);
  });

  it("is nothing at all for any viewer who fails on kind or capability", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom("manufacturer" as const, "consumer" as const),
        fc.subarray([...CAPABILITIES]),
        async (kind, capabilities) => {
          fc.pre(kind === "consumer" || !holdsEveryRequired(capabilities));
          const reads = install(READABLE_WORLD);

          expect(await read({ kind, capabilities })).toBeUndefined();

          expect([
            reads.settings(),
            reads.hostAsks(),
            reads.entryReads(),
            reads.priceReads(),
            reads.presetReads(),
          ]).toEqual([0, 0, 0, 0, 0]);
        },
      ),
    );
  });
});

describe("a fact that cannot be had", () => {
  it.each([
    ["a bare label", "workshop", true],
    ["localhost", "localhost", true],
    ["a name under localhost", "workshop.localhost", true],
    ["a host with a port", "workshop.example:3000", true],
    ["a mapped host that is not canonical", HOST, false],
  ])(
    "draws nothing when the canonical host is %s",
    async (_name, canonicalHost, isCanonical) => {
      install({ ...READABLE_WORLD, canonicalHost, isCanonical });

      expect(await read(ADMINISTRATOR)).toBeUndefined();
    },
  );

  it.each([
    ["no language the platform serves", { locales: ["de"] }],
    ["a default the organization does not offer", { locales: ["ru"] }],
    ["a default the platform does not serve", { defaultLocale: "../evil" }],
  ])("draws nothing for a row with %s", async (_name, change) => {
    install({
      ...READABLE_WORLD,
      settings: { ...PROVISIONED, ...change },
    });

    expect(await read(ADMINISTRATOR)).toBeUndefined();
  });

  it("draws nothing, and does not hang, when the settings store never answers", async () => {
    vi.useFakeTimers();
    install(READABLE_WORLD);
    probeSettingsStore(WORKSHOP.id, () => new Promise(() => undefined));
    const reading = read(ADMINISTRATOR);

    await vi.advanceTimersByTimeAsync(10_000);

    expect(await reading).toBeUndefined();
    expect(prices.readActivePriceSequence).not.toHaveBeenCalled();
  });
});
