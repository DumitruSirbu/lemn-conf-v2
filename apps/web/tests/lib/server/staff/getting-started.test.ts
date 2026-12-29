import { CAPABILITIES } from "@lemnaria/configurator-domain";
import type { GettingStartedViewer } from "@lemnaria/configurator-domain";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";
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
import { LEMNARIA } from "../organization/directory-for-tests";

/**
 * The server facts of the getting-started panel, over the persistence package's directory and settings fakes. The price
 * reader is a spy, so "nothing is read for a viewer who is not eligible" is a count; its own reading is held in
 * `publish-source-world.test.ts`.
 */

const prices = vi.hoisted(() => ({
  readActivePriceSequence: vi.fn<() => Promise<number | undefined>>(),
}));

vi.mock("@/price-dashboard/publish-source", () => prices);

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
  replaceSettingsRow(WORKSHOP.id, PROVISIONED);
  serveRequestsFrom(CANONICAL_HOST);
  useDirectory();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("an eligible viewer", () => {
  it("is handed the active price version and the link in the organization's default language", async () => {
    expect(await readGettingStartedFacts(ADMINISTRATOR)).toEqual({
      activePriceSequence: 1,
      shareLink: `https://${CANONICAL_HOST}/ru`,
    });
  });

  it("is handed the canonical host's link when the request names another host", async () => {
    serveRequestsFrom(ALIAS_HOST);

    const facts = await readGettingStartedFacts(ADMINISTRATOR);

    expect(facts?.shareLink).toBe(`https://${CANONICAL_HOST}/ru`);
  });
});

describe("a viewer who is not eligible by kind or capability", () => {
  it.each([
    ["the consumer organization's administrator", "consumer", CAPABILITIES],
    ["a manufacturer's operator", "manufacturer", ["design.read.any"]],
  ] as const)("costs no read at all: %s", async (_who, kind, capabilities) => {
    const settings = probeSettingsStore(WORKSHOP.id, () =>
      Promise.resolve(PROVISIONED),
    );
    const directoryReads = useDirectory();

    expect(
      await readGettingStartedFacts({ kind, capabilities }),
    ).toBeUndefined();
    expect(settings.reads()).toBe(0);
    expect(directoryReads).not.toHaveBeenCalled();
    expect(prices.readActivePriceSequence).not.toHaveBeenCalled();
  });
});

describe("an organization that uses a deployment value", () => {
  it.each([
    "usesDeploymentNotificationAddress",
    "usesDeploymentShopPhone",
    "usesDeploymentOrigin",
  ] as const)(
    "has neither its price state nor its directory entry read: %s",
    async (flag) => {
      replaceSettingsRow(WORKSHOP.id, { ...PROVISIONED, [flag]: true });
      const directoryReads = useDirectory();

      expect(await readGettingStartedFacts(ADMINISTRATOR)).toBeUndefined();
      expect(directoryReads).not.toHaveBeenCalled();
      expect(prices.readActivePriceSequence).not.toHaveBeenCalled();
    },
  );
});

describe("a fact that cannot be read means no panel, and never a refusal", () => {
  it("is so for unreadable settings, with no price read", async () => {
    removeSettingsRow(WORKSHOP.id);

    expect(await readGettingStartedFacts(ADMINISTRATOR)).toBeUndefined();
    expect(prices.readActivePriceSequence).not.toHaveBeenCalled();
  });

  it("is so for an unreadable price state", async () => {
    prices.readActivePriceSequence.mockResolvedValue(undefined);

    expect(await readGettingStartedFacts(ADMINISTRATOR)).toBeUndefined();
  });

  it("is so for a price read that throws", async () => {
    prices.readActivePriceSequence.mockRejectedValue(new Error("defect"));

    expect(await readGettingStartedFacts(ADMINISTRATOR)).toBeUndefined();
  });

  it("is so for an organization with no canonical host", async () => {
    useDirectory({ hasCanonicalHost: false });

    expect(await readGettingStartedFacts(ADMINISTRATOR)).toBeUndefined();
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

    await readGettingStartedFacts(ADMINISTRATOR);

    expect(linesOfThePanel()).toEqual([
      ["[getting-started]", { event: "facts-read-failed" }],
    ]);
  });

  it("is not written for a fact that is merely unreadable, or for a viewer who is not eligible", async () => {
    prices.readActivePriceSequence.mockResolvedValue(undefined);
    await readGettingStartedFacts(ADMINISTRATOR);
    removeSettingsRow(WORKSHOP.id);
    await readGettingStartedFacts(ADMINISTRATOR);
    await readGettingStartedFacts({ kind: "consumer", capabilities: [] });

    expect(linesOfThePanel()).toEqual([]);
  });

  it("cannot refuse the page when the write itself throws", async () => {
    prices.readActivePriceSequence.mockRejectedValue(new Error(THROWN_TEXT));
    vi.mocked(console.error).mockImplementation(() => {
      throw new Error("the transport is down");
    });

    await expect(
      readGettingStartedFacts(ADMINISTRATOR),
    ).resolves.toBeUndefined();
  });
});
