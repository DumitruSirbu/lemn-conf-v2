import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createCustomerMailSender } from "@/lib/server/mail/create-customer-mail-sender";
import {
  createMailSender,
  FAKE_SENDER_WARNING,
} from "@/lib/server/mail/create-mail-sender";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import {
  createGmailCustomerMailSender,
  createGmailMailSender,
} from "@/lib/server/mail/gmail-mail-sender";
import {
  readMailConfiguration,
  type MailEnvironment,
} from "@/lib/server/mail/mail-configuration";
import type { MailMessage, MailOutcome } from "@/lib/server/mail/mail-sender";
import { MAIL_SENT_CEILING } from "@/lib/server/rate-limit/limit-policy";
import {
  DEPLOYMENT_SHOP_ADDRESSING,
  DEPLOYMENT_MAIL_IDENTITY,
} from "@/lib/server/mail/mail-identity";

import { aHarness, bodyOf } from "../contact/submit-contact-harness";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";

/**
 * M23 W3 S3, adversarial: Lemnaria's mail below the ceiling is the bare sender's, to the last member of what the
 * transport is given (M-1), and a refusal answers a customer exactly as the provider's own spent quota does, whatever
 * status the provider put on it. The transport is the library's `createTransport`, scripted: no case reaches a socket.
 */
const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}));
vi.mock("nodemailer", () => ({ createTransport: createTransportMock }));

const DIGEST_SECRET = "00".repeat(32);
const PROVIDER_ENVIRONMENT: MailEnvironment = {
  GOOGLE_EMAIL: "orders@mail.example.com",
  GOOGLE_APP_PASSWORD: "ZxQ8vK3pWmRt5Yn2",
  LEAD_NOTIFICATION_ADDRESS: "inbox@example.com",
  DIGEST_SECRET,
};
const FIGURE = MAIL_SENT_CEILING.figure;

const sentOptions: unknown[] = [];
const transport = {
  sendMail: vi.fn((options: unknown) => {
    sentOptions.push(options);
    return Promise.resolve({ accepted: ["inbox@example.com"], rejected: [] });
  }),
  close: vi.fn(),
};

function configurationOf() {
  const read = readMailConfiguration(PROVIDER_ENVIRONMENT);
  if (read.status !== "configured") throw new Error("not configured");
  return read.configuration;
}

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  sentOptions.length = 0;
  transport.sendMail.mockClear();
  createTransportMock.mockReset();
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

const shopMessage: fc.Arbitrary<MailMessage> = fc
  .record({
    key: fc.stringMatching(/^[\x21-\x7e]{1,60}$/),
    subject: fc.stringMatching(/^[^\r\n\u2028\u2029\u0085\v\f]{1,60}$/),
    text: fc.string({ minLength: 1, maxLength: 300 }),
    html: fc.option(fc.string({ minLength: 1, maxLength: 300 }), {
      nil: undefined,
    }),
  })
  .map(({ html, ...rest }) => (html === undefined ? rest : { ...rest, html }));

const customerMessage: fc.Arbitrary<CustomerMailMessage> = fc
  .tuple(
    shopMessage,
    fc.constantFrom("ana@example.test", "i.ionescu+x@mail.example.org"),
  )
  .map(([message, recipient]) => ({ ...message, recipient }));

