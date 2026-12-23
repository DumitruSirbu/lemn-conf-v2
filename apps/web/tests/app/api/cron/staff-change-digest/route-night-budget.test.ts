import {
  FakeOrganizationDirectory,
  type FakeOrganization,
  type KitchenChangeStore,
  type OrganizationDirectory,
  type OrganizationId,
} from "@lemnaria/persistence";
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
 * A night counted from the route's own start: an organization is started only while its 45,000 ms
 * budget and the margin remain of the 300 s invocation, every one that is not is named in the answer and its line, and
 * each line is written as its outcome lands. The clock is moved from inside the first organization's send, which is
 * where a slow organization spends the night.
 */
const CRON_SECRET = "cron-secret-for-the-night-budget-3046";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const SENDER = "orders.desk@mail.example.com";
const LEMNARIA_INBOX = "shop.inbox@lemnaria-inbox.example";
const DEPLOYMENT_ORIGIN = "https://lemnaria.example";
const INVOCATION_MS = 300_000;
const NEEDED_MS = 45_000 + 10_000;

const LEMNARIA = 2 as OrganizationId;
const ACTIVE = 3 as OrganizationId;
const SUSPENDED = 4 as OrganizationId;
const NO_HOST = 5 as OrganizationId;
const NO_ADDRESS = 6 as OrganizationId;
const ORDER = [LEMNARIA, ACTIVE, SUSPENDED, NO_HOST, NO_ADDRESS];
const OTHERS = ORDER.slice(1);

const ACTIVE_HOST = "kitchens.active-shop.example";
const OWN_VALUES = {
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};
const JOB_CONTEXT_REFUSED = Object.assign(new Error("refused"), {
  name: "JobContextMismatchError",
  code: "CONTEXT_MISMATCH",
});

function organizationOf(
  id: OrganizationId,
  displayName: string,
): FakeOrganization {
  return {
    id,
    slug: `organization-${String(id)}`,
    kind: "manufacturer",
    displayName,
    status: "active",
    isFallbackForUnmappedHosts: id === LEMNARIA,
  };
}

interface Shape {
  readonly activeName: string;
  readonly activeHost: string;
}
const USUAL: Shape = { activeName: "Active Shop", activeHost: ACTIVE_HOST };

function directoryOf(shape: Shape): OrganizationDirectory {
  const organizations = [
    organizationOf(LEMNARIA, "Lemnaria"),
    organizationOf(ACTIVE, shape.activeName),
    organizationOf(SUSPENDED, "Second Shop"),
    organizationOf(NO_HOST, "Hostless Shop"),
    organizationOf(NO_ADDRESS, "Addressless Shop"),
  ];
  return new FakeOrganizationDirectory({
    organizations,
    domains: [
      { host: shape.activeHost, organizationId: ACTIVE, isCanonical: true },
      {
        host: "kitchens.second.example",
        organizationId: SUSPENDED,
        isCanonical: true,
      },
      {
        host: "kitchens.addressless.example",
        organizationId: NO_ADDRESS,
        isCanonical: true,
      },
    ],
  });
}

function seedRows(): void {
  const own = (displayName: string, address: string | null) => ({
    locales: ["ro" as const],
    defaultLocale: "ro" as const,
    displayName,
    notificationAddress: address,
    ...OWN_VALUES,
  });
  seedSettings(ACTIVE, own("Active Shop", "desk@active-shop.example"));
  seedSettings(SUSPENDED, own("Second Shop", "desk@second.example"));
  seedSettings(NO_HOST, own("Hostless Shop", "desk@hostless.example"));
  seedSettings(NO_ADDRESS, own("Addressless Shop", null));
}

const transport = { sendMail: vi.fn(), close: vi.fn() };
let writtenLines: unknown[][];

function startTheNight(shape: Shape = USUAL): void {
  freshAccountWorld();
  freshSeenWorld();
  resetSettingsWorld();
  seedRows();
  for (const id of OTHERS) freshSeenWorldOfOrganization(id);
  for (const id of ORDER) {
    plantSeenKitchenIn(seenWorldOf(id), {
      designId: `kitchenOf${String(id)}`.padEnd(21, "0"),
      revision: "6",
      customerName: `Customer of ${String(id)}`,
    });
  }
  useOrganizationDirectory(directoryOf(shape));
  transport.sendMail.mockReset();
  transport.sendMail.mockResolvedValue({ accepted: ["x"], rejected: [] });
  writtenLines = [];
  vi.spyOn(console, "error").mockImplementation((...line: unknown[]) => {
    writtenLines.push(line);
  });
}

