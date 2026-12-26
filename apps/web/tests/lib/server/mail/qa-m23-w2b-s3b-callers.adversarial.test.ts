import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prepareAccountMail } from "@/lib/server/account/queue-account-mail";
import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";
import type { MailMessage, MailOutcome } from "@/lib/server/mail/mail-sender";
import { MAIL_REFUSED_BY_PLATFORM_CEILING } from "@/lib/server/mail/platform-mail-ceiling";
import { MAIL_SENT_CEILING } from "@/lib/server/rate-limit/limit-policy";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { freshPlatformCeilingStore } from "../../../support/platform-ceiling-store";
import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";
import { present } from "./qa-m23-w2b-s3a-support";
import {
  createGmailCustomerMailSender as parentCustomerSender,
  createGmailMailSender as parentShopSender,
} from "./qa-m23-w2b-s3a-parent-gmail-mail-sender";

/**
 * M23 W2b S3b, adversarial: Lemnaria's mail at the callers' end, byte for byte against the adapter as it was before
 * W2b (a frozen copy), with the fake flag on and off, and the ceiling's 401st mail. The account path is driven through
 * the caller's own function (`prepareAccountMail`), which is the one caller a test can reach without a request; the
 * contact and digest callers pass the same constant, which `qa-m23-w2b-s3b-census` holds them to by name.
 */
const real = await vi.hoisted(async () => ({
  actual: await vi.importActual<typeof import("nodemailer")>("nodemailer"),
}));

interface Captured {
  readonly raw: string;
  readonly envelope: unknown;
}
const captured: Captured[] = [];

function capturingTransport(): unknown {
  const stream = real.actual.createTransport({
    streamTransport: true,
    buffer: true,
  });
  return {
    sendMail: async (options: never) => {
      const info = (await stream.sendMail(options)) as {
        message: Buffer;
        envelope: { to: string[] };
      };
      captured.push({
        raw: info.message.toString("utf8"),
        envelope: info.envelope,
      });
      return { accepted: [...info.envelope.to], rejected: [] };
    },
    close: () => undefined,
  };
}

vi.mock("nodemailer", async () => {
  const actual =
    await vi.importActual<typeof import("nodemailer")>("nodemailer");
  return {
    ...actual,
    createTransport: (options: { streamTransport?: boolean } = {}) =>
      options.streamTransport === true
        ? actual.createTransport(options as never)
        : capturingTransport(),
  };
});

const CONFIGURATION: MailConfiguration = {
  senderAddress: "Orders.Desk@Mail.Example.COM",
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: "Shop.Inbox@Bücher.Example",
};
const PROVIDER_VARIABLES = {
  GOOGLE_EMAIL: CONFIGURATION.senderAddress,
  GOOGLE_APP_PASSWORD: CONFIGURATION.appPassword,
  LEAD_NOTIFICATION_ADDRESS: CONFIGURATION.notificationAddress,
  DIGEST_SECRET: "00".repeat(32),
  LEMNARIA_PUBLIC_ORIGIN: "https://lemnaria.example",
} as const;
const FAKE_VARIABLES = {
  LEMNARIA_E2E_FAKE_MAIL: "1",
  DIGEST_SECRET: "00".repeat(32),
  LEMNARIA_PUBLIC_ORIGIN: "https://lemnaria.example",
} as const;
const MAIL_VARIABLE_NAMES = [
  "GOOGLE_EMAIL",
  "GOOGLE_APP_PASSWORD",
  "LEAD_NOTIFICATION_ADDRESS",
  "LEMNARIA_E2E_FAKE_MAIL",
  "DIGEST_SECRET",
  "LEMNARIA_PUBLIC_ORIGIN",
] as const;
const FIGURE = MAIL_SENT_CEILING.figure;

const CUSTOMER_MESSAGES: readonly (readonly [string, CustomerMailMessage])[] = [
  [
    "plain text",
    {
      key: "account/verify/req-9",
      recipient: "Kunde@Bücher.Example",
      subject: "Confirmare",
      text: "Deschide linkul.\n",
    },
  ],
  [
    "with html and a Cyrillic subject",
    {
      key: "account/reset/req-3",
      recipient: "ana@example.test",
      subject: "Сброс пароля",
      text: "Откройте ссылку.\n",
      html: "<p>Откройте ссылку.</p>",
    },
  ],
];
const SHOP_MESSAGES: readonly (readonly [string, MailMessage])[] = [
  [
    "plain text",
    { key: "lead/req-1", subject: "Cerere LM-ABCD2345", text: "Nume: Test\n" },
  ],
  [
    "with html",
    { key: "lead/req-2", subject: "Cerere", text: "t\n", html: "<p>t</p>" },
  ],
];

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  freshPlatformCeilingStore();
  captured.length = 0;
  for (const name of MAIL_VARIABLE_NAMES) vi.stubEnv(name, undefined as never);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-23T08:00:00.000Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  releaseFetch();
  releaseNetwork();
});

