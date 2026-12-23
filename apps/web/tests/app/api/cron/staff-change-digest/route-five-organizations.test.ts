import {
  FakeOrganizationDirectory,
  type FakeOrganization,
  type KitchenChangeStore,
  type OrganizationDirectory,
  type OrganizationId,
} from "@lemnaria/persistence";
import { fc } from "@fast-check/vitest";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAIL_SETTINGS_DEADLINE_MS } from "@/lib/server/organization/organization-settings-reader";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "../../../../lib/server/mail/mail-test-support";
import { freshAccountWorld } from "../../../../support/account-world";
import {
  probeSettingsStore,
  resetSettingsWorld,
  seedSettings,
  settingsStoreOfTest,
} from "../../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../../support/request-world";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenWorldOf,
} from "../../../../support/staff-seen-world";

const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}));
vi.mock("nodemailer", () => ({ createTransport: createTransportMock }));
vi.mock("@lemnaria/persistence", async (importOriginal) =>
  (
    await import("../../../../support/fake-job-kitchen-change-stores")
  ).withFakeJobKitchenChangeStores(
    await importOriginal<typeof import("@lemnaria/persistence")>(),
    (organization: OrganizationId): KitchenChangeStore =>
      seenWorldOf(organization).port,
    (organization: OrganizationId) => settingsStoreOfTest(organization),
  ),
);

const { GET } = await import("@/app/api/cron/staff-change-digest/route");

/**
 * One night over five organizations, listed in every order: Lemnaria (2, the deployment's values), an active
 * organization (3) and a suspended one (4) with their own host and address, one with no host (5) and one with no
 * address (6). Each is addressed from its own row only, through the real sender factory and the real adapter, with the
 * mail library scripted, so what is asserted is what would have gone on the wire.
 */
const CRON_SECRET = "cron-secret-for-the-five-organization-night-3046";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const SENDER = "orders.desk@mail.example.com";
const LEMNARIA_INBOX = "shop.inbox@lemnaria-inbox.example";
const DEPLOYMENT_ORIGIN = "https://lemnaria.example";

const LEMNARIA = 2 as OrganizationId;
const ACTIVE = 3 as OrganizationId;
const SUSPENDED = 4 as OrganizationId;
const NO_HOST = 5 as OrganizationId;
const NO_ADDRESS = 6 as OrganizationId;
const EVERY_ORGANIZATION = [LEMNARIA, ACTIVE, SUSPENDED, NO_HOST, NO_ADDRESS];

const ACTIVE_HOST = "kitchens.active-shop.example";
const SUSPENDED_HOST = "kitchens.suspended-shop.example";
const ACTIVE_ADDRESS = "desk@active-shop.example";
const SUSPENDED_ADDRESS = "desk@suspended-shop.example";

const OWN_VALUES = {
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};

function organizationOf(
  id: OrganizationId,
  displayName: string,
  status: "active" | "suspended" = "active",
): FakeOrganization {
  return {
    id,
    slug: `organization-${String(id)}`,
    kind: "manufacturer",
    displayName,
    status,
    isFallbackForUnmappedHosts: id === LEMNARIA,
  };
}

const ORGANIZATIONS = [
  organizationOf(LEMNARIA, "Lemnaria"),
  organizationOf(ACTIVE, "Active Shop"),
  organizationOf(SUSPENDED, "Suspended Shop", "suspended"),
  organizationOf(NO_HOST, "Hostless Shop"),
  organizationOf(NO_ADDRESS, "Addressless Shop"),
];

/** The directory lists in the order a night is run in; the fake sorts by id, so the order is the test's own. */
function directoryListing(
  order: readonly OrganizationId[],
): OrganizationDirectory {
  const inner = new FakeOrganizationDirectory({
    organizations: ORGANIZATIONS,
    domains: [
      { host: ACTIVE_HOST, organizationId: ACTIVE, isCanonical: true },
      { host: SUSPENDED_HOST, organizationId: SUSPENDED, isCanonical: true },
      {
        host: "kitchens.addressless-shop.example",
        organizationId: NO_ADDRESS,
        isCanonical: true,
      },
    ],
  });
  return Object.assign(Object.create(inner) as OrganizationDirectory, {
    listOrganizations: () =>
      Promise.resolve(
        order.map((id) => {
          const found = ORGANIZATIONS.find(
            (organization) => organization.id === id,
          );
          if (found === undefined) throw new Error("not a test organization");
          return found;
        }),
      ),
  });
}

