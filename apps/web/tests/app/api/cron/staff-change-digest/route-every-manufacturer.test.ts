import { chisinauDayKey } from "@lemnaria/configurator-domain";
import {
  EVERY,
  type KitchenChangeStore,
  type OrganizationId,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createFakeMailSender,
  type FakeMailSender,
} from "@/lib/server/mail/fake-mail-sender";
import { staffChangeDigestKeyOf } from "@/lib/server/mail/staff-change-digest";
import { UNRESOLVED_ORGANIZATION } from "@/lib/server/organization/log-organization";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import {
  ACME,
  BETA,
  LEMNARIA,
  SUSPENDED,
  directoryWithFallback,
} from "../../../../lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  seedSettings,
  settingsStoreOfTest,
} from "../../../../support/organization-settings-world";
import {
  DRIVER_FAILURE_MARKER,
  freshAccountWorld,
} from "../../../../support/account-world";
import { useOrganizationDirectory } from "../../../../support/request-world";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenWorldOf,
} from "../../../../support/staff-seen-world";

const mail = vi.hoisted(() => ({ sender: undefined as unknown }));
const failingClaims = vi.hoisted(() => new Set<number>());
const openedStores = vi.hoisted(() => [] as number[]);

vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => ({ kind: "sender", sender: mail.sender }),
}));
vi.mock("@lemnaria/persistence", async (importOriginal) =>
  (
    await import("../../../../support/fake-job-kitchen-change-stores")
  ).withFakeJobKitchenChangeStores(
    await importOriginal<typeof import("@lemnaria/persistence")>(),
    (organization: OrganizationId): KitchenChangeStore => {
      openedStores.push(organization);
      const port = seenWorldOf(organization).port;
      return {
        ...port,
        claimDigestDay: (dayKey: string) =>
          failingClaims.has(organization)
            ? Promise.reject(new Error("the store is down"))
            : port.claimDigestDay(dayKey),
      };
    },
    (organization: OrganizationId) => settingsStoreOfTest(organization),
  ),
);

const { GET } = await import("@/app/api/cron/staff-change-digest/route");

/**
 * M18 W5 S9: the cron's digest is run for every manufacturer the directory lists, each over its own store, and the
 * route answers each organization's result. The host of the request is never asked: a cron's host is the deployment's.
 */
const CRON_SECRET = "cron-secret-for-the-per-manufacturer-digest-5521";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
/** A suspended manufacturer is listed too: its digest is still sent (plan Q7). */
const EVERY_LISTED = [LEMNARIA, ACME, BETA, SUSPENDED];

let sender: FakeMailSender;

