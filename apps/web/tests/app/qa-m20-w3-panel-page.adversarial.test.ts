// Adversarial QA of M20 W3 S3b through the real kitchens page: an administrator whose address is not confirmed, a
// request on a host that is not the canonical one, hidden presets, and a fact that cannot be read, which may cost the
// panel but never the page.
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  OrganizationId,
  PresetStatus,
  StaffPreset,
  StaffPresetListing,
} from "@lemnaria/persistence";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import StaffKitchensPage from "@/app/[locale]/staff/kitchens/page";
import { mintSessionValue } from "@/lib/server/account/session-cookie";
import { StaffKitchensScreen } from "@/staff/staff-kitchens-list";

import {
  freshOrganizationAwareAccountWorld,
  sha256Hex,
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
const priceBook = vi.hoisted(() => ({ isDown: false }));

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
vi.mock("@/lib/server/price-stores", async (original) => {
  const actual = await original<typeof import("@/lib/server/price-stores")>();
  return {
    ...actual,
    getPriceStores: (organization: OrganizationId) =>
      priceBook.isDown
        ? Promise.reject(new Error("the price store is down"))
        : actual.getPriceStores(organization),
  };
});

const ORGANIZATION_ID = 7 as OrganizationId;
const CANONICAL_HOST = "workshop.example";
const ALIAS_HOST = "workshop-alias.example";
const PASSWORD_HASH =
  "$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const ONE_DAY_MS = 86_400_000;

const WORKSHOP: FakeOrganization = {
  id: ORGANIZATION_ID,
  slug: "workshop",
  kind: "manufacturer",
  displayName: "workshop",
  status: "active",
  isFallbackForUnmappedHosts: false,
};

let presetReads: number;
let listLive: () => Promise<StaffPresetListing>;

function libraryOf(statuses: readonly PresetStatus[]): StaffPresetListing {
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

/** An administrator of the workshop with a live session; `isConfirmed` says whether the address was confirmed. */
async function signInAdministrator({
  isConfirmed,
}: {
  readonly isConfirmed: boolean;
}): Promise<void> {
  const world = freshOrganizationAwareAccountWorld([ORGANIZATION_ID]);
  const { accounts, sessions } = world.storesOf(ORGANIZATION_ID);
  const created = await accounts.createUnverified({
    email: "staff@example.test",
    emailNormalForm: "staff@example.test",
    phone: undefined,
    locale: "ro",
    privacyNoticeVersion: "placeholder",
    passwordHash: PASSWORD_HASH,
  });
  if (created.kind !== "created") throw new Error("seed: address taken");
  if (isConfirmed) {
    const tokenHash = sha256Hex(`verify-${created.accountId}`);
    await accounts.issueToken({
      accountId: created.accountId,
      purpose: "verify-email",
      tokenHash,
      expiresAt: new Date(world.now().getTime() + ONE_DAY_MS),
    });
    await accounts.confirmEmail({
      tokenHash,
      accountId: created.accountId,
      verifiedPasswordHash: PASSWORD_HASH,
    });
  }
  accounts.setRoleOf(created.accountId, "administrator");
  const value = mintSessionValue();
  const session = await sessions.create({
    tokenHash: sha256Hex(value),
    accountId: created.accountId,
    expectedPasswordHash: PASSWORD_HASH,
    absoluteExpiresAt: new Date(world.now().getTime() + 30 * ONE_DAY_MS),
  });
  if (session.kind !== "created") throw new Error("seed: session refused");
  framework.cookie = `__Host-lemnaria_session=${value}`;
}

async function renderPage(): Promise<ReactElement> {
  return (await StaffKitchensPage({
    params: Promise.resolve({ locale: "ro" }),
  })) as ReactElement;
}

function factsOf(page: ReactElement): unknown {
  return (page.props as { gettingStartedFacts?: unknown }).gettingStartedFacts;
}

beforeEach(() => {
  framework.render.clear();
  framework.host = CANONICAL_HOST;
  priceBook.isDown = false;
  presetReads = 0;
  listLive = () => Promise.resolve(libraryOf([]));
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [WORKSHOP],
      domains: [
        {
          host: CANONICAL_HOST,
          organizationId: WORKSHOP.id,
          isCanonical: true,
        },
        { host: ALIAS_HOST, organizationId: WORKSHOP.id },
      ],
    }),
  );
  serveRequestsFrom(CANONICAL_HOST);
  replaceSettingsRow(ORGANIZATION_ID, {
    locales: ["ro"],
    defaultLocale: "ro",
    displayName: "Workshop",
    notificationAddress: "owner@workshop.example",
    usesDeploymentNotificationAddress: false,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: false,
  });
  registerStaffPresetStore(() =>
    staffPresetStoreOf({
      listLive: () => {
        presetReads += 1;
        return listLive();
      },
    }),
  );
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  clearStaffPresetStore();
  vi.restoreAllMocks();
});

describe("an administrator whose address is not confirmed", () => {
  it("is shown the account area's refusal, with no facts and no preset read", async () => {
    await signInAdministrator({ isConfirmed: false });

    const page = await renderPage();

    expect(page.type).not.toBe(StaffKitchensScreen);
    expect(factsOf(page)).toBeUndefined();
    expect(presetReads).toBe(0);
  });

  it("is the confirmation that makes the difference: the confirmed one gets the facts", async () => {
    await signInAdministrator({ isConfirmed: true });

    const page = await renderPage();

    expect(page.type).toBe(StaffKitchensScreen);
    expect(factsOf(page)).toBeDefined();
    expect(presetReads).toBe(1);
  });
});

describe("the page an eligible administrator is served", () => {
  beforeEach(async () => {
    await signInAdministrator({ isConfirmed: true });
  });

  it("links the canonical host when the request came on an alias of it", async () => {
    framework.host = ALIAS_HOST;
    serveRequestsFrom(ALIAS_HOST);

    const page = await renderPage();

    expect(factsOf(page)).toMatchObject({
      shareLink: `https://${CANONICAL_HOST}/ro`,
    });
  });

  it.each<readonly [string, readonly PresetStatus[], boolean]>([
    ["only hidden presets", ["hidden", "hidden", "hidden"], false],
    ["one published among the hidden", ["hidden", "published"], true],
  ])("with %s", async (_library, statuses, hasPublishedPreset) => {
    listLive = () => Promise.resolve(libraryOf(statuses));

    expect(factsOf(await renderPage())).toMatchObject({ hasPublishedPreset });
  });

  it.each<readonly [string, () => void]>([
    [
      "the preset list fails",
      () => {
        listLive = () => Promise.reject(new Error("unavailable"));
      },
    ],
    [
      "the preset list is past its ceiling",
      () => {
        listLive = () => Promise.resolve({ kind: "too-many" });
      },
    ],
    [
      "the price store is down",
      () => {
        priceBook.isDown = true;
      },
    ],
  ])(
    "is the kitchens screen without a panel when %s",
    async (_why, arrange) => {
      arrange();

      const page = await renderPage();

      expect(page.type).toBe(StaffKitchensScreen);
      expect(factsOf(page)).toBeUndefined();
    },
  );
});