function seedOrganizationRows(): void {
  // Lemnaria's own row is the world's, with every deployment flag set.
  seedSettings(ACTIVE, {
    locales: ["ro", "ru"],
    defaultLocale: "ru",
    displayName: "Active Shop",
    notificationAddress: ACTIVE_ADDRESS,
    ...OWN_VALUES,
  });
  seedSettings(SUSPENDED, {
    locales: ["ro"],
    defaultLocale: "ro",
    displayName: "Suspended Shop",
    notificationAddress: SUSPENDED_ADDRESS,
    ...OWN_VALUES,
  });
  seedSettings(NO_HOST, {
    locales: ["ro"],
    defaultLocale: "ro",
    displayName: "Hostless Shop",
    notificationAddress: "desk@hostless-shop.example",
    ...OWN_VALUES,
  });
  seedSettings(NO_ADDRESS, {
    locales: ["ro"],
    defaultLocale: "ro",
    displayName: "Addressless Shop",
    notificationAddress: null,
    ...OWN_VALUES,
  });
}

const transport = { sendMail: vi.fn(), close: vi.fn() };
let writtenLines: unknown[][];

function startTheNight(order: readonly OrganizationId[]): void {
  freshAccountWorld();
  freshSeenWorld();
  resetSettingsWorld();
  seedOrganizationRows();
  for (const id of EVERY_ORGANIZATION.slice(1))
    freshSeenWorldOfOrganization(id);
  for (const id of EVERY_ORGANIZATION) {
    plantSeenKitchenIn(seenWorldOf(id), {
      designId: `kitchenOf${String(id)}`.padEnd(21, "0"),
      revision: "6",
      customerName: `Customer of ${String(id)}`,
    });
  }
  useOrganizationDirectory(directoryListing(order));
  transport.sendMail.mockReset();
  transport.sendMail.mockResolvedValue({ accepted: ["x"], rejected: [] });
  writtenLines = [];
  vi.spyOn(console, "error").mockImplementation((...line: unknown[]) => {
    writtenLines.push(line);
  });
}

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  createTransportMock.mockReset();
  createTransportMock.mockReturnValue(transport);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, DEPLOYMENT_ORIGIN);
  vi.stubEnv("GOOGLE_EMAIL", SENDER);
  vi.stubEnv("GOOGLE_APP_PASSWORD", "ZxQ8vK3pWmRt5Yn2");
  vi.stubEnv("LEAD_NOTIFICATION_ADDRESS", LEMNARIA_INBOX);
  vi.stubEnv("DIGEST_SECRET", "00".repeat(32));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(RUN_INSTANT);
});

