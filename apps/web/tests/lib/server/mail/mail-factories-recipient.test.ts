import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCustomerMailSender } from "@/lib/server/mail/create-customer-mail-sender";
import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import {
  buildGmailCustomerMessage,
  buildGmailMessage,
  createGmailCustomerMailSender,
  createGmailMailSender,
} from "@/lib/server/mail/gmail-mail-sender";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import type { MailEnvironment } from "@/lib/server/mail/mail-configuration";
import {
  DEPLOYMENT_MAIL_IDENTITY,
  DEPLOYMENT_SHOP_ADDRESSING,
  type MailSenderIdentity,
  type ShopMailAddressing,
} from "@/lib/server/mail/mail-identity";
import {
  MAIL_REFUSED_UNSENT,
  type MailMessage,
} from "@/lib/server/mail/mail-sender";
import { MAIL_REFUSED_BY_PLATFORM_CEILING } from "@/lib/server/mail/platform-mail-ceiling";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";

// The factories build the real adapter, whose default transport is the library's `createTransport`: scripted here, so
// no case below reaches a socket. The fake is the real fake, observed through the instances the factories make.
const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}));
vi.mock("nodemailer", () => ({ createTransport: createTransportMock }));

const fakes = vi.hoisted(() => ({
  shop: [] as { readonly addressing: unknown }[],
  customer: [] as { readonly identity: unknown }[],
}));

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

const NOON = new Date("2026-07-15T12:00:00Z");
const DIGEST_SECRET = "00".repeat(32);
const FAKE_ENVIRONMENT: MailEnvironment = {
  LEMNARIA_E2E_FAKE_MAIL: "1",
  DIGEST_SECRET,
};
const PROVIDER_ENVIRONMENT: MailEnvironment = {
  GOOGLE_EMAIL: "orders@mail.example.com",
  GOOGLE_APP_PASSWORD: "ZxQ8vK3pWmRt5Yn2",
  LEAD_NOTIFICATION_ADDRESS: "inbox@example.com",
  DIGEST_SECRET,
};
const CONFIGURATION: MailConfiguration = {
  senderAddress: "orders@mail.example.com",
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: "inbox@example.com",
};
const SHOP_MESSAGE: MailMessage = {
  key: "lead/ref-1",
  subject: "A new request",
  text: "plain text",
};
const CUSTOMER_MESSAGE: CustomerMailMessage = {
  key: "account/confirm-1",
  recipient: "customer@example.test",
  subject: "Confirm your address",
  text: "plain text",
};

const NO_RECIPIENT: ShopMailAddressing = {
  recipient: { kind: "none" },
  identity: DEPLOYMENT_MAIL_IDENTITY,
};
const ORGANIZATION_IDENTITY: MailSenderIdentity = {
  kind: "organization",
  displayName: "Acme",
  replyTo: "desk@acme.example",
};
const ORGANIZATION_ADDRESSING: ShopMailAddressing = {
  recipient: { kind: "address", address: "desk@acme.example" },
  identity: ORGANIZATION_IDENTITY,
};

const transport = {
  sendMail: vi.fn(() => Promise.resolve({ accepted: [], rejected: [] })),
  close: vi.fn(),
};

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  fakes.shop.length = 0;
  fakes.customer.length = 0;
  createTransportMock.mockReset();
  transport.sendMail.mockClear();
  createTransportMock.mockReturnValue(transport);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});