function stub(variables: Readonly<Record<string, string>>): void {
  for (const [name, value] of Object.entries(variables))
    vi.stubEnv(name, value);
}

function normalised(raw: string): string {
  const boundary = /boundary="([^"]+)"/.exec(raw)?.[1];
  return boundary === undefined ? raw : raw.replaceAll(boundary, "BOUNDARY");
}

/** Lemnaria's account mail: its flags make the identity the deployment's, which is what the frozen adapter wrote. */
async function accountSender() {
  const preparation = await prepareAccountMail(LEMNARIA_ORGANIZATION_ID);
  if (preparation.kind !== "ready")
    throw new Error("expected a ready account mail");
  return preparation.readiness.sender;
}

const parentTransport = () => capturingTransport() as never;

describe("the account path, through its own caller", () => {
  it.each(CUSTOMER_MESSAGES)(
    "writes the same bytes as the adapter before W2b, for %s",
    async (_label, message) => {
      stub(PROVIDER_VARIABLES);

      await (await accountSender()).send(message);
      const now = captured.splice(0);
      await parentCustomerSender(CONFIGURATION, parentTransport).send(message);
      const parent = captured.splice(0);

      expect(now).toHaveLength(1);
      expect(parent).toHaveLength(1);
      expect(normalised(now[0]?.raw ?? "")).toBe(
        normalised(parent[0]?.raw ?? ""),
      );
      expect(now[0]?.envelope).toEqual(parent[0]?.envelope);
      expect(now[0]?.raw).not.toMatch(/^Reply-To:/im);
    },
  );

  it("sends nothing through a transport under the fake flag, and answers as the fake does", async () => {
    stub(FAKE_VARIABLES);

    const outcome = await (
      await accountSender()
    ).send(CUSTOMER_MESSAGES[0]?.[1] as never);

    expect(outcome).toEqual({ ok: true });
    expect(captured).toEqual([]);
  });

  it.each([
    ["the provider", PROVIDER_VARIABLES, 1],
    ["the fake", FAKE_VARIABLES, 0],
  ] as const)(
    "refuses the 401st mail of the day as a spent quota over %s, and the 400 before it were sent",
    async (_label, variables, transportWrites) => {
      stub(variables);
      const sender = await accountSender();
      const message = present(CUSTOMER_MESSAGES[0])[1];
      const outcomes: MailOutcome[] = [];

      for (let sent = 0; sent < FIGURE + 1; sent += 1) {
        outcomes.push(await sender.send(message));
      }

      expect(outcomes.slice(0, FIGURE).every((outcome) => outcome.ok)).toBe(
        true,
      );
      expect(outcomes[FIGURE]).toBe(MAIL_REFUSED_BY_PLATFORM_CEILING);
      expect(captured.length).toBe(transportWrites * FIGURE);
    },
  );

  it("is unavailable, as it was, when the mail variables are missing, and no ceiling hit is spent", async () => {
    stub({ LEMNARIA_PUBLIC_ORIGIN: "https://lemnaria.example" });

    expect(await prepareAccountMail(LEMNARIA_ORGANIZATION_ID)).toEqual({
      kind: "unavailable",
    });
  });
});

describe("the shop's mail, built as the contact and digest callers build it", () => {
  const environment = () => ({ ...process.env });

  it.each(SHOP_MESSAGES)(
    "writes the same bytes as the adapter before W2b, for %s",
    async (_label, message) => {
      stub(PROVIDER_VARIABLES);
      const creation = createMailSender(
        environment(),
        DEPLOYMENT_SHOP_ADDRESSING,
      );
      if (creation.kind !== "sender") throw new Error("expected a sender");

      await creation.sender.send(message);
      const now = captured.splice(0);
      await parentShopSender(CONFIGURATION, parentTransport).send(message);
      const parent = captured.splice(0);

      expect(now).toHaveLength(1);
      expect(normalised(now[0]?.raw ?? "")).toBe(
        normalised(parent[0]?.raw ?? ""),
      );
      expect(now[0]?.envelope).toEqual(parent[0]?.envelope);
    },
  );

  it.each([
    ["the provider", PROVIDER_VARIABLES],
    ["the fake", FAKE_VARIABLES],
  ] as const)(
    "refuses the 401st mail of the day as a spent quota over %s",
    async (_label, variables) => {
      stub(variables);
      const creation = createMailSender(
        environment(),
        DEPLOYMENT_SHOP_ADDRESSING,
      );
      if (creation.kind !== "sender") throw new Error("expected a sender");
      const message = present(SHOP_MESSAGES[0])[1];

      for (let sent = 0; sent < FIGURE; sent += 1) {
        expect((await creation.sender.send(message)).ok).toBe(true);
      }

      expect(await creation.sender.send(message)).toBe(
        MAIL_REFUSED_BY_PLATFORM_CEILING,
      );
    },
  );
});
