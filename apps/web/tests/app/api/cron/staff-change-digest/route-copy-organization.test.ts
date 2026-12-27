import type { KitchenChangeStore, OrganizationId } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeMailSender } from "@/lib/server/mail/fake-mail-sender";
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
import { freshAccountWorld } from "../../../../support/account-world";
import { useOrganizationDirectory } from "../../../../support/request-world";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenWorldOf,
} from "../../../../support/staff-seen-world";

const mail = vi.hoisted(() => ({ sender: undefined as unknown }));
/** The organization each `loadEffectiveMessages` call was made for, in order. */
const messagesLoadedFor = vi.hoisted(() => [] as unknown[]);

vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => ({ kind: "sender", sender: mail.sender }),
}));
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
vi.mock("@/lib/server/translations/effective-messages", async () => {
  const messages = (await import("@/messages/ro.json")).default;
  return {
    // The request path's loader: a job never reads the words through it (M18 W7 C1.5).
    loadEffectiveMessages: () =>
      Promise.reject(new Error("the digest used the request path's loader")),
    loadJobMailMessages: (request: { overlayOrganization: unknown }) => {
      messagesLoadedFor.push(request.overlayOrganization);
      return Promise.resolve(messages);
    },
  };
});

const { GET } = await import("@/app/api/cron/staff-change-digest/route");

/**
 * M18 W6b S7, the digest's copy (D9): each organization's digest is written in the words of the organization of the
 * job's own loop, in the directory's order, and the host of the request is never asked.
 */
const CRON_SECRET = "cron-secret-for-the-digest-copy-of-each-organization";
const EVERY_LISTED = [LEMNARIA, ACME, BETA, SUSPENDED];

beforeEach(() => {
  freshAccountWorld();
  freshSeenWorld();
  for (const { id } of EVERY_LISTED.slice(1)) {
    freshSeenWorldOfOrganization(id);
    seedSettings(id, LEMNARIA_SETTINGS);
  }
  mail.sender = createFakeMailSender();
  messagesLoadedFor.length = 0;
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "https://lemnaria.example");
  for (const { id } of EVERY_LISTED) {
    plantSeenKitchenIn(seenWorldOf(id), {
      revision: "6",
      customerName: "Ana Popescu",
    });
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/cron/staff-change-digest: the words of each organization's digest", () => {
  it("are loaded for the organization of each pass of the loop, in the directory's order, and never for a host", async () => {
    const directory = directoryWithFallback();
    const resolved = vi.spyOn(directory, "resolveHost");
    useOrganizationDirectory(directory);

    const answer = await GET(
      new NextRequest(
        "https://deployment.example/api/cron/staff-change-digest",
        {
          headers: { authorization: `Bearer ${CRON_SECRET}`, host: ACME.slug },
        },
      ),
    );

    expect(answer.status).toBe(200);
    expect(messagesLoadedFor).toEqual(EVERY_LISTED.map(({ id }) => id));
    expect(resolved).not.toHaveBeenCalled();
  });
});