afterEach(() => {
  releaseFetch();
  releaseNetwork();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function shopSenderFor(
  environment: MailEnvironment,
  addressing: ShopMailAddressing,
) {
  const creation = createMailSender(environment, addressing);
  if (creation.kind !== "sender") throw new Error("expected a sender");
  return creation.sender;
}

describe.each([
  ["the fake", FAKE_ENVIRONMENT],
  ["the provider", PROVIDER_ENVIRONMENT],
] as const)("a recipient of none, with %s selected", (_label, environment) => {
  it("answers refused with no status, and builds neither the fake nor the adapter", async () => {
    const sender = shopSenderFor(environment, NO_RECIPIENT);

    const outcome = await sender.send(SHOP_MESSAGE);

    expect(outcome).toStrictEqual(MAIL_REFUSED_UNSENT);
    expect("status" in outcome).toBe(false);
    expect(fakes.shop).toHaveLength(0);
    expect(createTransportMock).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("is still counted in the platform's ceiling: the 401st attempt is refused by it, not by the sender", async () => {
    const sender = shopSenderFor(environment, NO_RECIPIENT);
    for (let attempt = 0; attempt < 400; attempt += 1) {
      expect(await sender.send(SHOP_MESSAGE)).toStrictEqual(
        MAIL_REFUSED_UNSENT,
      );
    }

    expect(await sender.send(SHOP_MESSAGE)).toBe(
      MAIL_REFUSED_BY_PLATFORM_CEILING,
    );
  });

  it("hands back `send` alone, like every other sender", () => {
    expect(Reflect.ownKeys(shopSenderFor(environment, NO_RECIPIENT))).toEqual([
      "send",
    ]);
  });
});

describe("the recipient and the identity a factory is given", () => {
  it("are what the fake it builds records, for the shop and for the customer", () => {
    shopSenderFor(FAKE_ENVIRONMENT, ORGANIZATION_ADDRESSING);
    const creation = createCustomerMailSender(
      FAKE_ENVIRONMENT,
      ORGANIZATION_IDENTITY,
    );

    expect(creation.kind).toBe("sender");
    expect(fakes.shop.map((fake) => fake.addressing)).toEqual([
      ORGANIZATION_ADDRESSING,
    ]);
    expect(fakes.customer.map((fake) => fake.identity)).toEqual([
      ORGANIZATION_IDENTITY,
    ]);
  });

  it("are the deployment's, recorded as such, when a caller passes the deployment's", () => {
    shopSenderFor(FAKE_ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING);
    createCustomerMailSender(FAKE_ENVIRONMENT, DEPLOYMENT_MAIL_IDENTITY);

    expect(fakes.shop[0]?.addressing).toEqual({
      recipient: { kind: "deployment" },
      identity: { kind: "deployment" },
    });
    expect(fakes.customer[0]?.identity).toEqual({ kind: "deployment" });
  });

  it("reach the adapter: an organization's shop mail goes to its own address, from its own name, and not to the deployment's inbox", async () => {
    const sender = shopSenderFor(PROVIDER_ENVIRONMENT, ORGANIZATION_ADDRESSING);

    await sender.send(SHOP_MESSAGE);

    const options = transport.sendMail.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    expect(options[0]).toMatchObject({
      to: "desk@acme.example",
      replyTo: "desk@acme.example",
      from: { name: "Acme", address: "orders@mail.example.com" },
    });
    expect(JSON.stringify(options[0])).not.toContain("inbox@example.com");
  });

  it("reach the adapter on the customer path: the customer's own address, from the organization's name", async () => {
    const creation = createCustomerMailSender(
      PROVIDER_ENVIRONMENT,
      ORGANIZATION_IDENTITY,
    );
    if (creation.kind !== "sender") throw new Error("expected a sender");

    await creation.sender.send(CUSTOMER_MESSAGE);

    const options = transport.sendMail.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    expect(options[0]).toMatchObject({
      to: "customer@example.test",
      from: { name: "Acme" },
    });
  });
});

describe("a call that leaves the recipient or the identity out", () => {
  it("does not compile, at any of the six places that take one", () => {
    // Each directive fails `tsc` if the call ever compiles without its argument.
    const neverCalled = () => {
      // @ts-expect-error -- the shop factory needs the recipient and the identity
      createMailSender(PROVIDER_ENVIRONMENT);
      // @ts-expect-error -- the customer factory needs the identity
      createCustomerMailSender(PROVIDER_ENVIRONMENT);
      // @ts-expect-error -- the shop adapter needs them
      createGmailMailSender(CONFIGURATION);
      // @ts-expect-error -- the customer adapter needs the identity
      createGmailCustomerMailSender(CONFIGURATION);
      // @ts-expect-error -- the shop builder needs them
      buildGmailMessage(SHOP_MESSAGE, CONFIGURATION);
      // @ts-expect-error -- the customer builder needs the identity
      buildGmailCustomerMessage(CUSTOMER_MESSAGE, CONFIGURATION);
    };

    expect(neverCalled).toBeTypeOf("function");
  });

  it("refuses at run time too, with no sender made, when the shop factory is reached without them", () => {
    const withoutAddressing = createMailSender as unknown as (
      environment: MailEnvironment,
    ) => unknown;

    expect(() => withoutAddressing(PROVIDER_ENVIRONMENT)).toThrow(TypeError);
    expect(createTransportMock).not.toHaveBeenCalled();
  });
});