beforeEach(() => {
  freshAccountWorld();
  freshSeenWorld();
  for (const { id } of EVERY_LISTED.slice(1)) {
    freshSeenWorldOfOrganization(id);
    // These nights are about each organization's own store and key, so each one uses the deployment's values as
    // Lemnaria does.
    seedSettings(id, LEMNARIA_SETTINGS);
  }
  sender = createFakeMailSender();
  mail.sender = sender;
  failingClaims.clear();
  openedStores.length = 0;
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "https://lemnaria.example");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(RUN_INSTANT);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function nightRequest(): NextRequest {
  return new NextRequest(
    "https://deployment.example/api/cron/staff-change-digest",
    {
      headers: { authorization: `Bearer ${CRON_SECRET}`, host: ACME.slug },
    },
  );
}

function plantChangedKitchenOf(organization: OrganizationId): void {
  plantSeenKitchenIn(seenWorldOf(organization), {
    revision: "6",
    customerName: "Ana Popescu",
  });
}

describe("GET /api/cron/staff-change-digest: every manufacturer, each under its own store", () => {
  it("sends each listed manufacturer its own digest and answers a result for each, in the directory's order", async () => {
    useOrganizationDirectory(directoryWithFallback());
    for (const { id } of EVERY_LISTED) plantChangedKitchenOf(id);

    const answer = await GET(nightRequest());

    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      status: "done",
      organizations: EVERY_LISTED.map(({ id }) => ({
        organizationId: id,
        status: "sent",
        kitchenCount: 1,
      })),
    });
    expect(sender.sent).toHaveLength(EVERY_LISTED.length);
    for (const { id } of EVERY_LISTED) {
      expect(seenWorldOf(id).store.heldRounds()).toHaveLength(1);
    }
  });

  it("opens each manufacturer's store and names that same manufacturer in the key of the mail it sends from it", async () => {
    useOrganizationDirectory(directoryWithFallback());
    const customerOf = (organization: OrganizationId): string =>
      `Customer of organization ${String(organization)}`;
    for (const { id } of EVERY_LISTED) {
      plantSeenKitchenIn(seenWorldOf(id), {
        revision: "6",
        customerName: customerOf(id),
      });
    }

    await GET(nightRequest());

    expect(openedStores).toEqual(EVERY_LISTED.map(({ id }) => id));
    for (const { id } of EVERY_LISTED) {
      const mailsOfItsCustomer = sender.sent.filter(({ text }) =>
        text.includes(customerOf(id)),
      );
      expect(mailsOfItsCustomer.map(({ key }) => key)).toEqual([
        staffChangeDigestKeyOf(id, chisinauDayKey(RUN_INSTANT.getTime())),
      ]);
    }
  });

  it("asks the directory for manufacturers of every status by name and never resolves the request's host", async () => {
    const directory = directoryWithFallback();
    const listed = vi.spyOn(directory, "listOrganizations");
    const resolved = vi.spyOn(directory, "resolveHost");
    useOrganizationDirectory(directory);
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    await GET(nightRequest());

    expect(listed).toHaveBeenCalledExactlyOnceWith({
      kinds: ["manufacturer"],
      statuses: EVERY,
    });
    expect(resolved).not.toHaveBeenCalled();
  });

  it("answers 503 with each organization's own result when one fails, the others done, and logs only the failure by id", async () => {
    useOrganizationDirectory(directoryWithFallback());
    for (const { id } of EVERY_LISTED) plantChangedKitchenOf(id);
    failingClaims.add(ACME.id);
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const answer = await GET(nightRequest());
    const body = (await answer.json()) as {
      status: string;
      organizations: { organizationId: number; status: string }[];
    };

    expect(answer.status).toBe(503);
    expect(body.status).toBe("failed");
    expect(
      body.organizations.map(({ organizationId, status }) => [
        organizationId,
        status,
      ]),
    ).toEqual([
      [LEMNARIA.id, "sent"],
      [ACME.id, "failed"],
      [BETA.id, "sent"],
      [SUSPENDED.id, "sent"],
    ]);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logged.mock.calls)).toContain(
      `"organizationId":${String(ACME.id)}`,
    );
    expect(JSON.stringify([body, logged.mock.calls])).not.toContain(
      "the store is down",
    );
  });

  it("answers 503, not 200, when the directory lists no manufacturer", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("not asked")),
      listOrganizations: () => Promise.resolve([]),
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const answer = await GET(nightRequest());

    expect(answer.status).toBe(503);
    expect(await answer.json()).toEqual({
      status: "failed",
      errorCode: "DIGEST_NO_MANUFACTURER_LISTED",
      organizations: [],
    });
    expect(sender.sent).toEqual([]);
  });

  it.each([
    ["lists no manufacturer", () => Promise.resolve([])],
    [
      "cannot be asked",
      () => Promise.reject(new Error("the directory is down")),
    ],
  ])(
    "names no organization but UNRESOLVED_ORGANIZATION on the one line it writes when the directory %s",
    async (_case, listOrganizations) => {
      useOrganizationDirectory({
        resolveHost: () => Promise.reject(new Error("not asked")),
        listOrganizations,
      });
      const logged = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);

      await GET(nightRequest());

      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0]?.[1]).toMatchObject({
        organizationId: UNRESOLVED_ORGANIZATION,
        status: "failed",
      });
    },
  );

  it("answers 503, not a bare 500, when the directory cannot be asked at all, and writes no cause", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("not asked")),
      listOrganizations: () => Promise.reject(new Error(DRIVER_FAILURE_MARKER)),
    });
    const logged = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    const answer = await GET(nightRequest());

    expect(answer.status).toBe(503);
    expect(JSON.stringify(await answer.json())).not.toContain(
      DRIVER_FAILURE_MARKER,
    );
    expect(JSON.stringify(logged.mock.calls)).not.toContain(
      DRIVER_FAILURE_MARKER,
    );
  });
});
