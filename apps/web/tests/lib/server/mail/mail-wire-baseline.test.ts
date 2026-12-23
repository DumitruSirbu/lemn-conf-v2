import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCustomerMailSender } from "@/lib/server/mail/create-customer-mail-sender";
import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import { GMAIL_SMTP_HOST } from "@/lib/server/mail/gmail-mail-sender";
import type { MailEnvironment } from "@/lib/server/mail/mail-configuration";
import type { MailMessage } from "@/lib/server/mail/mail-sender";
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

// The baseline: what the deployment's shop and customer mail hand to the library, on fixed inputs, built through the
// two factories and nothing else. A change to the adapters does not edit this file; it is the evidence that the
// options did not change.
const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}));
vi.mock("nodemailer", () => ({ createTransport: createTransportMock }));

// A mixed-case sender and an internationalised inbox: the shop's `from` and `to` go out as configured, and only the
// customer's `to` is written in its ASCII form, so normalising either would show here.
const SENDER = "Orders.Desk@Mail.Example.COM";
const INBOX = "Shop.Inbox@Bücher.Example";
const CUSTOMER = "Kunde@Bücher.Example";
const CUSTOMER_AS_WRITTEN = "Kunde@xn--bcher-kva.example";
const PASSWORD = "ZxQ8vK3pWmRt5Yn2";
const ENVIRONMENT: MailEnvironment = {
  GOOGLE_EMAIL: SENDER,
  GOOGLE_APP_PASSWORD: PASSWORD,
  LEAD_NOTIFICATION_ADDRESS: INBOX,
  DIGEST_SECRET: "00".repeat(32),
};

// SHA-256 of each key, computed once outside the code under test.
const SHOP_KEY_DIGEST =
  "c0ab8998712d89f968586d58ae100939c8f3829dd94bdf85d297816298a65bd4";
const CUSTOMER_KEY_DIGEST =
  "2a484cfb7f94d60f4d97c086e0137a936a3d494971b4662e1318434b324d6526";
const SENDER_DOMAIN = "mail.example.com";

const SHOP_MESSAGE: MailMessage = {
  key: "lead-notification/req-1",
  subject: "Cerere din configurator LM-ABCD2345",
  text: "Nume: Test\nTelefon: +37300000000\n",
};
const CUSTOMER_MESSAGE: CustomerMailMessage = {
  key: "account/verify/req-9",
  recipient: CUSTOMER,
  subject: "Bestätigen Sie die Adresse",
  text: "Deschide linkul.\n",
};
const HTML = "<p>Cerere</p>";

// The host literal is pinned in gmail-mail-sender.test.ts, the one test a scan allows to name it.
const TRANSPORT_OPTIONS = {
  host: GMAIL_SMTP_HOST,
  port: 465,
  secure: true,
  auth: { user: SENDER, pass: PASSWORD },
  pool: false,
  logger: false,
  debug: false,
  disableFileAccess: true,
  disableUrlAccess: true,
  dnsTimeout: 2000,
  connectionTimeout: 4000,
  greetingTimeout: 3000,
  socketTimeout: 6000,
};

const transport = { sendMail: vi.fn(), close: vi.fn() };

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  createTransportMock.mockReset();
  transport.sendMail.mockReset();
  transport.sendMail.mockResolvedValue({ accepted: [], rejected: [] });
  transport.close.mockReset();
  createTransportMock.mockReturnValue(transport);
});
afterEach(() => {
  vi.restoreAllMocks();
  releaseFetch();
  releaseNetwork();
});

async function sentShopOptions(message: MailMessage): Promise<object> {
  const creation = createMailSender(ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING);
  if (creation.kind !== "sender") throw new Error("expected a sender");
  await creation.sender.send(message);
  return onlyOptionsGivenToTheTransport();
}

