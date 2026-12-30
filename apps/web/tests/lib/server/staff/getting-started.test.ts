import {
  CAPABILITIES,
  gettingStartedStepsOf,
} from "@lemnaria/configurator-domain";
import type { GettingStartedViewer } from "@lemnaria/configurator-domain";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  OrganizationId,
  OrganizationSettings,
  PresetStatus,
  StaffPreset,
  StaffPresetListing,
  StaffPresetStore,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readGettingStartedFacts } from "@/lib/server/staff/getting-started";

import {
  replaceSettingsRow,
  removeSettingsRow,
} from "../../../support/mail-ready-organizations";
import { probeSettingsStore } from "../../../support/organization-settings-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { staffPresetStoreOf } from "../../../support/staff-preset-store-registry";
import {
  countingDirectory,
  LEMNARIA,
} from "../organization/directory-for-tests";

/**
 * The server facts of the getting-started panel, over the persistence package's directory and settings fakes. The price
 * reader and the preset store are spies, so "nothing is read for a viewer who is not eligible" is a count; the price
 * reader's own reading is held in `publish-source-world.test.ts`. The preset store stands for `listLive` alone, so any
 * other call on it throws.
 */

const prices = vi.hoisted(() => ({
  readActivePriceSequence:
    vi.fn<(organization: OrganizationId) => Promise<number | undefined>>(),
}));
const presets = vi.hoisted(() => ({
  getStaffPresetStore:
    vi.fn<(organization: OrganizationId) => StaffPresetStore>(),
}));

vi.mock("@/price-dashboard/publish-source", () => prices);
vi.mock("@/lib/server/staff/staff-preset-store-instance", () => presets);

const listLive = vi.fn<() => Promise<StaffPresetListing>>();
/** `STAFF_PRESET_LIST_CEILING`: the most live presets the list answers. */
const LARGEST_LIBRARY = 250;

const CANONICAL_HOST = "workshop.example";
const ALIAS_HOST = "workshop-alias.example";

const WORKSHOP: FakeOrganization = {
  id: 7 as OrganizationId,
  slug: "workshop",
  kind: "manufacturer",
  displayName: "workshop",
  status: "active",
  isFallbackForUnmappedHosts: false,
};

