// What the kitchens page hands its screen for the getting-started panel (M20 W3 S3b): the real gate, the real read and
// the real page, over fakes. React's `cache` keeps nothing outside a server render, so a memoiser whose table is one
// render's plays the render, and the directory's asks are counted through it.
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  OrganizationId,
  OrganizationKind,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import StaffKitchensPage from "@/app/[locale]/staff/kitchens/page";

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

const ORGANIZATION_ID = 7 as OrganizationId;
const OWN_VALUES = {
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};

let presetReads: number;

interface Visit {
  readonly role?: "administrator" | "operator";
  readonly kind?: OrganizationKind;
  readonly flags?: Partial<typeof OWN_VALUES>;
}

/** One server render of the page for this person, and what the directory was asked during it. */
async function visit({
  role = "administrator",
  kind = "manufacturer",
  flags = {},
}: Visit = {}) {
  const workshop: FakeOrganization = {
    id: ORGANIZATION_ID,
    slug: "workshop",
    kind,
    displayName: "workshop",
    status: "active",
    isFallbackForUnmappedHosts: false,
  };
  const fake = new FakeOrganizationDirectory({
    organizations: [workshop],
    domains: [
      { host: framework.host, organizationId: workshop.id, isCanonical: true },
    ],
  });
  const directory = Object.assign(countingDirectory(fake), {
    readHostDirectory: () => fake.readHostDirectory(),
  });
  useOrganizationDirectory(directory);
  const world = freshOrganizationAwareAccountWorld([ORGANIZATION_ID]);
  const account = await seedSignedInAccountOf(
    ORGANIZATION_ID,
    "staff@example.test",
  );
  world.storesOf(ORGANIZATION_ID).accounts.setRoleOf(account.accountId, role);
  framework.cookie = account.cookie;
  replaceSettingsRow(ORGANIZATION_ID, {
    locales: ["ro"],
    defaultLocale: "ro",
    displayName: "Workshop",
    notificationAddress: "owner@workshop.example",
    ...OWN_VALUES,
    ...flags,
  });
  const page = await StaffKitchensPage({
    params: Promise.resolve({ locale: "ro" }),
  });
  const { gettingStartedFacts } = page.props as {
    gettingStartedFacts?: unknown;
  };
  return { facts: gettingStartedFacts, asked: directory.askedHosts };
}

beforeEach(() => {
  framework.render.clear();
  presetReads = 0;
  serveRequestsFrom(framework.host);
  registerStaffPresetStore(() =>
    staffPresetStoreOf({
      listLive: () => {
        presetReads += 1;
        return Promise.resolve({ kind: "listed", presets: [] });
      },
    }),
  );
});

afterEach(() => {
  clearStaffPresetStore();
});

describe("the kitchens page and the getting-started facts", () => {
  it("hands a new manufacturer's administrator the facts, asking the directory once as the gate alone does", async () => {
    const { facts, asked } = await visit();

    expect(facts).toEqual({
      activePriceSequence: 1,
      hasPublishedPreset: false,
      shareLink: "https://workshop.example/ro",
    });
    expect(asked).toEqual([framework.host]);
  });

  it.each<readonly [string, Visit]>([
    ["an operator", { role: "operator" }],
    ["the consumer organization's administrator", { kind: "consumer" }],
    [
      "an organization that uses the deployment's values, as Lemnaria does",
      {
        flags: {
          usesDeploymentNotificationAddress: true,
          usesDeploymentShopPhone: true,
          usesDeploymentOrigin: true,
        },
      },
    ],
  ])("hands %s none, and reads no preset for them", async (_who, person) => {
    const { facts } = await visit(person);

    expect(facts).toBeUndefined();
    expect(presetReads).toBe(0);
  });
});