describe("what the transport is given (M-1), through the factory and bare", () => {
  it("is the same options for the shop's sender, member for member, over arbitrary sendable messages", async () => {
    await fc.assert(
      fc.asyncProperty(shopMessage, async (message) => {
        sentOptions.length = 0;
        const creation = createMailSender(
          PROVIDER_ENVIRONMENT,
          DEPLOYMENT_SHOP_ADDRESSING,
        );
        if (creation.kind !== "sender") throw new Error("expected a sender");
        const wrapped = await creation.sender.send(message);
        const bare = await createGmailMailSender(
          configurationOf(),
          DEPLOYMENT_SHOP_ADDRESSING,
        ).send(message);

        expect(wrapped).toEqual(bare);
        expect(sentOptions).toHaveLength(2);
        expect(sentOptions[0]).toEqual(sentOptions[1]);
      }),
      { seed: 23_030_331, numRuns: 60 },
    );
  });

  it("is the same options for the customer sender, and the same audience", async () => {
    await fc.assert(
      fc.asyncProperty(customerMessage, async (message) => {
        sentOptions.length = 0;
        const creation = createCustomerMailSender(
          PROVIDER_ENVIRONMENT,
          DEPLOYMENT_MAIL_IDENTITY,
        );
        if (creation.kind !== "sender") throw new Error("expected a sender");
        const bareSender = createGmailCustomerMailSender(
          configurationOf(),
          DEPLOYMENT_MAIL_IDENTITY,
        );
        const wrapped = await creation.sender.send(message);
        const bare = await bareSender.send(message);

        expect(creation.sender.audience).toBe(bareSender.audience);
        expect(wrapped).toEqual(bare);
        expect(sentOptions).toHaveLength(2);
        expect(sentOptions[0]).toEqual(sentOptions[1]);
      }),
      { seed: 23_030_332, numRuns: 60 },
    );
  });

  it.each([
    ["a key with a space", { key: "no space", subject: "s", text: "t" }],
    ["a subject with a line break", { key: "k", subject: "a\nb", text: "t" }],
    ["an empty text", { key: "k", subject: "s", text: "" }],
    [
      "a customer's recipient on the shop's path",
      { key: "k", subject: "s", text: "t", recipient: "x@example.test" },
    ],
  ])(
    "refuses %s unsent exactly as the bare shop sender does, and reaches the transport as little",
    async (_label, message) => {
      const creation = createMailSender(
        PROVIDER_ENVIRONMENT,
        DEPLOYMENT_SHOP_ADDRESSING,
      );
      if (creation.kind !== "sender") throw new Error("expected a sender");
      const bareSender = createGmailMailSender(
        configurationOf(),
        DEPLOYMENT_SHOP_ADDRESSING,
      );

      const wrapped = await creation.sender.send(message);
      const bare = await bareSender.send(message);

      expect(wrapped).toEqual(bare);
      expect(wrapped).toEqual({ ok: false, kind: "refused" });
      expect(sentOptions).toEqual([]);
    },
  );

  it("writes no line beside the sender's own when the ceiling lets a mail through", async () => {
    const warn = vi.spyOn(console, "warn");
    const error = vi.spyOn(console, "error");
    const creation = createMailSender(
      PROVIDER_ENVIRONMENT,
      DEPLOYMENT_SHOP_ADDRESSING,
    );
    if (creation.kind !== "sender") throw new Error("expected a sender");

    await creation.sender.send({ key: "k", subject: "s", text: "t" });

    expect([...warn.mock.calls, ...error.mock.calls]).toEqual([]);
    expect(FAKE_SENDER_WARNING).toBeDefined();
  });
});

describe("a refused notice answers as the provider's spent quota does, with the status the provider put on it", () => {
  const PROVIDER_QUOTA: MailOutcome = {
    ok: false,
    kind: "quota-spent",
    status: 452,
  };

  async function submitThrough(
    outcomes: readonly MailOutcome[],
    senderOf: "factory" | "scripted",
  ) {
    const error = vi.spyOn(console, "error");
    const warn = vi.spyOn(console, "warn");
    const harness = aHarness({
      outcomes,
      ...(senderOf === "factory"
        ? {
            createSender: () =>
              createMailSender(
                PROVIDER_ENVIRONMENT,
                DEPLOYMENT_SHOP_ADDRESSING,
              ),
          }
        : {}),
    });
    const answer = await harness.submit(bodyOf());
    const lines = [...warn.mock.calls, ...error.mock.calls].filter(
      (call) => call[0] !== "[platform-ceiling]",
    );
    return {
      status: answer.status,
      retryAfter: answer.headers.get("retry-after"),
      body: (await answer.json()) as unknown,
      stored: harness.store
        .heldSubmissions()
        .map(({ notifiedAt }) => notifiedAt),
      lines,
    };
  }

  it("equals the answer and the stored state, and the log line is the same but for the reference and the provider's own status, which a refusal given before any request cannot carry", async () => {
    const throughTheProvider = await submitThrough(
      [PROVIDER_QUOTA],
      "scripted",
    );
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const creation = createMailSender(
      PROVIDER_ENVIRONMENT,
      DEPLOYMENT_SHOP_ADDRESSING,
    );
    if (creation.kind !== "sender") throw new Error("expected a sender");
    for (let sent = 0; sent < FIGURE; sent += 1) {
      await creation.sender.send({
        key: `k/${String(sent)}`,
        subject: "s",
        text: "t",
      });
    }
    sentOptions.length = 0;

    const throughTheCeiling = await submitThrough([], "factory");

    expect(throughTheCeiling.status).toBe(throughTheProvider.status);
    expect(throughTheCeiling.retryAfter).toBe(throughTheProvider.retryAfter);
    expect(throughTheCeiling.body).toEqual(throughTheProvider.body);
    expect(throughTheCeiling.stored).toEqual(throughTheProvider.stored);
    expect(sentOptions).toEqual([]);
    const comparable = (lines: readonly unknown[][]) =>
      JSON.stringify(lines)
        .replace(/"reference":"[^"]*"/g, '"reference":"-"')
        .replace(/"providerStatus":\d+,/g, "");
    expect(comparable(throughTheCeiling.lines)).toBe(
      comparable(throughTheProvider.lines),
    );
    expect(JSON.stringify(throughTheProvider.lines)).toContain(
      '"providerStatus":452',
    );
    expect(JSON.stringify(throughTheCeiling.lines)).not.toContain(
      "providerStatus",
    );
  });
});