/** As sign-up writes a settings row: its own address, and no deployment value. */
const PROVISIONED: OrganizationSettings = {
  locales: ["ro", "ru"],
  defaultLocale: "ru",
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

function presetsOf(statuses: readonly PresetStatus[]): StaffPresetListing {
  return {
    kind: "listed",
    presets: statuses.map(
      (status, index): StaffPreset => ({
        id: `preset-${String(index)}`,
        position: index + 1,
        status,
        shape: "linear",
        walls: { aMm: 3600 },
        heightMm: 2500,
        thumbnailType: "image/webp",
      }),
    ),
  };
}

function readAs(
  viewer: GettingStartedViewer,
  organization: OrganizationId = WORKSHOP.id,
) {
  return readGettingStartedFacts({ viewer, organization });
}

function useDirectory({ hasCanonicalHost = true } = {}) {
  const directory = new FakeOrganizationDirectory({
    organizations: [LEMNARIA, WORKSHOP],
    domains: [
      {
        host: CANONICAL_HOST,
        organizationId: WORKSHOP.id,
        isCanonical: hasCanonicalHost,
      },
      { host: ALIAS_HOST, organizationId: WORKSHOP.id },
    ],
  });
  useOrganizationDirectory(directory);
  return vi.spyOn(directory, "readHostDirectory");
}

beforeEach(() => {
  prices.readActivePriceSequence.mockReset().mockResolvedValue(1);
  listLive.mockReset().mockResolvedValue(presetsOf([]));
  presets.getStaffPresetStore
    .mockReset()
    .mockImplementation(() => staffPresetStoreOf({ listLive }));
  replaceSettingsRow(WORKSHOP.id, PROVISIONED);
  serveRequestsFrom(CANONICAL_HOST);
  useDirectory();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("an eligible viewer", () => {
  it("is handed the price version, the preset fact and the link in the organization's default language", async () => {
    expect(await readAs(ADMINISTRATOR)).toEqual({
      activePriceSequence: 1,
      hasPublishedPreset: false,
      shareLink: `https://${CANONICAL_HOST}/ru`,
    });
  });

  it("is handed the canonical host's link when the request names another host", async () => {
    serveRequestsFrom(ALIAS_HOST);

    const facts = await readAs(ADMINISTRATOR);

    expect(facts?.shareLink).toBe(`https://${CANONICAL_HOST}/ru`);
  });
});

describe("the preset fact", () => {
  async function isPresetStepOpen(): Promise<boolean> {
    const facts = await readAs(ADMINISTRATOR);
    return gettingStartedStepsOf({ facts, sentKitchenTotal: 1 }).includes(
      "preset",
    );
  }

  const hidden = (count: number): PresetStatus[] =>
    Array.from({ length: count }, () => "hidden");

  it.each([
    ["an empty library", [], true],
    ["a full library, all hidden", hidden(LARGEST_LIBRARY), true],
    ["one published preset", ["published"], false],
    [
      "one published preset last in a full library",
      [...hidden(LARGEST_LIBRARY - 1), "published"],
      false,
    ],
  ] as const)("for %s", async (_library, statuses, isOpen) => {
    listLive.mockResolvedValue(presetsOf(statuses));

    expect(await isPresetStepOpen()).toBe(isOpen);
  });

  it("opens the step exactly when no live preset is published", async () => {
    const libraries = fc.oneof(
      fc.array(fc.constantFrom<PresetStatus>("hidden"), {
        maxLength: LARGEST_LIBRARY,
        size: "max",
      }),
      fc.array(fc.constantFrom<PresetStatus>("published", "hidden"), {
        maxLength: LARGEST_LIBRARY,
        size: "max",
      }),
    );
    await fc.assert(
      fc.asyncProperty(libraries, async (statuses) => {
        listLive.mockResolvedValue(presetsOf(statuses));

        expect(await isPresetStepOpen()).toBe(!statuses.includes("published"));
      }),
    );
  });
});

describe("the organization the gate resolved", () => {
  it("is the one every store is asked for, whatever the request's host names", async () => {
    const directory = countingDirectory(
      new FakeOrganizationDirectory({
        organizations: [LEMNARIA, WORKSHOP],
        domains: [
          {
            host: CANONICAL_HOST,
            organizationId: WORKSHOP.id,
            isCanonical: true,
          },
          { host: ALIAS_HOST, organizationId: LEMNARIA.id },
        ],
      }),
    );
    useOrganizationDirectory(
      Object.assign(directory, {
        readHostDirectory: () =>
          new FakeOrganizationDirectory({
            organizations: [WORKSHOP],
            domains: [
              {
                host: CANONICAL_HOST,
                organizationId: WORKSHOP.id,
                isCanonical: true,
              },
            ],
          }).readHostDirectory(),
      }),
    );
    serveRequestsFrom(ALIAS_HOST);
    const settings = probeSettingsStore(WORKSHOP.id, () =>
      Promise.resolve(PROVISIONED),
    );

    const facts = await readAs(ADMINISTRATOR, WORKSHOP.id);

    expect(facts?.shareLink).toBe(`https://${CANONICAL_HOST}/ru`);
    expect(settings.reads()).toBeGreaterThan(0);
    expect(prices.readActivePriceSequence.mock.calls).toEqual([[WORKSHOP.id]]);
    expect(presets.getStaffPresetStore.mock.calls).toEqual([[WORKSHOP.id]]);
    expect(directory.askedHosts).toEqual([]);
  });
});

describe("a viewer who is not eligible by kind or capability", () => {
  const without = (missing: string) =>
    CAPABILITIES.filter((capability) => capability !== missing);

  it.each([
    ["the consumer organization's administrator", "consumer", CAPABILITIES],
    ["a manufacturer's operator", "manufacturer", ["design.read.any"]],
    ["no price.edit", "manufacturer", without("price.edit")],
    ["no preset.create", "manufacturer", without("preset.create")],
    ["no preset.manage", "manufacturer", without("preset.manage")],
  ] as const)("costs no read at all: %s", async (_who, kind, capabilities) => {
    const settings = probeSettingsStore(WORKSHOP.id, () =>
      Promise.resolve(PROVISIONED),
    );
    const directoryReads = useDirectory();

    expect(await readAs({ kind, capabilities })).toBeUndefined();
    expect(settings.reads()).toBe(0);
    expect(directoryReads).not.toHaveBeenCalled();
    expect(prices.readActivePriceSequence).not.toHaveBeenCalled();
    expect(presets.getStaffPresetStore).not.toHaveBeenCalled();
  });
});

describe("an organization that uses a deployment value", () => {
  it.each([
    "usesDeploymentNotificationAddress",
    "usesDeploymentShopPhone",
    "usesDeploymentOrigin",
  ] as const)(
    "has no price state, preset list or directory entry read: %s",
    async (flag) => {
      replaceSettingsRow(WORKSHOP.id, { ...PROVISIONED, [flag]: true });
      const directoryReads = useDirectory();

      expect(await readAs(ADMINISTRATOR)).toBeUndefined();
      expect(directoryReads).not.toHaveBeenCalled();
      expect(prices.readActivePriceSequence).not.toHaveBeenCalled();
      expect(presets.getStaffPresetStore).not.toHaveBeenCalled();
    },
  );
});

describe("a fact that cannot be read means no panel, and never a refusal", () => {
  it("is so for unreadable settings, with no price read", async () => {
    removeSettingsRow(WORKSHOP.id);

    expect(await readAs(ADMINISTRATOR)).toBeUndefined();
    expect(prices.readActivePriceSequence).not.toHaveBeenCalled();
  });

  it("is so for an unreadable price state", async () => {
    prices.readActivePriceSequence.mockResolvedValue(undefined);

    expect(await readAs(ADMINISTRATOR)).toBeUndefined();
  });

  it("is so for a price read that throws", async () => {
    prices.readActivePriceSequence.mockRejectedValue(new Error("defect"));

    expect(await readAs(ADMINISTRATOR)).toBeUndefined();
  });

  const UNANSWERABLE_PRESET_LISTS = [
    [
      "a preset list past its ceiling",
      () => listLive.mockResolvedValue({ kind: "too-many" }),
    ],
    [
      "a preset list that fails",
      () => listLive.mockRejectedValue(new Error("unavailable")),
    ],
    [
      "a preset store that cannot be made",
      () =>
        presets.getStaffPresetStore.mockImplementation(() => {
          throw new Error("no database");
        }),
    ],
  ] as const;

  it.each(UNANSWERABLE_PRESET_LISTS)(
    "is so for %s, logged by the event alone",
    async (_failure, arrange) => {
      vi.mocked(console.error).mockClear();
      arrange();

      expect(await readAs(ADMINISTRATOR)).toBeUndefined();
      expect(vi.mocked(console.error).mock.calls).toEqual([
        ["[getting-started]", { event: "facts-read-failed" }],
      ]);
    },
  );

  it("is so for an organization with no canonical host", async () => {
    useDirectory({ hasCanonicalHost: false });

    expect(await readAs(ADMINISTRATOR)).toBeUndefined();
  });
});

describe("the log of the facts read", () => {
  const THROWN_TEXT = "owner@workshop.example could not be read";

  function linesOfThePanel(): unknown[][] {
    return [console.error, console.warn]
      .flatMap((write) => vi.mocked(write).mock.calls)
      .filter(([label]) => label === "[getting-started]");
  }

  beforeEach(() => {
    vi.mocked(console.error).mockClear();
    vi.mocked(console.warn).mockClear();
  });

  it("is one line naming the event alone when a read throws", async () => {
    prices.readActivePriceSequence.mockRejectedValue(new Error(THROWN_TEXT));

    await readAs(ADMINISTRATOR);

    expect(linesOfThePanel()).toEqual([
      ["[getting-started]", { event: "facts-read-failed" }],
    ]);
  });

  it("is not written for a fact that is merely unreadable, or for a viewer who is not eligible", async () => {
    prices.readActivePriceSequence.mockResolvedValue(undefined);
    await readAs(ADMINISTRATOR);
    removeSettingsRow(WORKSHOP.id);
    await readAs(ADMINISTRATOR);
    await readAs({ kind: "consumer", capabilities: [] });

    expect(linesOfThePanel()).toEqual([]);
  });

  it("cannot refuse the page when the write itself throws", async () => {
    prices.readActivePriceSequence.mockRejectedValue(new Error(THROWN_TEXT));
    vi.mocked(console.error).mockImplementation(() => {
      throw new Error("the transport is down");
    });

    await expect(readAs(ADMINISTRATOR)).resolves.toBeUndefined();
  });
});
