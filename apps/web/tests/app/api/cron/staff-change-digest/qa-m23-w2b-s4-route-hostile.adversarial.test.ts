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

/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- the point of these cases is a store that rejects with something that is not an Error */
/**
 * M23 W2b S4, attack 6 at the route: a store the real route reaches (the settings store of the identity read, the kitchen
 * change store's claim, listing and record) rejects with a value that cannot be read. The route answers, the organization
 * fails by its step's code and nothing it threw, and the others are sent.
 */
const CRON_SECRET = "cron-secret-for-the-hostile-route-night-0007";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const SENDER = "orders.desk@mail.example.com";
const SECRET = "THROWN-SECRET-MARKER-9921";
const ACTIVE = 3 as OrganizationId;
const OTHER = 4 as OrganizationId;
const LEMNARIA = 2 as OrganizationId;
const ORDER = [LEMNARIA, ACTIVE, OTHER];

const HOSTILE: readonly (readonly [string, () => unknown])[] = [
  ["an Error with a secret", () => new Error(SECRET)],
  [
    "a proxy whose getPrototypeOf throws",
    () =>
      new Proxy(
        {},
        {
          getPrototypeOf: () => {
            throw new Error("getPrototypeOf");
          },
          get: () => {
            throw new Error("get");
          },
        },
      ),
  ],
  [
    "a revoked proxy",
    () => {
      const { proxy, revoke } = Proxy.revocable({}, {});
      revoke();
      return proxy;
    },
  ],
  ["undefined", () => undefined],
  ["null", () => null],
  ["a symbol", () => Symbol(SECRET)],
];

const transport = { sendMail: vi.fn(), close: vi.fn() };
let writtenLines: unknown[][];
let unhandled: unknown[];
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

function directory(): OrganizationDirectory {
  const organizations: FakeOrganization[] = ORDER.map((id) => ({
    id,
    slug: `organization-${String(id)}`,
    kind: "manufacturer",
    displayName: id === LEMNARIA ? "Lemnaria" : `Shop ${String(id)}`,
    status: "active",
    isFallbackForUnmappedHosts: id === LEMNARIA,
  }));
  return new FakeOrganizationDirectory({
    organizations,
    domains: [ACTIVE, OTHER].map((id) => ({
      host: `kitchens.shop-${String(id)}.example`,
      organizationId: id,
      isCanonical: true,
    })),
  });
}

function startTheNight(): void {
  freshAccountWorld();
  freshSeenWorld();
  resetSettingsWorld();
  freshPlatformCeilingStore();
  for (const id of [ACTIVE, OTHER]) {
    freshSeenWorldOfOrganization(id);
    seedSettings(id, {
      locales: ["ro", "ru"],
      defaultLocale: "ro",
      displayName: `Shop ${String(id)}`,
      notificationAddress: `desk.${String(id)}@shop-${String(id)}.example`,
      usesDeploymentNotificationAddress: false,
      usesDeploymentShopPhone: false,
      usesDeploymentOrigin: false,
    });
  }
  for (const id of ORDER) {
    plantSeenKitchenIn(seenWorldOf(id), {
      designId: `kitchenOf${String(id)}`.padEnd(21, "0"),
      revision: "6",
      customerName: `Customer of ${String(id)}`,
    });
  }
  useOrganizationDirectory(directory());
  transport.sendMail.mockReset();
  transport.sendMail.mockResolvedValue({ accepted: ["x"], rejected: [] });
  writtenLines = [];
  vi.spyOn(console, "error").mockImplementation((...line: unknown[]) => {
    writtenLines.push(line);
  });
}

beforeEach(() => {
  process.on("unhandledRejection", onUnhandled);
  unhandled = [];
  forbidFetch();
  forbidNetwork();
  createTransportMock.mockReset();
  createTransportMock.mockReturnValue(transport);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv("DIGEST_SECRET", "00".repeat(32));
  vi.stubEnv("GOOGLE_EMAIL", SENDER);
  vi.stubEnv("GOOGLE_APP_PASSWORD", "ZxQ8vK3pWmRt5Yn2");
  vi.stubEnv("LEAD_NOTIFICATION_ADDRESS", "inbox@inbox-sentinel.example");
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "https://origin-sentinel.example");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(RUN_INSTANT);
  startTheNight();
});

afterEach(() => {
  process.off("unhandledRejection", onUnhandled);
  releaseFetch();
  releaseNetwork();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function runTheNight(): Promise<{
  readonly status: number;
  readonly organizations: readonly {
    organizationId: number;
    status: string;
    errorCode?: string;
  }[];
}> {
  const answer = await GET(
    new NextRequest("https://deployment.example/api/cron/staff-change-digest", {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    }),
  );
  const body = (await answer.json()) as {
    organizations: {
      organizationId: number;
      status: string;
      errorCode?: string;
    }[];
  };
  return { status: answer.status, organizations: body.organizations };
}

const STEPS = [
  {
    step: "the settings read",
    code: "DIGEST_SETTINGS_UNAVAILABLE",
    breakIt: (thrown: () => unknown) =>
      probeSettingsStore(ACTIVE, () => Promise.reject(thrown())),
    mails: 0,
  },
  {
    step: "the claim",
    code: "DIGEST_CLAIM_FAILED",
    breakIt: (thrown: () => unknown) => {
      Object.assign(seenWorldOf(ACTIVE).port, {
        claimDigestDay: () => Promise.reject(thrown()),
      });
    },
    mails: 0,
  },
  {
    step: "the listing",
    code: "DIGEST_LIST_FAILED",
    breakIt: (thrown: () => unknown) => {
      Object.assign(seenWorldOf(ACTIVE).port, {
        listDigestEligible: () => Promise.reject(thrown()),
      });
    },
    mails: 0,
  },
  {
    step: "the record",
    code: "DIGEST_RECORD_FAILED",
    breakIt: (thrown: () => unknown) => {
      Object.assign(seenWorldOf(ACTIVE).port, {
        recordDigested: () => Promise.reject(thrown()),
      });
    },
    mails: 1,
  },
] as const;

describe("a store of the route's night that rejects with a value that cannot be read", () => {
  it.each(
    STEPS.flatMap((step) =>
      HOSTILE.map(([valueName, thrown]) => [step, valueName, thrown] as const),
    ),
  )(
    "%o rejecting with %s: the organization fails by its code, nothing it threw is written, and the others are sent",
    async (step, _valueName, thrown) => {
      step.breakIt(thrown);

      const night = await runTheNight();

      expect(night.status).toBe(503);
      expect(night.organizations).toEqual([
        expect.objectContaining({ organizationId: LEMNARIA, status: "sent" }),
        expect.objectContaining({
          organizationId: ACTIVE,
          status: "failed",
          errorCode: step.code,
        }),
        expect.objectContaining({ organizationId: OTHER, status: "sent" }),
      ]);
      expect(transport.sendMail).toHaveBeenCalledTimes(2 + step.mails);
      expect(JSON.stringify(night)).not.toContain(SECRET);
      expect(JSON.stringify(writtenLines)).not.toContain(SECRET);
      expect(unhandled).toEqual([]);
    },
  );
});
