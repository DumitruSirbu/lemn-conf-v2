import {
  FakeOrganizationDirectory,
  type FakeOrganization,
  type KitchenChangeStore,
  type OrganizationDirectory,
  type OrganizationId,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import { fc } from "@fast-check/vitest";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
import { freshPlatformCeilingStore } from "../../../../support/platform-ceiling-store";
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
 * M23 W2b S4, attacks 1, 2 and 4: one night over organizations generated state by state (name, snapshot, settings row,
 * both flags, address, canonical host, language, kitchens, the deployment's variables), in a random order. Each
 * organization's result is judged against an oracle written here from the plan's section 4.2 and 4.1, never from the
 * run's own modules, and then the same night in the reverse order must give each organization the same answer and the
 * same mail. Everything goes through the real factory and the real adapter, with only the mail library scripted.
 */
const CRON_SECRET = "cron-secret-for-the-qa-night-of-s4-0001";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const SENDER = "orders.desk@mail.example.com";
const INBOX_SENTINEL = "inbox-sentinel@inbox-sentinel.example";
const ORIGIN_SENTINEL_HOST = "origin-sentinel.example";
const DEPLOYMENT_ORIGIN = `https://${ORIGIN_SENTINEL_HOST}`;
const LEMNARIA = 2 as OrganizationId;

type SettingsState = "row" | "no-row" | "rejects";
type AddressKind = "none" | "plain" | "not-plain";
type Locale = "ro" | "ru";

interface OrganizationSpec {
  readonly isInSnapshot: boolean;
  readonly isNameUsable: boolean;
  readonly isSuspended: boolean;
  readonly settings: SettingsState;
  readonly usesDeploymentAddress: boolean;
  readonly usesDeploymentOrigin: boolean;
  readonly address: AddressKind;
  readonly hasCanonicalHost: boolean;
  readonly locale: Locale;
  readonly hasKitchen: boolean;
}

interface Deployment {
  readonly isMailConfigured: boolean;
  readonly isOriginSet: boolean;
}

const specArbitrary: fc.Arbitrary<OrganizationSpec> = fc.record({
  isInSnapshot: fc.constantFrom(true, true, false),
  isNameUsable: fc.boolean(),
  isSuspended: fc.boolean(),
  settings: fc.constantFrom<SettingsState>(
    "row",
    "row",
    "row",
    "no-row",
    "rejects",
  ),
  usesDeploymentAddress: fc.boolean(),
  usesDeploymentOrigin: fc.boolean(),
  address: fc.constantFrom<AddressKind>("none", "plain", "plain", "not-plain"),
  hasCanonicalHost: fc.boolean(),
  locale: fc.constantFrom<Locale>("ro", "ru"),
  hasKitchen: fc.boolean(),
});

const deploymentArbitrary: fc.Arbitrary<Deployment> = fc.record({
  isMailConfigured: fc.constantFrom(true, true, true, false),
  isOriginSet: fc.constantFrom(true, true, true, false),
});

const nightArbitrary = fc.record({
  specs: fc.array(specArbitrary, { minLength: 2, maxLength: 6 }),
  deployment: deploymentArbitrary,
  lemnariaPosition: fc.nat(6),
  seed: fc.integer(),
});

const USABLE_NAMES = [
  "Active Shop",
  // eslint-disable-next-line no-restricted-syntax -- a Romanian name a shop may carry: data in the digest's sender, not the platform's wording
  "Brânză Kuhni",
  "Кухни Акме",
  "O'Brien {x}",
];
const UNUSABLE_NAMES = [
  "Acme\u0007bell",
  "Acme\u202Ereversed",
  "Acme\u200Bzero",
  "Acme\nBcc: x@y.z",
  "Acme\u2028line",
];

interface Planned extends OrganizationSpec {
  readonly id: OrganizationId;
  readonly name: string;
  readonly host: string;
  readonly addressText: string | null;
  readonly isLemnaria: boolean;
}

function planned(
  specs: readonly OrganizationSpec[],
  position: number,
  seed: number,
): readonly Planned[] {
  const lemnaria: Planned = {
    id: LEMNARIA,
    isInSnapshot: true,
    isNameUsable: true,
    isSuspended: false,
    settings: "row",
    usesDeploymentAddress: true,
    usesDeploymentOrigin: true,
    address: "none",
    hasCanonicalHost: false,
    locale: "ro",
    hasKitchen: true,
    name: "Lemnaria",
    host: "",
    addressText: null,
    isLemnaria: true,
  };
  const others = specs.map((spec, index): Planned => {
    const id = (10 + index) as OrganizationId;
    const pool = spec.isNameUsable ? USABLE_NAMES : UNUSABLE_NAMES;
    const addressText =
      spec.address === "none"
        ? null
        : spec.address === "plain"
          ? `desk.${String(id)}@shop-${String(id)}.example`
          : ([
              "not-an-address",
              "a@b.example,c@d.example",
              "Name <x@y.example>",
            ][Math.abs(seed + index) % 3] ?? "not-an-address");
    return {
      ...spec,
      id,
      name: pool[Math.abs(seed + index) % pool.length] ?? "Acme",
      host: `kitchens.shop-${String(id)}.example`,
      addressText,
      isLemnaria: false,
    };
  });
  const all = [...others];
  all.splice(Math.min(position, all.length), 0, lemnaria);
  return all;
}

function organizationOf(organization: Planned): FakeOrganization {
  return {
    id: organization.id,
    slug: `organization-${String(organization.id)}`,
    kind: "manufacturer",
    displayName: organization.name,
    status: organization.isSuspended ? "suspended" : "active",
    isFallbackForUnmappedHosts: organization.isLemnaria,
  };
}

/** The listing in the night's own order. An organization that is not "in the snapshot" is listed and held by no one. */
function directoryOf(order: readonly Planned[]): OrganizationDirectory {
  const held = order.filter(
    (organization) => organization.isLemnaria || organization.isInSnapshot,
  );
  const inner = new FakeOrganizationDirectory({
    organizations: held.map(organizationOf),
    domains: held
      .filter((organization) => organization.hasCanonicalHost)
      .map((organization) => ({
        host: organization.host,
        organizationId: organization.id,
        isCanonical: true,
      })),
  });
  return Object.assign(Object.create(inner) as OrganizationDirectory, {
    listOrganizations: () =>
      Promise.resolve(
        order.map((organization) => organizationOf(organization)),
      ),
  });
}

function settingsOf(organization: Planned): OrganizationSettings {
  return {
    locales: ["ro", "ru"],
    defaultLocale: organization.locale,
    displayName: "ignored by the mail path",
    notificationAddress: organization.addressText,
    usesDeploymentNotificationAddress: organization.usesDeploymentAddress,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: organization.usesDeploymentOrigin,
  };
}

const transport = { sendMail: vi.fn(), close: vi.fn() };
let writtenLines: unknown[][];

function startTheNight(
  order: readonly Planned[],
  deployment: Deployment,
): void {
  freshAccountWorld();
  freshSeenWorld();
  resetSettingsWorld();
  freshPlatformCeilingStore();
  for (const organization of order) {
    if (!organization.isLemnaria) {
      freshSeenWorldOfOrganization(organization.id);
      if (organization.settings === "row") {
        seedSettings(organization.id, settingsOf(organization));
      }
      if (organization.settings === "rejects") {
        probeSettingsStore(organization.id, () =>
          Promise.reject(new Error("the settings store is down")),
        );
      }
    }
    if (organization.hasKitchen) {
      plantSeenKitchenIn(seenWorldOf(organization.id), {
        designId: `kitchenOf${String(organization.id)}`.padEnd(21, "0"),
        revision: "6",
        customerName: `Customer of ${String(organization.id)}`,
      });
    }
  }
  useOrganizationDirectory(directoryOf(order));
  vi.stubEnv("GOOGLE_EMAIL", deployment.isMailConfigured ? SENDER : undefined);
  vi.stubEnv(
    "GOOGLE_APP_PASSWORD",
    deployment.isMailConfigured ? "ZxQ8vK3pWmRt5Yn2" : undefined,
  );
  vi.stubEnv(
    "LEAD_NOTIFICATION_ADDRESS",
    deployment.isMailConfigured ? INBOX_SENTINEL : undefined,
  );
  vi.stubEnv(
    PUBLIC_ORIGIN_VARIABLE,
    deployment.isOriginSet ? DEPLOYMENT_ORIGIN : undefined,
  );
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

interface WireOptions {
  readonly from: unknown;
  readonly to: string;
  readonly replyTo?: string;
  readonly text: string;
  readonly html: string;
  readonly subject: string;
}

interface Answered {
  readonly organizationId: number;
  readonly status: string;
  readonly reason?: string;
  readonly errorCode?: string;
  readonly kitchenCount?: number;
}

async function runTheNight(): Promise<{
  readonly status: number;
  readonly organizations: readonly Answered[];
}> {
  const answer = await GET(
    new NextRequest("https://deployment.example/api/cron/staff-change-digest", {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    }),
  );
  const body = (await answer.json()) as { organizations: Answered[] };
  return { status: answer.status, organizations: body.organizations };
}

function wireOptions(): readonly WireOptions[] {
  return (transport.sendMail.mock.calls as [WireOptions][]).map(
    ([options]) => options,
  );
}

interface Expected {
  readonly status: "sent" | "nothing-to-send" | "unaddressed" | "failed";
  readonly detail?: string;
  readonly isClaimed: boolean;
}

/** The plan's section 4.2 and 4.1, written out from the table and independent of the modules under test. */
function expectedOf(organization: Planned, deployment: Deployment): Expected {
  const stop = (status: Expected["status"], detail: string): Expected => ({
    status,
    detail,
    isClaimed: false,
  });
  if (!organization.isLemnaria && !organization.isInSnapshot) {
    return stop("failed", "DIGEST_DIRECTORY_UNAVAILABLE");
  }
  if (/[\p{Cc}\p{Cf}\p{Co}\p{Zl}\p{Zp}]/u.test(organization.name)) {
    return stop("unaddressed", "display-name-unusable");
  }
  if (organization.settings !== "row" && !organization.isLemnaria) {
    return stop("failed", "DIGEST_SETTINGS_UNAVAILABLE");
  }
  const hasOwnAddress = organization.address === "plain";
  if (!organization.usesDeploymentAddress && !hasOwnAddress) {
    return stop("unaddressed", "no-recipient");
  }
  if (!organization.usesDeploymentOrigin && !organization.hasCanonicalHost) {
    return stop("unaddressed", "no-origin");
  }
  if (!deployment.isMailConfigured) {
    return stop("failed", "DIGEST_MAIL_UNAVAILABLE");
  }
  if (organization.usesDeploymentOrigin && !deployment.isOriginSet) {
    return stop("failed", "DIGEST_ORIGIN_UNAVAILABLE");
  }
  return {
    status: organization.hasKitchen ? "sent" : "nothing-to-send",
    isClaimed: true,
  };
}

function outcomeOf(answered: Answered): string {
  return answered.reason ?? answered.errorCode ?? "";
}

/** The mails that carry the organization's own kitchen: the inbox is Lemnaria's and any organization's that says so. */
function mailsOf(organization: Planned): readonly WireOptions[] {
  return wireOptions().filter((options) =>
    options.text.includes(`Customer of ${String(organization.id)}\u2069`),
  );
}

function assertTheMailOf(organization: Planned): void {
  const [mail, ...others] = mailsOf(organization);
  expect(others).toEqual([]);
  if (mail === undefined) throw new Error("no mail for a sent organization");
  const origin = organization.usesDeploymentOrigin
    ? DEPLOYMENT_ORIGIN
    : `https://${organization.host}`;
  expect(mail.text).toContain(
    `${origin}/${organization.locale}/staff/kitchens/`,
  );
  expect(mail.html).toContain(`<html lang="${organization.locale}"`);
  expect(mail.text).toContain(`Customer of ${String(organization.id)}`);
  if (organization.usesDeploymentAddress) {
    expect(mail.from).toBe(SENDER);
    expect(mail).not.toHaveProperty("replyTo");
  } else {
    expect(mail.from).toEqual({ name: organization.name, address: SENDER });
    expect(mail.replyTo).toBe(organization.addressText);
  }
}

function assertNoLeakIn(
  organization: Planned,
  order: readonly Planned[],
): void {
  const mail = mailsOf(organization)[0];
  if (mail === undefined) return;
  const everything = JSON.stringify(mail);
  if (!organization.usesDeploymentAddress) {
    expect(everything).not.toContain(INBOX_SENTINEL);
  }
  if (!organization.usesDeploymentOrigin) {
    expect(everything).not.toContain(ORIGIN_SENTINEL_HOST);
  }
  if (
    !organization.usesDeploymentAddress &&
    !organization.usesDeploymentOrigin
  ) {
    expect(everything.toLowerCase()).not.toContain("lemnaria");
  }
  for (const other of order) {
    if (other.id !== organization.id) {
      expect(everything).not.toContain(`Customer of ${String(other.id)}`);
      if (!other.usesDeploymentOrigin) {
        expect(everything).not.toContain(other.host || "no-host-to-find");
      }
    }
  }
}

const COVERED = new Set<string>();

async function oneNight(
  order: readonly Planned[],
  deployment: Deployment,
): Promise<{
  readonly byOrganization: ReadonlyMap<number, string>;
  readonly mails: ReadonlyMap<number, string>;
  readonly status: number;
}> {
  startTheNight(order, deployment);
  const night = await runTheNight();
  expect(
    night.organizations.map(({ organizationId }) => organizationId),
  ).toEqual(order.map(({ id }) => id));
  const byOrganization = new Map<number, string>();
  const mails = new Map<number, string>();
  for (const organization of order) {
    const expected = expectedOf(organization, deployment);
    COVERED.add(`${expected.status}:${expected.detail ?? ""}`);
    const answered = night.organizations.find(
      ({ organizationId }) => organizationId === organization.id,
    );
    expect(answered, `organization ${String(organization.id)}`).toMatchObject({
      status: expected.status,
    });
    expect(outcomeOf(answered ?? { organizationId: 0, status: "" })).toBe(
      expected.detail ?? "",
    );
    const heldRounds = seenWorldOf(organization.id).store.heldRounds();
    if (!expected.isClaimed) {
      expect(heldRounds, `${String(organization.id)} claimed`).toEqual([]);
      expect(mailsOf(organization)).toEqual([]);
    } else if (expected.status === "sent") {
      assertTheMailOf(organization);
      assertNoLeakIn(organization, order);
      mails.set(organization.id, JSON.stringify(mailsOf(organization)));
    } else {
      expect(mailsOf(organization)).toEqual([]);
    }
    byOrganization.set(
      organization.id,
      JSON.stringify([
        answered?.status,
        outcomeOf(answered ?? { organizationId: 0, status: "" }),
      ]),
    );
  }
  const sentCount = order.filter(
    (organization) => expectedOf(organization, deployment).status === "sent",
  ).length;
  expect(transport.sendMail).toHaveBeenCalledTimes(sentCount);
  const expectedLines = order
    .filter((organization) => {
      const { status } = expectedOf(organization, deployment);
      return status === "failed" || status === "unaddressed";
    })
    .map(({ id }) => id);
  expect(
    writtenLines.map(
      ([, line]) => (line as { organizationId: number }).organizationId,
    ),
  ).toEqual(expectedLines);
  for (const [, line] of writtenLines) {
    const text = JSON.stringify(line).toLowerCase();
    for (const secret of [
      INBOX_SENTINEL,
      ORIGIN_SENTINEL_HOST,
      SENDER,
      "shop-",
      "customer of",
    ]) {
      expect(text).not.toContain(secret);
    }
    for (const organization of order) {
      expect(text).not.toContain(organization.name.toLowerCase());
    }
  }
  const hasFailed = order.some(
    (organization) => expectedOf(organization, deployment).status === "failed",
  );
  expect(night.status).toBe(hasFailed ? 503 : 200);
  return { byOrganization, mails, status: night.status };
}

describe("a night over generated organizations, in two orders", () => {
  it("gives each organization the outcome, the claim, the mail and the line the plan's tables name, and the same in the reverse order", async () => {
    await fc.assert(
      fc.asyncProperty(
        nightArbitrary,
        async ({ specs, deployment, lemnariaPosition, seed }) => {
          const order = planned(specs, lemnariaPosition, seed);

          const forwards = await oneNight(order, deployment);
          const backwards = await oneNight([...order].reverse(), deployment);

          expect(backwards.byOrganization).toEqual(forwards.byOrganization);
          expect(backwards.mails).toEqual(forwards.mails);
          expect(backwards.status).toBe(forwards.status);
        },
      ),
      { numRuns: 40 },
    );
  }, 120_000);

  it("claims nothing and sends nothing on a second run the same day, for an organization of any state", async () => {
    await fc.assert(
      fc.asyncProperty(
        nightArbitrary,
        async ({ specs, deployment, lemnariaPosition, seed }) => {
          const order = planned(specs, lemnariaPosition, seed);
          await oneNight(order, deployment);
          const sentTheFirstTime = transport.sendMail.mock.calls.length;
          writtenLines = [];

          const again = await runTheNight();

          expect(transport.sendMail).toHaveBeenCalledTimes(sentTheFirstTime);
          for (const organization of order) {
            const expected = expectedOf(organization, deployment);
            const answered = again.organizations.find(
              ({ organizationId }) => organizationId === organization.id,
            );
            if (expected.isClaimed) {
              expect(answered?.status).toBe("already-claimed");
            } else {
              expect(answered?.status).toBe(expected.status);
              expect(seenWorldOf(organization.id).store.heldRounds()).toEqual(
                [],
              );
            }
          }
        },
      ),
      { numRuns: 15 },
    );
  }, 120_000);
});
