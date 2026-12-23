import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCustomerMailSender } from "@/lib/server/mail/create-customer-mail-sender";
import { createMailSender } from "@/lib/server/mail/create-mail-sender";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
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
  type MailOutcome,
} from "@/lib/server/mail/mail-sender";
import { MAIL_REFUSED_BY_PLATFORM_CEILING } from "@/lib/server/mail/platform-mail-ceiling";
import { MAIL_SENT_CEILING } from "@/lib/server/rate-limit/limit-policy";

import {
  currentPlatformCeilingStore,
  freshPlatformCeilingStore,
} from "../../../support/platform-ceiling-store";
import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";

/**
 * M23 W2b S3b, adversarial: whatever recipient and identity a factory is given, the sender it returns is counted in the
 * platform's one mail bucket at every send, is refused past the day's figure before anything inside it is reached, and
 * never mails the deployment's inbox in place of a recipient it does not know. The adapter's transport is scripted and
 * the fake is the real fake, observed through the instances the factories make.
 */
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
const ENVIRONMENTS = [
  ["the fake", FAKE_ENVIRONMENT],
  ["the provider", PROVIDER_ENVIRONMENT],
] as const;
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
const FIGURE = MAIL_SENT_CEILING.figure;

const ORGANIZATION: MailSenderIdentity = {
  kind: "organization",
  displayName: "Acme",
  replyTo: "desk@acme.example",
};
const HOSTILE_NAME: MailSenderIdentity = {
  kind: "organization",
  displayName: "Acme\r\nBcc: v@x.md",
};

const SHOP_ADDRESSINGS: readonly (readonly [string, ShopMailAddressing])[] = [
  ["the deployment's", DEPLOYMENT_SHOP_ADDRESSING],
  [
    "an organization's own address",
    {
      recipient: { kind: "address", address: "desk@acme.example" },
      identity: ORGANIZATION,
    },
  ],
  [
    "no recipient, with the deployment's identity",
    { recipient: { kind: "none" }, identity: DEPLOYMENT_MAIL_IDENTITY },
  ],
  [
    "no recipient, with an organization's identity",
    { recipient: { kind: "none" }, identity: ORGANIZATION },
  ],
  [
    "an address beside a name the adapter refuses",
    {
      recipient: { kind: "address", address: "desk@acme.example" },
      identity: HOSTILE_NAME,
    },
  ],
  [
    "an address the adapter refuses",
    {
      recipient: { kind: "address", address: "a@b.md, c@d.md" },
      identity: ORGANIZATION,
    },
  ],
];
const CUSTOMER_IDENTITIES: readonly (readonly [string, MailSenderIdentity])[] =
  [
    ["the deployment's", DEPLOYMENT_MAIL_IDENTITY],
    ["an organization's", ORGANIZATION],
    ["a name the adapter refuses", HOSTILE_NAME],
  ];