async function sentCustomerOptions(
  message: CustomerMailMessage,
): Promise<object> {
  const creation = createCustomerMailSender(
    ENVIRONMENT,
    DEPLOYMENT_MAIL_IDENTITY,
  );
  if (creation.kind !== "sender") throw new Error("expected a sender");
  await creation.sender.send(message);
  return onlyOptionsGivenToTheTransport();
}

function onlyOptionsGivenToTheTransport(): object {
  expect(transport.sendMail).toHaveBeenCalledTimes(1);
  return transport.sendMail.mock.calls[0]?.[0] as object;
}

describe("the shop's mail on the wire", () => {
  it("hands the library exactly from, to, subject, text and messageId, as configured", async () => {
    const options = await sentShopOptions(SHOP_MESSAGE);

    expect(options).toStrictEqual({
      from: SENDER,
      to: INBOX,
      subject: SHOP_MESSAGE.subject,
      text: SHOP_MESSAGE.text,
      messageId: `<${SHOP_KEY_DIGEST}@${SENDER_DOMAIN}>`,
    });
    expect(Object.keys(options)).toEqual([
      "from",
      "to",
      "subject",
      "text",
      "messageId",
    ]);
    expect("replyTo" in options).toBe(false);
  });

  it("adds html as the one further option when the message has one", async () => {
    const options = await sentShopOptions({ ...SHOP_MESSAGE, html: HTML });

    expect(options).toStrictEqual({
      from: SENDER,
      to: INBOX,
      subject: SHOP_MESSAGE.subject,
      text: SHOP_MESSAGE.text,
      messageId: `<${SHOP_KEY_DIGEST}@${SENDER_DOMAIN}>`,
      html: HTML,
    });
    expect(Object.keys(options)).toEqual([
      "from",
      "to",
      "subject",
      "text",
      "messageId",
      "html",
    ]);
    expect("replyTo" in options).toBe(false);
  });

  it("makes its transport with the hardened options and the sender's own credentials", async () => {
    await sentShopOptions(SHOP_MESSAGE);

    expect(createTransportMock).toHaveBeenCalledTimes(1);
    expect(createTransportMock.mock.calls[0]?.[0]).toStrictEqual(
      TRANSPORT_OPTIONS,
    );
  });
});

describe("the customer's mail on the wire", () => {
  it("hands the library exactly from, to, subject, text and messageId, the recipient in its ASCII form", async () => {
    const options = await sentCustomerOptions(CUSTOMER_MESSAGE);

    expect(options).toStrictEqual({
      from: SENDER,
      to: CUSTOMER_AS_WRITTEN,
      subject: CUSTOMER_MESSAGE.subject,
      text: CUSTOMER_MESSAGE.text,
      messageId: `<${CUSTOMER_KEY_DIGEST}@${SENDER_DOMAIN}>`,
    });
    expect(Object.keys(options)).toEqual([
      "from",
      "to",
      "subject",
      "text",
      "messageId",
    ]);
    expect("replyTo" in options).toBe(false);
  });

  it("adds html as the one further option when the message has one", async () => {
    const options = await sentCustomerOptions({
      ...CUSTOMER_MESSAGE,
      html: HTML,
    });

    expect(options).toStrictEqual({
      from: SENDER,
      to: CUSTOMER_AS_WRITTEN,
      subject: CUSTOMER_MESSAGE.subject,
      text: CUSTOMER_MESSAGE.text,
      messageId: `<${CUSTOMER_KEY_DIGEST}@${SENDER_DOMAIN}>`,
      html: HTML,
    });
    expect("replyTo" in options).toBe(false);
  });

  it("makes its transport with the hardened options and the sender's own credentials", async () => {
    await sentCustomerOptions(CUSTOMER_MESSAGE);

    expect(createTransportMock).toHaveBeenCalledTimes(1);
    expect(createTransportMock.mock.calls[0]?.[0]).toStrictEqual(
      TRANSPORT_OPTIONS,
    );
  });
});