/** The first send moves the clock to `elapsedMs` after the route's start, as a slow organization would. */
function theFirstSendTakes(elapsedMs: number): void {
  transport.sendMail.mockImplementationOnce(() => {
    vi.setSystemTime(RUN_INSTANT.getTime() + elapsedMs);
    return Promise.resolve({ accepted: ["x"], rejected: [] });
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

interface Answered {
  readonly status: string;
  readonly organizations: {
    organizationId: number;
    status: string;
    errorCode?: string;
    reason?: string;
    failureCause?: string;
  }[];
}

function requestOfTheNight(): NextRequest {
  return new NextRequest(
    "https://deployment.example/api/cron/staff-change-digest",
    {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    },
  );
}

async function runTheNight(): Promise<{ status: number; body: Answered }> {
  const answer = await GET(requestOfTheNight());
  return { status: answer.status, body: (await answer.json()) as Answered };
}

function linesOf(organization: OrganizationId): unknown[] {
  return writtenLines
    .map(([, line]) => line as { organizationId?: number })
    .filter((line) => line.organizationId === organization);
}

describe("a night that the invocation cannot hold to the end", () => {
  it("names every organization it had no room to start, with its line, unclaimed and unsent, and answers 503", async () => {
    startTheNight();
    const reads = vi.fn(() => Promise.reject(new Error("must not be read")));
    for (const id of OTHERS) probeSettingsStore(id, reads);
    theFirstSendTakes(INVOCATION_MS - NEEDED_MS + 1);

    const { status, body } = await runTheNight();

    expect(status).toBe(503);
    expect(body.status).toBe("failed");
    expect(body.organizations).toEqual([
      expect.objectContaining({ organizationId: LEMNARIA, status: "sent" }),
      ...OTHERS.map((organizationId) => ({
        organizationId,
        status: "failed",
        errorCode: "DIGEST_NOT_REACHED",
      })),
    ]);
    expect(reads).not.toHaveBeenCalled();
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
    for (const id of OTHERS) {
      expect(seenWorldOf(id).store.heldRounds()).toEqual([]);
      expect(linesOf(id)).toEqual([
        {
          organizationId: id,
          status: "failed",
          errorCode: "DIGEST_NOT_REACHED",
        },
      ]);
    }
  });

  it("starts the next organization with exactly one budget and the margin left, and every one after it", async () => {
    startTheNight();
    theFirstSendTakes(INVOCATION_MS - NEEDED_MS);

    const { status, body } = await runTheNight();

    expect(status).toBe(200);
    expect(body.organizations.map(({ status: each }) => each)).toEqual([
      "sent",
      "sent",
      "sent",
      "unaddressed",
      "unaddressed",
    ]);
    expect(
      body.organizations.some(
        ({ errorCode }) => errorCode === "DIGEST_NOT_REACHED",
      ),
    ).toBe(false);
  });

  it("writes each organization's line as its outcome lands, before the night has answered", async () => {
    startTheNight();
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(RUN_INSTANT);
    transport.sendMail.mockImplementation((options: { to: string }) =>
      options.to === "desk@second.example"
        ? new Promise<never>(() => undefined)
        : Promise.resolve({ accepted: ["x"], rejected: [] }),
    );
    let hasAnswered = false;

    const night = runTheNight().finally(() => {
      hasAnswered = true;
    });
    await vi.advanceTimersByTimeAsync(2_000);

    expect(hasAnswered).toBe(false);
    expect(linesOf(ACTIVE)).toEqual([]);
    await vi.advanceTimersByTimeAsync(60_000);
    const { body } = await night;
    expect(hasAnswered).toBe(true);
    expect(body.organizations.map(({ status }) => status)).toEqual([
      "sent",
      "sent",
      "failed",
      "unaddressed",
      "unaddressed",
    ]);
    expect(linesOf(SUSPENDED)).toHaveLength(1);
    expect(linesOf(NO_HOST)).toEqual([
      { organizationId: NO_HOST, status: "unaddressed", reason: "no-origin" },
    ]);
  });
});

describe("a night that is told of an organization's refused job context", () => {
  it("is failed, with its line, when the organization is also unaddressed for a name that cannot stand as a sender's", async () => {
    startTheNight({ activeName: "\u202Eevil", activeHost: ACTIVE_HOST });
    probeSettingsStore(ACTIVE, () => Promise.reject(JOB_CONTEXT_REFUSED));

    const { status, body } = await runTheNight();

    expect(status).toBe(503);
    expect(body.status).toBe("failed");
    expect(body.organizations[1]).toEqual({
      organizationId: ACTIVE,
      status: "unaddressed",
      reason: "display-name-unusable",
      failureCause: "context-mismatch",
    });
    expect(linesOf(ACTIVE)).toEqual([body.organizations[1]]);
  });

  it("is done when no organization carries a failure cause, whatever its name", async () => {
    startTheNight({ activeName: "\u202Eevil", activeHost: ACTIVE_HOST });

    const { status, body } = await runTheNight();

    expect(status).toBe(200);
    expect(body.organizations[1]).toEqual({
      organizationId: ACTIVE,
      status: "unaddressed",
      reason: "display-name-unusable",
    });
  });
});

describe("an organization whose stored canonical host cannot be made an origin", () => {
  it("is unaddressed for that reason and not for having no host, and is no failure", async () => {
    startTheNight({ activeName: "Active Shop", activeHost: "localhost" });

    const { status, body } = await runTheNight();

    expect(status).toBe(200);
    expect(body.organizations[1]).toEqual({
      organizationId: ACTIVE,
      status: "unaddressed",
      reason: "origin-unusable",
    });
    expect(body.organizations[3]).toMatchObject({ reason: "no-origin" });
    expect(seenWorldOf(ACTIVE).store.heldRounds()).toEqual([]);
  });
});
