import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  prepareAccountMail,
  queueAccountMail,
} from "@/lib/server/account/queue-account-mail";
import {
  createMailSender,
  FAKE_SENDER_WARNING,
} from "@/lib/server/mail/create-mail-sender";
import {
  REFUSING_MAIL_SENDER,
  type MailOutcome,
} from "@/lib/server/mail/mail-sender";
import type { PublicOrigin } from "@/lib/server/public-origin";
import { MAIL_SENT_CEILING } from "@/lib/server/rate-limit/limit-policy";
import {
  runStaffChangeDigest,
  type StaffChangeDigestPorts,
} from "@/lib/server/staff/run-staff-change-digest";
import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";

import { freshAccountWorld } from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { digestPortsOf } from "../../../support/staff-digest-ports";
import {
  currentSeenWorld,
  freshSeenWorld,
  plantSeenKitchen,
} from "../../../support/staff-seen-world";
import { useMailReadyOrganizations } from "../../../support/mail-ready-organizations";
import { ACME, BETA } from "../organization/directory-for-tests";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";

/**
 * M23 W3 S3, adversarial: the three sending paths meet one bucket. Organizations 2 (the digest), 3 and 4 (account mail)
 * spend it in an interleaved order, and what a refusal leaves behind is compared with what the provider's own spent
 * quota leaves behind, the world's state and the lines written included. The inner senders are the factories' fakes.
 */