const transport = {
  sendMail: vi.fn(() =>
    Promise.resolve({ accepted: ["inbox@example.com"], rejected: [] }),
  ),
  close: vi.fn(),
};

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  freshPlatformCeilingStore();
  fakes.shop.length = 0;
  fakes.customer.length = 0;
  createTransportMock.mockReset();
  transport.sendMail.mockClear();
  transport.close.mockClear();
  createTransportMock.mockReturnValue(transport);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-07-15T12:00:00Z"));
});
afterEach(() => {
  releaseFetch();
  releaseNetwork();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Send = (message: never) => Promise<MailOutcome>;

interface Built {
  readonly send: Send;
  readonly message: MailMessage | CustomerMailMessage;
  /** What the inner sender has been given: the fake's records, or the transport's calls. */
  readonly reachedInner: () => number;
}

function shopSender(
  environment: MailEnvironment,
  addressing: ShopMailAddressing,
): Built {
  const creation = createMailSender(environment, addressing);
  if (creation.kind !== "sender") throw new Error("expected a sender");
  return {
    send: creation.sender.send as Send,
    message: SHOP_MESSAGE,
    reachedInner: () =>
      fakes.shop.at(-1)?.sent.length ?? transport.sendMail.mock.calls.length,
  };
}

function customerSender(
  environment: MailEnvironment,
  identity: MailSenderIdentity,
): Built {
  const creation = createCustomerMailSender(environment, identity);
  if (creation.kind !== "sender") throw new Error("expected a sender");
  return {
    send: creation.sender.send as Send,
    message: CUSTOMER_MESSAGE,
    reachedInner: () =>
      fakes.customer.at(-1)?.sent.length ??
      transport.sendMail.mock.calls.length,
  };
}

const EVERY_BUILD: readonly (readonly [string, () => Built])[] =
  ENVIRONMENTS.flatMap(([built, environment]) => [
    ...SHOP_ADDRESSINGS.map(
      ([label, addressing]) =>
        [
          `the shop's sender over ${built}, ${label}`,
          () => shopSender(environment, addressing),
        ] as const,
    ),
    ...CUSTOMER_IDENTITIES.map(
      ([label, identity]) =>
        [
          `the customer sender over ${built}, ${label}`,
          () => customerSender(environment, identity),
        ] as const,
    ),
  ]);

describe.each(EVERY_BUILD)("%s", (_label, build) => {
  it("counts one hit in the platform's mail bucket for each send, whatever becomes of the message", async () => {
    const recordHits = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const { send, message } = build();

    for (let sent = 0; sent < 3; sent += 1) await send(message as never);

    expect(recordHits).toHaveBeenCalledTimes(3);
  });

  it("refuses the 401st mail of the day as a spent quota, and gives the inner sender nothing more", async () => {
    const { send, message, reachedInner } = build();
    for (let sent = 0; sent < FIGURE; sent += 1) await send(message as never);
    const reachedAtTheFigure = reachedInner();

    const outcome = await send(message as never);

    expect(outcome).toBe(MAIL_REFUSED_BY_PLATFORM_CEILING);
    expect(reachedInner()).toBe(reachedAtTheFigure);
  });

  it("is counted in the same bucket as every other sender, whoever it is for", async () => {
    const recordHits = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    await shopSender(PROVIDER_ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING).send(
      SHOP_MESSAGE as never,
    );
    const { send, message } = build();

    await send(message as never);

    const keys = recordHits.mock.calls.map(([buckets]) =>
      buckets.map((bucket) => bucket.key).join("|"),
    );
    expect(new Set(keys).size).toBe(1);
  });

  it("hands back a `send` that works unbound, as every sender's does", async () => {
    const { send, message } = build();

    await expect(send(message as never)).resolves.toBeDefined();
  });
});

describe("a recipient of none", () => {
  const NONE: ShopMailAddressing = {
    recipient: { kind: "none" },
    identity: DEPLOYMENT_MAIL_IDENTITY,
  };

  describe.each(ENVIRONMENTS)("with %s selected", (_label, environment) => {
    it("answers the one refused-unsent value to anything it is handed, and reads nothing of the message", async () => {
      const { send } = shopSender(environment, NONE);
      const unreadable = Object.defineProperty({}, "subject", {
        get: () => {
          throw new Error("the message was read");
        },
      });

      for (const message of [
        SHOP_MESSAGE,
        {},
        null,
        unreadable,
        { key: "k" },
      ]) {
        const outcome = await send(message as never);

        expect(outcome).toStrictEqual(MAIL_REFUSED_UNSENT);
        expect(Object.keys(outcome)).toEqual(["ok", "kind"]);
      }
    });

    it("builds neither the fake nor the adapter, makes no transport, and writes no warning, over many senders and many sends", async () => {
      for (let built = 0; built < 5; built += 1) {
        await shopSender(environment, NONE).send(SHOP_MESSAGE as never);
      }

      expect(fakes.shop).toHaveLength(0);
      expect(createTransportMock).not.toHaveBeenCalled();
      expect(transport.sendMail).not.toHaveBeenCalled();
      expect(console.warn).not.toHaveBeenCalled();
      expect(console.error).not.toHaveBeenCalled();
    });

    it("leaves a deployment sender built afterwards exactly as it would have been", async () => {
      await shopSender(environment, NONE).send(SHOP_MESSAGE as never);
      const deployment = shopSender(environment, DEPLOYMENT_SHOP_ADDRESSING);

      const outcome = await deployment.send(SHOP_MESSAGE as never);

      expect(outcome).toEqual({ ok: true });
      expect(deployment.reachedInner()).toBe(1);
    });
  });

  it.each([
    ["no variable at all", {}],
    ["one variable only", { GOOGLE_EMAIL: "orders@mail.example.com" }],
    [
      "the flag beside a mail variable",
      { LEMNARIA_E2E_FAKE_MAIL: "1", GOOGLE_EMAIL: "orders@mail.example.com" },
    ],
    [
      "a sender address the reader refuses",
      { ...PROVIDER_ENVIRONMENT, GOOGLE_EMAIL: "orders@mail.123" },
    ],
    [
      "an inbox the reader refuses",
      { ...PROVIDER_ENVIRONMENT, LEAD_NOTIFICATION_ADDRESS: "a@b.md, c@d.md" },
    ],
    [
      "a retired variable beside the flag",
      { LEMNARIA_E2E_FAKE_MAIL: "1", RESEND_API_KEY: "x" },
    ],
  ] as const)(
    "still answers unavailable first, as the deployment's does, when the environment has %s",
    (_label, environment) => {
      const withNone = createMailSender(environment, NONE);
      const withDeployment = createMailSender(
        environment,
        DEPLOYMENT_SHOP_ADDRESSING,
      );

      expect(withDeployment.kind).toBe("unavailable");
      expect(withNone).toEqual(withDeployment);
      expect(console.warn).not.toHaveBeenCalled();
      expect(createTransportMock).not.toHaveBeenCalled();
    },
  );

  it("is a sender, not unavailable, wherever the deployment's addressing is one", () => {
    for (const [, environment] of ENVIRONMENTS) {
      expect(createMailSender(environment, NONE).kind).toBe(
        createMailSender(environment, DEPLOYMENT_SHOP_ADDRESSING).kind,
      );
    }
  });
});

describe("the fake's warning", () => {
  const SENDER_WARNINGS = 1;

  it("is written once for each fake a factory builds, and never for a recipient of none or for the provider", () => {
    const warnings = () => vi.mocked(console.warn).mock.calls.length;
    const withAddress: ShopMailAddressing = {
      recipient: { kind: "address", address: "desk@acme.example" },
      identity: ORGANIZATION,
    };

    createMailSender(PROVIDER_ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING);
    createMailSender(FAKE_ENVIRONMENT, {
      recipient: { kind: "none" },
      identity: ORGANIZATION,
    });
    expect(warnings()).toBe(0);

    createMailSender(FAKE_ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING);
    expect(warnings()).toBe(SENDER_WARNINGS);
    createMailSender(FAKE_ENVIRONMENT, withAddress);
    expect(warnings()).toBe(2 * SENDER_WARNINGS);
    createCustomerMailSender(FAKE_ENVIRONMENT, ORGANIZATION);
    expect(warnings()).toBe(3 * SENDER_WARNINGS);
    createCustomerMailSender(PROVIDER_ENVIRONMENT, ORGANIZATION);
    expect(warnings()).toBe(3 * SENDER_WARNINGS);
  });

  it("is the same line whoever the fake is for, and names neither an organization, an address nor a name", () => {
    createMailSender(FAKE_ENVIRONMENT, {
      recipient: { kind: "address", address: "desk@acme.example" },
      identity: ORGANIZATION,
    });
    createMailSender(FAKE_ENVIRONMENT, DEPLOYMENT_SHOP_ADDRESSING);

    const lines = vi.mocked(console.warn).mock.calls;
    expect(lines).toHaveLength(2);
    expect(lines[0]).toEqual(lines[1]);
    expect(JSON.stringify(lines)).not.toMatch(/acme|desk@/i);
  });
});

describe("a recipient the factory does not know", () => {
  const TO_THE_DEPLOYMENT_INBOX = "inbox@example.com";

  it.each([
    ["a kind in other letters", { kind: "None" }],
    ["a kind with a space", { kind: "none " }],
    ["an address kind with no address", { kind: "address" }],
    [
      "an address kind with an address that is a list",
      { kind: "address", address: ["x@y.md"] },
    ],
  ] as const)(
    "reaches no mailbox through the adapter, and in particular not the deployment's inbox: %s",
    async (_label, recipient) => {
      const { send } = shopSender(PROVIDER_ENVIRONMENT, {
        recipient,
        identity: DEPLOYMENT_MAIL_IDENTITY,
      } as never);

      const outcome = await send(SHOP_MESSAGE as never);

      expect(outcome).toStrictEqual(MAIL_REFUSED_UNSENT);
      expect(transport.sendMail).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "a kind that is not one of the three",
      { kind: "organization", address: "x@y.md" },
    ],
    ["no kind", { address: "x@y.md" }],
    ["a kind that is a number", { kind: 0, address: "x@y.md" }],
  ] as const)(
    "never falls back to the deployment's inbox, whatever it does with the address beside it: %s",
    async (_label, recipient) => {
      await shopSender(PROVIDER_ENVIRONMENT, {
        recipient,
        identity: DEPLOYMENT_MAIL_IDENTITY,
      } as never).send(SHOP_MESSAGE as never);

      expect(JSON.stringify(transport.sendMail.mock.calls)).not.toContain(
        TO_THE_DEPLOYMENT_INBOX,
      );
    },
  );

  it("sends to the one address a recipient names, whatever else its object carries", async () => {
    const withExtra = {
      recipient: {
        kind: "address",
        address: "desk@acme.example",
        cc: "x@y.md",
        bcc: "v@x.md",
        to: "w@z.md",
      },
      identity: DEPLOYMENT_MAIL_IDENTITY,
    } as never;

    await shopSender(PROVIDER_ENVIRONMENT, withExtra).send(
      SHOP_MESSAGE as never,
    );

    const options = transport.sendMail.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    expect(options[0].to).toBe("desk@acme.example");
    expect(Object.keys(options[0]).sort()).toEqual([
      "from",
      "messageId",
      "subject",
      "text",
      "to",
    ]);
  });

  it("goes to the deployment's inbox only for a recipient of the deployment, and not to an address that object also carries", async () => {
    const deploymentWithAnAddress = {
      recipient: { kind: "deployment", address: "x@y.md" },
      identity: DEPLOYMENT_MAIL_IDENTITY,
    } as never;

    await shopSender(PROVIDER_ENVIRONMENT, deploymentWithAnAddress).send(
      SHOP_MESSAGE as never,
    );

    const options = transport.sendMail.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    expect(options[0].to).toBe(TO_THE_DEPLOYMENT_INBOX);
    expect(JSON.stringify(options[0])).not.toContain("x@y.md");
  });

  it("is `none` whatever else the object carries: nothing is sent to the address beside it", async () => {
    const noneWithAnAddress = {
      recipient: { kind: "none", address: "x@y.md" },
      identity: DEPLOYMENT_MAIL_IDENTITY,
    } as never;

    const outcome = await shopSender(
      PROVIDER_ENVIRONMENT,
      noneWithAnAddress,
    ).send(SHOP_MESSAGE as never);

    expect(outcome).toStrictEqual(MAIL_REFUSED_UNSENT);
    expect(transport.sendMail).not.toHaveBeenCalled();
  });
});

describe("a call that leaves the argument out, at run time", () => {
  it("makes no sender for the shop's factory and none for the customer's that could mail as the deployment", async () => {
    const shop = createMailSender as unknown as (
      environment: MailEnvironment,
    ) => unknown;
    const customer = createCustomerMailSender as unknown as (
      environment: MailEnvironment,
    ) => { kind: string; sender?: { send: Send } };

    expect(() => shop(PROVIDER_ENVIRONMENT)).toThrow(TypeError);
    expect(() => shop(FAKE_ENVIRONMENT)).toThrow(TypeError);
    const creation = customer(PROVIDER_ENVIRONMENT);
    if (creation.kind === "sender") {
      const outcome = await creation.sender?.send(CUSTOMER_MESSAGE as never);
      expect(outcome).toStrictEqual(MAIL_REFUSED_UNSENT);
    }
    expect(transport.sendMail).not.toHaveBeenCalled();
  });
});