afterEach(() => {
  releaseFetch();
  releaseNetwork();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function runTheNight() {
  const answer = await GET(
    new NextRequest("https://deployment.example/api/cron/staff-change-digest", {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    }),
  );
  return {
    status: answer.status,
    body: (await answer.json()) as {
      status: string;
      organizations: {
        organizationId: number;
        status: string;
        reason?: string;
      }[];
    },
  };
}

interface WireOptions {
  readonly from: unknown;
  readonly to: string;
  readonly replyTo?: string;
  readonly text: string;
  readonly html: string;
  readonly subject: string;
}

function sentTo(address: string): WireOptions[] {
  return (transport.sendMail.mock.calls as [WireOptions][])
    .map(([options]) => options)
    .filter((options) => options.to === address);
}

function theMailOf(address: string): WireOptions {
  const [only, ...others] = sentTo(address);
  expect(others).toEqual([]);
  if (only === undefined) throw new Error(`nothing was sent to ${address}`);
  return only;
}

describe("a night over five organizations in every order", () => {
  it("sends each addressed organization its own digest and leaves the two unaddressed ones unclaimed, whatever the order", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.shuffledSubarray(EVERY_ORGANIZATION, { minLength: 5, maxLength: 5 }),
        async (order) => {
          startTheNight(order);

          const { status, body } = await runTheNight();

          expect(status).toBe(200);
          expect(body.status).toBe("done");
          expect(
            body.organizations.map(({ organizationId }) => organizationId),
          ).toEqual(order);
          const resultOf = (id: OrganizationId) =>
            body.organizations.find(
              ({ organizationId }) => organizationId === id,
            );
          expect(resultOf(LEMNARIA)).toMatchObject({ status: "sent" });
          expect(resultOf(ACTIVE)).toMatchObject({ status: "sent" });
          expect(resultOf(SUSPENDED)).toMatchObject({ status: "sent" });
          expect(resultOf(NO_HOST)).toEqual({
            organizationId: NO_HOST,
            status: "unaddressed",
            reason: "no-origin",
          });
          expect(resultOf(NO_ADDRESS)).toEqual({
            organizationId: NO_ADDRESS,
            status: "unaddressed",
            reason: "no-recipient",
          });
          expect(transport.sendMail).toHaveBeenCalledTimes(3);
          for (const id of [NO_HOST, NO_ADDRESS]) {
            expect(seenWorldOf(id).store.heldRounds()).toEqual([]);
          }
          for (const id of [LEMNARIA, ACTIVE, SUSPENDED]) {
            expect(seenWorldOf(id).store.heldRounds()).toHaveLength(1);
          }
        },
      ),
      { numRuns: 12 },
    );
  });

  it("sends Lemnaria's inbox only Lemnaria's digest, from the bare sender, with links on the deployment's origin", async () => {
    startTheNight(EVERY_ORGANIZATION);

    await runTheNight();

    const mail = theMailOf(LEMNARIA_INBOX);
    expect(mail.from).toBe(SENDER);
    expect(mail).not.toHaveProperty("replyTo");
    expect(mail.text).toContain("Customer of 2");
    expect(mail.text).toContain(`${DEPLOYMENT_ORIGIN}/ro/staff/kitchens/`);
    for (const other of [3, 4, 5, 6]) {
      expect(mail.text).not.toContain(`Customer of ${String(other)}`);
    }
  });

  it.each([
    [ACTIVE, ACTIVE_ADDRESS, "Active Shop", ACTIVE_HOST, "ru"],
    [SUSPENDED, SUSPENDED_ADDRESS, "Suspended Shop", SUSPENDED_HOST, "ro"],
  ])(
    "sends organization %s its digest at its own address, in its own name, with links on its own host and in its own language, and holds no value of the deployment",
    async (organization, address, name, host, language) => {
      startTheNight(EVERY_ORGANIZATION);

      await runTheNight();

      const mail = theMailOf(address);
      expect(mail.from).toEqual({ name, address: SENDER });
      expect(mail.replyTo).toBe(address);
      expect(mail.text).toContain(
        `https://${host}/${language}/staff/kitchens/`,
      );
      expect(mail.html).toContain(`<html lang="${language}"`);
      expect(mail.text).toContain(`Customer of ${String(organization)}`);
      const everything = JSON.stringify(mail);
      for (const deploymentValue of [LEMNARIA_INBOX, "lemnaria.example"]) {
        expect(everything).not.toContain(deploymentValue);
      }
    },
  );

  it("writes one line for each unaddressed organization, with its id and its reason and nothing it holds", async () => {
    startTheNight(EVERY_ORGANIZATION);

    await runTheNight();

    const lines = writtenLines.map(([, line]) => line);
    expect(lines).toEqual([
      { organizationId: NO_HOST, status: "unaddressed", reason: "no-origin" },
      {
        organizationId: NO_ADDRESS,
        status: "unaddressed",
        reason: "no-recipient",
      },
    ]);
  });

  it("fails an organization whose settings never answer after the settings deadline, claims nothing for it, and still sends the others", async () => {
    startTheNight(EVERY_ORGANIZATION);
    probeSettingsStore(ACTIVE, () => new Promise<never>(() => undefined));
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(RUN_INSTANT);

    const night = runTheNight();
    await vi.advanceTimersByTimeAsync(MAIL_SETTINGS_DEADLINE_MS);
    const { status, body } = await night;

    expect(status).toBe(503);
    expect(
      body.organizations.map(({ organizationId, status: outcome }) => [
        organizationId,
        outcome,
      ]),
    ).toEqual([
      [LEMNARIA, "sent"],
      [ACTIVE, "failed"],
      [SUSPENDED, "sent"],
      [NO_HOST, "unaddressed"],
      [NO_ADDRESS, "unaddressed"],
    ]);
    expect(body.organizations[1]).toMatchObject({
      errorCode: "DIGEST_SETTINGS_UNAVAILABLE",
    });
    expect(seenWorldOf(ACTIVE).store.heldRounds()).toEqual([]);
    expect(sentTo(ACTIVE_ADDRESS)).toEqual([]);
    expect(sentTo(SUSPENDED_ADDRESS)).toHaveLength(1);
  });
});
