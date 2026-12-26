import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  prepareAccountMail,
  queueAccountMail,
} from "@/lib/server/account/queue-account-mail";
import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import type { PublicOrigin } from "@/lib/server/public-origin";
import {
  runStaffChangeDigest,
  type StaffChangeDigestPorts,
} from "@/lib/server/staff/run-staff-change-digest";
import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";
import { REFUSING_MAIL_SENDER } from "@/lib/server/mail/mail-sender";

import { freshAccountWorld } from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { digestPortsOf } from "../../../support/staff-digest-ports";
import {
  currentSeenWorld,
  freshSeenWorld,
  plantSeenKitchen,
} from "../../../support/staff-seen-world";
import { useMailReadyOrganizations } from "../../../support/mail-ready-organizations";
import { ACME } from "../organization/directory-for-tests";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";

// W3-4, on fakes: with the platform's mail bucket full, a mail is refused on each of the three sending paths as the
// provider's own spent quota would be, and none of the three marks, records or queues it. The sender is the factory's
// own, so the ceiling is the one the application builds; the inner sender is the factory's fake, observed through the
// instances it makes.
const fakes = vi.hoisted(() => ({
  shop: [] as { readonly sent: readonly unknown[] }[],
  customer: [] as { readonly sent: readonly unknown[] }[],
}));
const afterTasks = vi.hoisted(() => [] as (() => unknown)[]);
const accountEvents = vi.hoisted(
  () => [] as { organizationId: unknown; event: string; outcome: string }[],
);

vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const actual =
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>();
  return {
    ...actual,
    createFakeMailSender: (
      ...args: Parameters<typeof actual.createFakeMailSender>
    ) => {
      const fake = actual.createFakeMailSender(...args);
      fakes.shop.push(fake);
      return fake;
    },
    createFakeCustomerMailSender: (
      ...args: Parameters<typeof actual.createFakeCustomerMailSender>
    ) => {
      const fake = actual.createFakeCustomerMailSender(...args);
      fakes.customer.push(fake);
      return fake;
    },
  };
});
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    afterTasks.push(task);
  },
}));
vi.mock("@/lib/server/translations/effective-messages", async () => {
  const messages = (await import("@/messages/ro.json")).default;
  return {
    loadEffectiveMessages: () => Promise.resolve(messages),
    loadMailMessages: () => Promise.resolve(messages),
  };
});
vi.mock("@/lib/server/account/account-log", () => ({
  reportAccountEvent: (event: {
    organizationId: unknown;
    event: string;
    outcome: string;
  }) => {
    accountEvents.push(event);
  },
}));

const FIRST_RUN = new Date("2026-10-20T05:00:00.000Z");
const NEXT_DAY_RUN = new Date("2026-10-21T05:00:00.000Z");
const DIGEST_SECRET = "00".repeat(32);
const SENDER_ENVIRONMENT = {
  LEMNARIA_E2E_FAKE_MAIL: "1",
  DIGEST_SECRET,
};
const ORIGIN = "https://lemnaria.example" as PublicOrigin;

/** Fills the platform's mail bucket for the day of the instant: 400 mails through the shop's sender, which another
 *  organization's notices and digests share with everyone's. */
async function spendTheDaysMail(): Promise<void> {
  const creation = createMailSender(
    SENDER_ENVIRONMENT,
    DEPLOYMENT_SHOP_ADDRESSING,
  );
  if (creation.kind !== "sender") throw new Error("expected a sender");
  for (let sent = 0; sent < 400; sent += 1) {
    await creation.sender.send({
      key: `k/${String(sent)}`,
      subject: "s",
      text: "t",
    });
  }
}

function theFakeOfTheLastSenderBuilt(of: "shop" | "customer"): {
  readonly sent: readonly unknown[];
} {
  const fake = fakes[of].at(-1);
  if (fake === undefined) throw new Error("no fake was built");
  return fake;
}

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  fakes.shop.length = 0;
  fakes.customer.length = 0;
  afterTasks.length = 0;
  accountEvents.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(FIRST_RUN);
  freshAccountWorld();
  freshSeenWorld();
});

afterEach(() => {
  releaseFetch();
  releaseNetwork();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the staff change digest past the ceiling (W3-4)", () => {
  function portsOver(runAt: Date): StaffChangeDigestPorts {
    return digestPortsOf(
      {
        organizationId: LEMNARIA_ORGANIZATION_ID,
        openStore: () => currentSeenWorld().port,
        now: () => runAt,
        sender: REFUSING_MAIL_SENDER,
      },
      {
        createSender: (addressing) =>
          createMailSender(SENDER_ENVIRONMENT, addressing),
      },
    );
  }

  it("answers DIGEST_SEND_FAILED, records no entry, keeps the day claimed, and lists the same kitchens the next day", async () => {
    plantSeenKitchen({ revision: "6", customerName: "Ana Popescu" });
    await spendTheDaysMail();

    const refused = await runStaffChangeDigest(portsOver(FIRST_RUN));

    expect(refused).toEqual({
      status: "failed",
      errorCode: "DIGEST_SEND_FAILED",
      mailFailure: "quota-spent",
    });
    expect(theFakeOfTheLastSenderBuilt("shop").sent).toEqual([]);
    expect(currentSeenWorld().store.heldDigestEntries()).toEqual([]);
    expect(
      currentSeenWorld()
        .store.heldRounds()
        .map((round) => round.dayKey),
    ).toEqual(["2026-10-20"]);

    vi.setSystemTime(NEXT_DAY_RUN);
    const nextDay = await runStaffChangeDigest(portsOver(NEXT_DAY_RUN));

    expect(nextDay).toEqual({ status: "sent", kitchenCount: 1 });
    expect(currentSeenWorld().store.heldDigestEntries()).toHaveLength(1);
  });
});

describe("account mail past the ceiling, in another organization (W3-4)", () => {
  function accountMailOrder() {
    return {
      kind: "password-changed",
      recipient: "ana@example.test",
      locale: "ro",
    } as const;
  }

  async function mailAccountOfAcme() {
    vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", "1");
    vi.stubEnv("DIGEST_SECRET", DIGEST_SECRET);
    vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", ORIGIN);
    useMailReadyOrganizations();
    const prepared = await prepareAccountMail(ACME.id);
    if (prepared.kind !== "ready") throw new Error("expected a sender");
    queueAccountMail(prepared.readiness, accountMailOrder());
    expect(afterTasks).toHaveLength(1);
    for (const task of afterTasks.splice(0)) await task();
  }

  it("reports one unavailable mail event for the organization, queues nothing again, and gives the inner sender nothing", async () => {
    await spendTheDaysMail();

    await mailAccountOfAcme();

    expect(accountEvents).toEqual([
      { organizationId: ACME.id, event: "mail", outcome: "unavailable" },
    ]);
    expect(afterTasks).toEqual([]);
    expect(theFakeOfTheLastSenderBuilt("customer").sent).toEqual([]);
  });

  it("sends the mail and reports it succeeded below the ceiling", async () => {
    await mailAccountOfAcme();

    expect(accountEvents).toEqual([
      { organizationId: ACME.id, event: "mail", outcome: "succeeded" },
    ]);
    expect(theFakeOfTheLastSenderBuilt("customer").sent).toHaveLength(1);
  });
});
