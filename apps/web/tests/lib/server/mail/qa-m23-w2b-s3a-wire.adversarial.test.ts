import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCustomerMailSender } from "@/lib/server/mail/create-customer-mail-sender";
import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import {
  createGmailCustomerMailSender,
  createGmailMailSender,
  type MailTransport,
  type MakeMailTransport,
} from "@/lib/server/mail/gmail-mail-sender";
import {
  readMailConfiguration,
  type MailConfiguration,
  type MailEnvironment,
} from "@/lib/server/mail/mail-configuration";
import type { MailMessage, MailOutcome } from "@/lib/server/mail/mail-sender";
import {
  DEPLOYMENT_SHOP_ADDRESSING,
  DEPLOYMENT_MAIL_IDENTITY,
} from "@/lib/server/mail/mail-identity";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";
import {
  createGmailCustomerMailSender as parentCustomerSender,
  createGmailMailSender as parentShopSender,
} from "./qa-m23-w2b-s3a-parent-gmail-mail-sender";
import { present } from "./qa-m23-w2b-s3a-support";

/**
 * M23 W2b S3a, adversarial: Lemnaria's mail, as the library's own composer writes it, byte for byte against the parent
 * commit's adapter (`qa-m23-w2b-s3a-parent-*`, a frozen copy). The Date is pinned and the one random thing in a message,
 * a multipart boundary, is named; every other byte is compared. Nothing opens a socket: the library's stream transport
 * is the only transport, both through the factories (the library is replaced by it) and through the adapters directly.
 */
const real = await vi.hoisted(async () => ({
  actual: await vi.importActual<typeof import("nodemailer")>("nodemailer"),
}));

interface Captured {
  readonly raw: string;
  readonly envelope: unknown;
}
const captured: Captured[] = [];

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

function capturingTransport(): MailTransport {
  const stream = real.actual.createTransport({
    streamTransport: true,
    buffer: true,
  });
  return {
    sendMail: async (options: never) => {
      const info = (await stream.sendMail(options)) as {
        message: Buffer;
        envelope: unknown;
      };
      captured.push({
        raw: info.message.toString("utf8"),
        envelope: info.envelope,
      });
      return { accepted: [], rejected: [] };
    },
    close: () => undefined,
  } as unknown as MailTransport;
}

const SENDER = "Orders.Desk@Mail.Example.COM";
const INBOX = "Shop.Inbox@Bücher.Example";
const CUSTOMER = "Kunde@Bücher.Example";
const ENVIRONMENT: MailEnvironment = {
  GOOGLE_EMAIL: SENDER,
  GOOGLE_APP_PASSWORD: "ZxQ8vK3pWmRt5Yn2",
  LEAD_NOTIFICATION_ADDRESS: INBOX,
  DIGEST_SECRET: "00".repeat(32),
};
const CONFIGURATION: MailConfiguration = {
  senderAddress: SENDER,
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: INBOX,
};
const AN_INSTANT = new Date("2026-12-23T08:00:00.000Z");

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  captured.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AN_INSTANT);
});

afterEach(() => {
  vi.useRealTimers();
  releaseFetch();
  releaseNetwork();
});

/** The message with its multipart boundary named, which is the only thing the library draws at random. */
function normalised({ raw }: Captured): string {
  const boundary = /boundary="([^"]+)"/.exec(raw)?.[1];
  return boundary === undefined ? raw : raw.replaceAll(boundary, "BOUNDARY");
}

interface ShopSender {
  send: (message: MailMessage) => Promise<MailOutcome>;
}
interface CustomerSender {
  send: (message: CustomerMailMessage) => Promise<MailOutcome>;
}

const makeCapturing: MakeMailTransport = () => capturingTransport();

async function throughShop(
  sender: ShopSender,
  message: MailMessage,
): Promise<{ outcome: MailOutcome; sent: Captured | undefined }> {
  captured.length = 0;
  const outcome = await sender.send(message);
  return { outcome, sent: captured[0] };
}

async function throughCustomer(
  sender: CustomerSender,
  message: CustomerMailMessage,
): Promise<{ outcome: MailOutcome; sent: Captured | undefined }> {
  captured.length = 0;
  const outcome = await sender.send(message);
  return { outcome, sent: captured[0] };
}

function expectSameWire(
  now: { outcome: MailOutcome; sent: Captured | undefined },
  parent: { outcome: MailOutcome; sent: Captured | undefined },
): void {
  expect(now.outcome).toEqual(parent.outcome);
  expect(now.sent === undefined).toBe(parent.sent === undefined);
  if (now.sent === undefined || parent.sent === undefined) return;
  expect(normalised(now.sent)).toBe(normalised(parent.sent));
  expect(now.sent.envelope).toEqual(parent.sent.envelope);
}

