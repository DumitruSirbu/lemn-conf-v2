// Adversarial QA of M20 W3 S2: what the getting-started read costs the directory once a page mounts it beside the staff
// gate, with the real price state read behind it. React's `cache` keeps nothing outside a server render, so a memoiser
// whose table is one render's plays the render, as `request-organization-once.test.ts` does.
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { FakeOrganization, OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readGettingStartedFacts } from "@/lib/server/staff/getting-started";

import { countingDirectory } from "../lib/server/organization/directory-for-tests";
import {
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
} from "../support/account-world";
import { replaceSettingsRow } from "../support/mail-ready-organizations";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import {
  clearStaffPresetStore,
  registerStaffPresetStore,
  staffPresetStoreOf,
} from "../support/staff-preset-store-registry";

const framework = vi.hoisted(() => ({
  cookie: "",
  host: "workshop.example",
  render: new Map<unknown, Map<unknown, unknown>>(),
}));

vi.unmock("@/lib/server/organization/request-organization");
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache:
    (read: (argument?: unknown) => unknown) =>
    (argument?: unknown): unknown => {
      const held = framework.render.get(read) ?? new Map<unknown, unknown>();
      framework.render.set(read, held);
      if (!held.has(argument)) held.set(argument, read(argument));
      return held.get(argument);
    },
}));
vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: framework.host })),
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const [cookieName, value] = framework.cookie.split("=");
        return cookieName === name && value !== undefined
          ? { name, value }
          : undefined;
      },
    }),
}));
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);

const { readStaffPage } = await import("@/lib/server/staff/staff-page");

const WORKSHOP: FakeOrganization = {
  id: 7 as OrganizationId,
  slug: "workshop",
  kind: "manufacturer",
  displayName: "workshop",
  status: "active",
  isFallbackForUnmappedHosts: false,
};

function directoryOfWorkshop() {
  const directory = new FakeOrganizationDirectory({
    organizations: [WORKSHOP],
    domains: [
      {
        host: framework.host,
        organizationId: WORKSHOP.id,
        isCanonical: true,
      },
    ],
  });
  return Object.assign(countingDirectory(directory), {
    readHostDirectory: () => directory.readHostDirectory(),
  });
}

afterEach(() => {
  clearStaffPresetStore();
});

beforeEach(async () => {
  framework.render.clear();
  const world = freshOrganizationAwareAccountWorld([WORKSHOP.id]);
  const account = await seedSignedInAccountOf(
    WORKSHOP.id,
    "administrator@example.test",
  );
  world
    .storesOf(WORKSHOP.id)
    .accounts.setRoleOf(account.accountId, "administrator");
  framework.cookie = account.cookie;
  serveRequestsFrom(framework.host);
  registerStaffPresetStore(() =>
    staffPresetStoreOf({
      listLive: () => Promise.resolve({ kind: "listed", presets: [] }),
    }),
  );
  replaceSettingsRow(WORKSHOP.id, {
    locales: ["ro"],
    defaultLocale: "ro",
    displayName: "Workshop",
    notificationAddress: "owner@workshop.example",
    usesDeploymentNotificationAddress: false,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: false,
  });
});

describe("one server render of the kitchens page with the panel's facts read after the gate", () => {
  it("asks the directory once, as the gate alone does, and has every fact", async () => {
    const directory = directoryOfWorkshop();
    useOrganizationDirectory(directory);

    const read = await readStaffPage({ locale: "ro", page: "kitchens" });
    expect(read.kind).toBe("signed-in");
    const asksOfTheGate = directory.askedHosts.length;
    const facts = await readGettingStartedFacts({
      viewer: {
        kind: "manufacturer",
        capabilities: ["price.edit", "preset.create", "preset.manage"],
      },
      organization: WORKSHOP.id,
    });

    expect(facts).toEqual({
      activePriceSequence: 1,
      hasPublishedPreset: false,
      shareLink: "https://workshop.example/ro",
    });
    expect(asksOfTheGate).toBe(1);
    expect(directory.askedHosts).toEqual([framework.host]);
  });
});