const fakes = vi.hoisted(() => ({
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

const RUN_AT = new Date("2026-10-20T05:00:00.000Z");
const DIGEST_SECRET = "00".repeat(32);
const ENVIRONMENT = { LEMNARIA_E2E_FAKE_MAIL: "1", DIGEST_SECRET };
const ORIGIN = "https://lemnaria.example" as PublicOrigin;
const FIGURE = MAIL_SENT_CEILING.figure;
const SPENT_QUOTA: MailOutcome = { ok: false, kind: "quota-spent" };

async function spendTheBucket(mails: number): Promise<void> {
  const creation = createMailSender(ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING);
  if (creation.kind !== "sender") throw new Error("expected a sender");
  for (let sent = 0; sent < mails; sent += 1) {
    await creation.sender.send({
      key: `k/${String(sent)}`,
      subject: "s",
      text: "t",
    });
  }
}

function digestPorts(
  createSender: StaffChangeDigestPorts["createSender"],
): StaffChangeDigestPorts {
  return digestPortsOf(
    {
      organizationId: LEMNARIA_ORGANIZATION_ID,
      openStore: () => currentSeenWorld().port,
      now: () => RUN_AT,
      sender: REFUSING_MAIL_SENDER,
    },
    { createSender },
  );
}

async function mailAccount(organization: typeof ACME.id): Promise<void> {
  vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", "1");
  vi.stubEnv("DIGEST_SECRET", DIGEST_SECRET);
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", ORIGIN);
  useMailReadyOrganizations();
  const prepared = await prepareAccountMail(organization);
  if (prepared.kind !== "ready") throw new Error("expected a sender");
  queueAccountMail(prepared.readiness, {
    kind: "password-changed",
    recipient: "ana@example.test",
    locale: "ro",
  });
  for (const task of afterTasks.splice(0)) await task();
}

function deliveredByTheCustomerFakes(): number {
  return fakes.customer.reduce((total, fake) => total + fake.sent.length, 0);
}

function worldOfTheDigest() {
  const { store } = currentSeenWorld();
  return {
    rounds: store.heldRounds().map((round) => round.dayKey),
    entries: store.heldDigestEntries().length,
  };
}

function consoleLines(spies: ReturnType<typeof spiesOnTheConsole>): unknown[] {
  return [
    ...spies.warn.mock.calls,
    ...spies.error.mock.calls,
    ...spies.info.mock.calls,
  ];
}

function spiesOnTheConsole() {
  return {
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
    info: vi.spyOn(console, "info").mockImplementation(() => undefined),
  };
}

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  fakes.customer.length = 0;
  afterTasks.length = 0;
  accountEvents.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(RUN_AT);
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

describe("one bucket, three paths, organizations interleaved", () => {
  it("lets the 399th and 400th mails of the day through to organizations 3 and 4, refuses the digest of organization 2 as the 401st, and refuses organization 3's next as the 402nd", async () => {
    spiesOnTheConsole();
    plantSeenKitchen({ revision: "6", customerName: "Ana Popescu" });
    await spendTheBucket(FIGURE - 2);

    await mailAccount(ACME.id);
    await mailAccount(BETA.id);
    const digest = await runStaffChangeDigest(
      digestPorts(() =>
        createMailSender(ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING),
      ),
    );
    await mailAccount(ACME.id);

    expect(accountEvents).toEqual([
      { organizationId: ACME.id, event: "mail", outcome: "succeeded" },
      { organizationId: BETA.id, event: "mail", outcome: "succeeded" },
      { organizationId: ACME.id, event: "mail", outcome: "unavailable" },
    ]);
    expect(digest).toEqual({
      status: "failed",
      errorCode: "DIGEST_SEND_FAILED",
      mailFailure: "quota-spent",
    });
    expect(deliveredByTheCustomerFakes()).toBe(2);
    expect(afterTasks).toEqual([]);
  });

  it("leaves the digest's world as the provider's own spent quota leaves it, and writes nothing new but the platform's one refusal line", async () => {
    plantSeenKitchen({ revision: "6", customerName: "Ana Popescu" });
    const throughTheProvider = spiesOnTheConsole();
    const providerAnswer = await runStaffChangeDigest(
      digestPorts(() => ({
        kind: "sender",
        sender: { send: () => Promise.resolve(SPENT_QUOTA) },
      })),
    );
    const providerWorld = worldOfTheDigest();
    const providerLines = consoleLines(throughTheProvider);
    vi.restoreAllMocks();
    freshSeenWorld();
    plantSeenKitchen({ revision: "6", customerName: "Ana Popescu" });
    await spendTheBucket(FIGURE);
    const throughTheCeiling = spiesOnTheConsole();

    const ceilingAnswer = await runStaffChangeDigest(
      digestPorts(() =>
        createMailSender(ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING),
      ),
    );

    expect(ceilingAnswer).toEqual(providerAnswer);
    expect(worldOfTheDigest()).toEqual(providerWorld);
    const platformLines = consoleLines(throughTheCeiling).filter(
      (call) => (call as unknown[])[0] === "[platform-ceiling]",
    );
    expect(platformLines).toHaveLength(1);
    const isTheCeilingsOrTheFakesOwn = (call: unknown) =>
      [FAKE_SENDER_WARNING, "[platform-ceiling]"].includes(
        String((call as unknown[])[0]),
      );
    expect(
      consoleLines(throughTheCeiling).filter(
        (call) => !isTheCeilingsOrTheFakesOwn(call),
      ),
    ).toEqual(
      providerLines.filter((call) => !isTheCeilingsOrTheFakesOwn(call)),
    );
  });

  it("sends nothing and marks nothing for a refused account mail, and the day's next mail of another organization is refused too, never queued", async () => {
    spiesOnTheConsole();
    await spendTheBucket(FIGURE);

    await mailAccount(ACME.id);
    await mailAccount(BETA.id);

    expect(accountEvents.map(({ outcome }) => outcome)).toEqual([
      "unavailable",
      "unavailable",
    ]);
    expect(deliveredByTheCustomerFakes()).toBe(0);
    expect(afterTasks).toEqual([]);
  });
});

describe("Lemnaria's mail below the ceiling", () => {
  it("writes no line of the ceiling's, and only the fake's own one warning for the sender it built, for 400 mails of the day", async () => {
    const console_ = spiesOnTheConsole();

    await spendTheBucket(FIGURE);

    const calls = consoleLines(console_).map((call) => (call as unknown[])[0]);
    expect(calls).toEqual([FAKE_SENDER_WARNING]);
  });
});