const SHOP_FIXED: readonly (readonly [string, MailMessage])[] = [
  [
    "plain text",
    {
      key: "lead-notification/req-1",
      subject: "Cerere LM-ABCD2345",
      text: "Nume: Test\nTelefon: +373\n",
    },
  ],
  [
    "with html",
    {
      key: "lead-notification/req-1",
      subject: "Cerere LM-ABCD2345",
      text: "Nume: Test\n",
      html: "<p>Cerere</p>",
    },
  ],
  [
    "a Cyrillic subject and body",
    {
      key: "k/1",
      subject: "Заявка на кухню № 7",
      text: "Имя: Анна\nТелефон: 069\n",
      html: "<p>Анна</p>",
    },
  ],
  [
    "a long subject that folds",
    {
      key: "k/2",
      subject: `Cerere ${"foarte lunga ".repeat(30)}LM-ABCD2345`,
      text: "x\n",
    },
  ],
  [
    "a long unbroken line",
    { key: "k/3", subject: "S", text: `${"x".repeat(3000)}\n` },
  ],
  [
    "mixed line ends and a lone CR",
    { key: "k/4", subject: "S", text: "a\r\nb\rc\nd" },
  ],
  [
    "html with non-ASCII and attribute quotes",
    {
      key: "k/5",
      subject: "S",
      text: "t",
      html: '<p class="a">äöüß — 日本語 😀</p>',
    },
  ],
  ["a dot-led line", { key: "k/6", subject: "S", text: ".\n..\n.x\n" }],
];

const CUSTOMER_FIXED: readonly (readonly [string, CustomerMailMessage])[] = [
  [
    "plain text",
    {
      key: "account/verify/req-9",
      recipient: CUSTOMER,
      subject: "Bestätigen Sie die Adresse",
      text: "Deschide linkul.\n",
    },
  ],
  [
    "with html",
    {
      key: "account/verify/req-9",
      recipient: CUSTOMER,
      subject: "Confirmare",
      text: "t\n",
      html: "<p>Confirmare</p>",
    },
  ],
  [
    "an already ASCII recipient",
    { key: "k/7", recipient: "client@example.test", subject: "S", text: "t" },
  ],
  [
    "an upper-case recipient domain",
    { key: "k/8", recipient: "Ana@Example.TEST", subject: "S", text: "t" },
  ],
];

describe("Lemnaria's shop mail, the adapter now against the adapter at the parent commit", () => {
  it.each(SHOP_FIXED)("is the same bytes for %s", async (_name, message) => {
    const now = await throughShop(
      createGmailMailSender(
        CONFIGURATION,
        DEPLOYMENT_SHOP_ADDRESSING,
        makeCapturing,
      ),
      message,
    );
    const parent = await throughShop(
      parentShopSender(CONFIGURATION, makeCapturing),
      message,
    );

    expect(now.sent).toBeDefined();
    expectSameWire(now, parent);
  });

  it("is the same bytes with no addressing given and with the deployment's given, whichever way it is built", async () => {
    for (const [, message] of SHOP_FIXED) {
      const omitted = await throughShop(
        createGmailMailSender(
          CONFIGURATION,
          DEPLOYMENT_SHOP_ADDRESSING,
          makeCapturing,
        ),
        message,
      );
      const explicit = await throughShop(
        createGmailMailSender(
          CONFIGURATION,
          {
            recipient: { kind: "deployment" },
            identity: { kind: "deployment" },
          },
          makeCapturing,
        ),
        message,
      );

      expectSameWire(explicit, omitted);
    }
  });

  it("is the same bytes for any message the port accepts, and refuses the same ones, over 150 arbitrary messages", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          key: fc.string({ minLength: 1, maxLength: 40 }),
          subject: fc.string({ minLength: 1, maxLength: 120 }),
          text: fc.string({ minLength: 1, maxLength: 400 }),
          html: fc.option(fc.string({ minLength: 1, maxLength: 200 }), {
            nil: undefined,
          }),
        }),
        async ({ html, ...rest }) => {
          const message: MailMessage =
            html === undefined ? rest : { ...rest, html };

          const now = await throughShop(
            createGmailMailSender(
              CONFIGURATION,
              DEPLOYMENT_SHOP_ADDRESSING,
              makeCapturing,
            ),
            message,
          );
          const parent = await throughShop(
            parentShopSender(CONFIGURATION, makeCapturing),
            message,
          );

          expectSameWire(now, parent);
        },
      ),
      { seed: 23_070_301, numRuns: 150 },
    );
  });

  it("writes exactly the headers it always wrote, and no Reply-To", async () => {
    const { sent } = await throughShop(
      createGmailMailSender(
        CONFIGURATION,
        DEPLOYMENT_SHOP_ADDRESSING,
        makeCapturing,
      ),
      present(SHOP_FIXED[1]?.[1]),
    );

    const names = (sent?.raw.split(/\r?\n\r?\n/)[0] ?? "")
      .replace(/\r?\n[ \t]+/g, " ")
      .split(/\r?\n/)
      .map((line) => line.slice(0, line.indexOf(":")).toLowerCase());
    expect(names).toEqual([
      "from",
      "to",
      "subject",
      "message-id",
      "date",
      "mime-version",
      "content-type",
    ]);
    expect(sent?.raw).toMatch(/^From: Orders\.Desk@mail\.example\.com\r\n/);
  });
});

