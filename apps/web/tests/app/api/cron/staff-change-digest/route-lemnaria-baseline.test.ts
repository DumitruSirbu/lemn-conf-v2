import { createHash } from "node:crypto";

import type { KitchenChangeStore, OrganizationId } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import { directoryOfLemnariaAlone } from "../../../../lib/server/organization/directory-for-tests";
import { settingsStoreOfTest } from "../../../../support/organization-settings-world";
import { freshAccountWorld } from "../../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../../support/lemnaria-organization";
import { useOrganizationDirectory } from "../../../../support/request-world";
import {
  freshSeenWorld,
  plantSeenKitchen,
  seenWorldOf,
} from "../../../../support/staff-seen-world";
import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "../../../../lib/server/mail/mail-test-support";

// The baseline: what Lemnaria's own digest hands the mail library on fixed inputs, through the real factory and the real
// adapter with the library scripted. A change to the digest does not edit this file; it is the evidence that Lemnaria's
// mail did not change.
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

const CRON_SECRET = "cron-secret-for-the-digest-baseline-1177";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const SENDER = "Orders.Desk@Mail.Example.COM";
const INBOX = "Shop.Inbox@Bücher.Example";

/** Fixed, because the digest links the kitchen by it and a random one would change the bytes every run. */
const FIXED_DESIGN_ID = "baselineKitchenId0001";
const BASELINE_OPTION_KEYS = [
  "from",
  "to",
  "subject",
  "text",
  "messageId",
  "html",
];
const BASELINE = {
  from: "Orders.Desk@Mail.Example.COM",
  to: "Shop.Inbox@Bücher.Example",
  subject: "cf46b52695ec524f86123ff14c96ff74b86566e27a74ca4f7e8c3ca7b1cb817b",
  messageId:
    "<84adb6edf2b23cc46427fafc7678748e344a41a06ee7d000a9343d27e8d7e353@mail.example.com>",
  text: "57fe3d12fdb464b2b8ebc2b0f1d302d331d5dd31e86890d4c5357f3f698bb253",
  html: "f7e6d5fc79d02353b180ccaadfdf13a28bd25cb56c2fc1993de1d85adbda55ee",
};

const transport = { sendMail: vi.fn(), close: vi.fn() };

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  freshAccountWorld();
  freshSeenWorld();
  useOrganizationDirectory(directoryOfLemnariaAlone());
  createTransportMock.mockReset();
  transport.sendMail.mockReset();
  transport.sendMail.mockResolvedValue({ accepted: [INBOX], rejected: [] });
  createTransportMock.mockReturnValue(transport);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "https://lemnaria.example");
  vi.stubEnv("GOOGLE_EMAIL", SENDER);
  vi.stubEnv("GOOGLE_APP_PASSWORD", "ZxQ8vK3pWmRt5Yn2");
  vi.stubEnv("LEAD_NOTIFICATION_ADDRESS", INBOX);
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

const sha256 = (text: string): string =>
  createHash("sha256").update(text, "utf8").digest("hex");

describe("Lemnaria's digest on the wire", () => {
  it("hands the library exactly the options it always has, on a fixed day and a fixed kitchen", async () => {
    plantSeenKitchen({
      designId: FIXED_DESIGN_ID,
      revision: "6",
      customerName: "Ana Popescu",
    });

    const answer = await GET(
      new NextRequest(
        "https://deployment.example/api/cron/staff-change-digest",
        {
          headers: { authorization: `Bearer ${CRON_SECRET}` },
        },
      ),
    );

    expect(await answer.json()).toEqual({
      status: "done",
      organizations: [
        {
          organizationId: LEMNARIA_ORGANIZATION_ID,
          status: "sent",
          kitchenCount: 1,
        },
      ],
    });
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
    const options = transport.sendMail.mock.calls[0]?.[0] as Record<
      string,
      string
    >;
    expect(Object.keys(options)).toEqual(BASELINE_OPTION_KEYS);
    expect({
      from: options.from,
      to: options.to,
      subject: sha256(options.subject ?? ""),
      messageId: options.messageId,
      text: sha256(options.text ?? ""),
      html: sha256(options.html ?? ""),
    }).toEqual(BASELINE);
  });
});
