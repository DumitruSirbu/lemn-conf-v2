import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCustomerMailSender } from "@/lib/server/mail/create-customer-mail-sender";
import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import type { MailEnvironment } from "@/lib/server/mail/mail-configuration";
import type { MailMessage, MailOutcome } from "@/lib/server/mail/mail-sender";
import { MAIL_REFUSED_BY_PLATFORM_CEILING } from "@/lib/server/mail/platform-mail-ceiling";
import { MAIL_SENT_CEILING } from "@/lib/server/rate-limit/limit-policy";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";
import {
  DEPLOYMENT_SHOP_ADDRESSING,
  DEPLOYMENT_MAIL_IDENTITY,
} from "@/lib/server/mail/mail-identity";

import { currentPlatformCeilingStore } from "../../../support/platform-ceiling-store";
import {
  forbidFetch,
  forbidNetwork,
  readMailModuleSource,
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
  shop: [] as { readonly sent: readonly unknown[] }[],
  customer: [] as { readonly sent: readonly unknown[] }[],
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

type Send = (message: never) => Promise<MailOutcome>;

interface Built {
  readonly send: Send;
  readonly message: MailMessage | CustomerMailMessage;
  readonly reachedInner: () => number;
  readonly keys: readonly string[];
}

function shopSender(environment: MailEnvironment): Built {
  const creation = createMailSender(environment, DEPLOYMENT_SHOP_ADDRESSING);
  if (creation.kind !== "sender") throw new Error("expected a sender");
  return {
    send: creation.sender.send as Send,
    message: SHOP_MESSAGE,
    reachedInner: () => reached(fakes.shop),
    keys: Reflect.ownKeys(creation.sender).map(String),
  };
}

function customerSender(environment: MailEnvironment): Built {
  const creation = createCustomerMailSender(
    environment,
    DEPLOYMENT_MAIL_IDENTITY,
  );
  if (creation.kind !== "sender") throw new Error("expected a sender");
  return {
    send: creation.sender.send as Send,
    message: CUSTOMER_MESSAGE,
    reachedInner: () => reached(fakes.customer),
    keys: Reflect.ownKeys(creation.sender).map(String),
  };
}

/** How many messages the last fake a factory built has been given, or how many the provider's transport was asked to
 *  send, whichever the case built. */
function reached(
  instances: readonly { readonly sent: readonly unknown[] }[],
): number {
  const last = instances.at(-1);
  return last === undefined
    ? providerTransport.sendMail.mock.calls.length
    : last.sent.length;
}

const providerTransport = {
  sendMail: vi.fn(() =>
    Promise.resolve({ accepted: ["inbox@example.com"], rejected: [] }),
  ),
  close: vi.fn(),
};

const FACTORIES = [
  ["the shop's sender", shopSender, ["send"]],
  ["the customer sender", customerSender, ["audience", "send"]],
] as const;

const BUILDS = [
  ["the fake", FAKE_ENVIRONMENT],
  ["the provider", PROVIDER_ENVIRONMENT],
] as const;

const EVERY_CASE = FACTORIES.flatMap(([factory, build, keys]) =>
  BUILDS.map(
    ([built, environment]) =>
      [factory, built, build, environment, keys] as const,
  ),
);

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  fakes.shop.length = 0;
  fakes.customer.length = 0;
  createTransportMock.mockReset();
  providerTransport.sendMail.mockClear();
  providerTransport.close.mockClear();
  createTransportMock.mockReturnValue(providerTransport);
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

describe.each(EVERY_CASE)(
  "%s over %s (D7: the ceiling sits inside both factories, on whatever they build)",
  (_factory, _built, build, environment, ownKeys) => {
    it("hands back a sender of the same members as before, so nothing that holds it can reach the decorator", () => {
      expect(build(environment).keys).toEqual(ownKeys);
    });

    it("sends below the ceiling as it always did: the message reaches the inner sender and its outcome comes back", async () => {
      const { send, message, reachedInner } = build(environment);

      const outcome = await send(message as never);

      expect(outcome).toEqual({ ok: true });
      expect(reachedInner()).toBe(1);
    });

    it("refuses the 401st mail of a UTC day as a spent quota, and the inner sender has been given 400", async () => {
      const { send, message, reachedInner } = build(environment);
      for (let sent = 0; sent < 400; sent += 1) await send(message as never);

      const outcome = await send(message as never);

      expect(outcome).toBe(MAIL_REFUSED_BY_PLATFORM_CEILING);
      expect(reachedInner()).toBe(400);
    });
  },
);

describe("one bucket for the whole platform, whichever factory built the sender", () => {
  it("counts the shop's mails and the customers' mails together, so the 401st of either is refused", async () => {
    const shop = shopSender(FAKE_ENVIRONMENT);
    const customer = customerSender(FAKE_ENVIRONMENT);
    for (let sent = 0; sent < 200; sent += 1) {
      await shop.send(shop.message as never);
      await customer.send(customer.message as never);
    }

    expect(await customer.send(customer.message as never)).toBe(
      MAIL_REFUSED_BY_PLATFORM_CEILING,
    );
    expect(await shop.send(shop.message as never)).toBe(
      MAIL_REFUSED_BY_PLATFORM_CEILING,
    );
    expect(
      await currentPlatformCeilingStore().totalsOfWindow(
        utcWindowOf(NOON, 1440),
        0,
      ),
    ).toMatchObject({ buckets: 1 });
  });

  it("counts a sender made later in the day in the same bucket as one made earlier", async () => {
    const first = shopSender(FAKE_ENVIRONMENT);
    for (let sent = 0; sent < 400; sent += 1)
      await first.send(SHOP_MESSAGE as never);

    const later = shopSender(FAKE_ENVIRONMENT);

    expect(await later.send(SHOP_MESSAGE as never)).toBe(
      MAIL_REFUSED_BY_PLATFORM_CEILING,
    );
  });
});

describe("the two factories, read as source", () => {
  it.each(["create-mail-sender.ts", "create-customer-mail-sender.ts"])(
    "reads source: %s wraps both what it builds, the fake and the provider, and adds no line of its own",
    (name) => {
      const source = readMailModuleSource(name);

      expect(source.match(/guardedByPlatformMailCeiling\(/g)).toHaveLength(2);
      expect(source.match(/\bconsole\./g)).toEqual(["console."]);
    },
  );

  it("reads source: the ceiling's figure is no business of the factories", () => {
    for (const name of [
      "create-mail-sender.ts",
      "create-customer-mail-sender.ts",
    ]) {
      expect(readMailModuleSource(name)).not.toMatch(
        /MAIL_SENT_CEILING|_FIGURE|\bfigure\b/,
      );
    }
    expect(MAIL_SENT_CEILING.figure).toBe(400);
  });
});