describe("Lemnaria's customer mail, the adapter now against the adapter at the parent commit", () => {
  it.each(CUSTOMER_FIXED)(
    "is the same bytes for %s",
    async (_name, message) => {
      const now = await throughCustomer(
        createGmailCustomerMailSender(
          CONFIGURATION,
          DEPLOYMENT_MAIL_IDENTITY,
          makeCapturing,
        ),
        message,
      );
      const parent = await throughCustomer(
        parentCustomerSender(CONFIGURATION, makeCapturing),
        message,
      );

      expect(now.sent).toBeDefined();
      expectSameWire(now, parent);
      expect(now.sent?.raw).not.toMatch(/^Reply-To:/im);
    },
  );

  it("is the same bytes with the identity omitted and given as the deployment's", async () => {
    for (const [, message] of CUSTOMER_FIXED) {
      const omitted = await throughCustomer(
        createGmailCustomerMailSender(
          CONFIGURATION,
          DEPLOYMENT_MAIL_IDENTITY,
          makeCapturing,
        ),
        message,
      );
      const explicit = await throughCustomer(
        createGmailCustomerMailSender(
          CONFIGURATION,
          {
            kind: "deployment",
          },
          makeCapturing,
        ),
        message,
      );

      expectSameWire(explicit, omitted);
    }
  });

  it("is the same bytes for any message the port accepts, and refuses the same ones, over 150 arbitrary messages", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          key: fc.string({ minLength: 1, maxLength: 40 }),
          recipient: fc.constantFrom(
            "a@b.example",
            "Kunde@Bücher.Example",
            "x+y@Example.TEST",
            "not an address",
            "a@b.md, c@d.md",
          ),
          subject: fc.string({ minLength: 1, maxLength: 120 }),
          text: fc.string({ minLength: 1, maxLength: 400 }),
          html: fc.option(fc.string({ minLength: 1, maxLength: 200 }), {
            nil: undefined,
          }),
        }),
        async ({ html, ...rest }) => {
          const message: CustomerMailMessage =
            html === undefined ? rest : { ...rest, html };

          const now = await throughCustomer(
            createGmailCustomerMailSender(
              CONFIGURATION,
              DEPLOYMENT_MAIL_IDENTITY,
              makeCapturing,
            ),
            message,
          );
          const parent = await throughCustomer(
            parentCustomerSender(CONFIGURATION, makeCapturing),
            message,
          );

          expectSameWire(now, parent);
        },
      ),
      { seed: 23_070_302, numRuns: 150 },
    );
  });
});

describe("Lemnaria's mail through the two factories, against the parent's adapter on the same configuration", () => {
  const configured = readMailConfiguration(ENVIRONMENT);
  if (configured.status !== "configured") throw new Error("not configured");

  it.each(SHOP_FIXED)(
    "is the same bytes for the shop's %s",
    async (_name, message) => {
      const creation = createMailSender(
        ENVIRONMENT,
        DEPLOYMENT_SHOP_ADDRESSING,
      );
      if (creation.kind !== "sender") throw new Error("expected a sender");

      const now = await throughShop(creation.sender, message);
      const parent = await throughShop(
        parentShopSender(configured.configuration, makeCapturing),
        message,
      );

      expect(now.sent).toBeDefined();
      expectSameWire(now, parent);
    },
  );

  it.each(CUSTOMER_FIXED)(
    "is the same bytes for the customer's %s",
    async (_name, message) => {
      const creation = createCustomerMailSender(
        ENVIRONMENT,
        DEPLOYMENT_MAIL_IDENTITY,
      );
      if (creation.kind !== "sender") throw new Error("expected a sender");

      const now = await throughCustomer(creation.sender, message);
      const parent = await throughCustomer(
        parentCustomerSender(configured.configuration, makeCapturing),
        message,
      );

      expect(now.sent).toBeDefined();
      expectSameWire(now, parent);
    },
  );
});

describe("this comparison can see a difference", () => {
  it("tells an organization's identity from Lemnaria's, so equal bytes above mean something", async () => {
    const message = present(SHOP_FIXED[0]?.[1]);
    const organization = await throughShop(
      createGmailMailSender(
        CONFIGURATION,
        {
          recipient: { kind: "deployment" },
          identity: {
            kind: "organization",
            displayName: "Acme",
            replyTo: "a@b.md",
          },
        },
        makeCapturing,
      ),
      message,
    );
    const parent = await throughShop(
      parentShopSender(CONFIGURATION, makeCapturing),
      message,
    );

    expect(normalised(present(organization.sent))).not.toBe(
      normalised(present(parent.sent)),
    );
    expect(organization.sent?.raw).toMatch(/^From: Acme </);
    expect(organization.sent?.raw).toMatch(/\r\nReply-To: a@b\.md\r\n/);
  });
});
