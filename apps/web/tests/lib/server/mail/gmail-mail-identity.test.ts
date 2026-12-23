import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  buildGmailCustomerMessage,
  buildGmailMessage,
  createGmailCustomerMailSender,
  createGmailMailSender,
  UnusableMailIdentityError,
  UnusableRecipientError,
} from "@/lib/server/mail/gmail-mail-sender";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import {
  DEPLOYMENT_MAIL_IDENTITY,
  DEPLOYMENT_SHOP_ADDRESSING,
  type DeliverableMailRecipient,
  type MailSenderIdentity,
  type ShopMailAddressing,
} from "@/lib/server/mail/mail-identity";
import { isUsableMailDisplayName } from "@/mail/usable-mail-display-name";
import {
  MAIL_REFUSED_UNSENT,
  type MailMessage,
} from "@/lib/server/mail/mail-sender";

import {
  ALLOWED_HEADER_NAMES,
  composeRaw,
  type RawMessage,
} from "./qa-8n-compose-support";
import {
  forbidFetch,
  forbidNetwork,
  NOT_ONE_PLAIN_MAILBOX,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";
import { transportsAnswering } from "./qa-8j-support";

const SENDER = "Orders.Desk@Mail.Example.COM";
// The library lower-cases the domain of every address it writes, in the headers and in the envelope.
const SENDER_AS_COMPOSED = "Orders.Desk@mail.example.com";
const INBOX = "Shop.Inbox@Bücher.Example";
const CONFIGURATION: MailConfiguration = {
  senderAddress: SENDER,
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: INBOX,
};
const ORGANIZATION_ADDRESS = "Acme.Desk@Acme.Example";
const ORGANIZATION_ADDRESS_AS_WRITTEN = "Acme.Desk@acme.example";
const CUSTOMER = "Kunde@Bücher.Example";
const CUSTOMER_AS_WRITTEN = "Kunde@xn--bcher-kva.example";

const SHOP_MESSAGE: MailMessage = {
  key: "lead-notification/req-1",
  subject: "Cerere din configurator LM-ABCD2345",
  text: "Nume: Test\n",
};
const CUSTOMER_MESSAGE: CustomerMailMessage = {
  key: "account/verify/req-9",
  recipient: CUSTOMER,
  subject: "Bestätigen Sie die Adresse",
  text: "Deschide linkul.\n",
};

const ACCEPTED = { accepted: [], rejected: [] };
const HEADERS_WITH_REPLY_TO = [...ALLOWED_HEADER_NAMES, "reply-to"];

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
});
afterEach(() => {
  releaseFetch();
  releaseNetwork();
});

function organization(
  displayName: string,
  replyTo?: string,
): MailSenderIdentity {
  return replyTo === undefined
    ? { kind: "organization", displayName }
    : { kind: "organization", displayName, replyTo };
}

function ownInbox(
  identity: MailSenderIdentity,
): ShopMailAddressing<DeliverableMailRecipient> {
  return {
    recipient: { kind: "address", address: ORGANIZATION_ADDRESS },
    identity,
  };
}

interface Attempt {
  readonly outcome: unknown;
  readonly transportsMade: number;
  readonly options:
    | ReturnType<typeof transportsAnswering>["sentOptions"][number]
    | undefined;
}

/** Through the adapter's own `send`, with a transport that records what it was given and opens nothing. */
async function sentByShop(
  addressing: ShopMailAddressing<DeliverableMailRecipient>,
): Promise<Attempt> {
  const transports = transportsAnswering(() => ACCEPTED);
  const sender = createGmailMailSender(
    CONFIGURATION,
    addressing,
    transports.make,
  );
  const outcome = await sender.send(SHOP_MESSAGE);
  return {
    outcome,
    transportsMade: transports.made(),
    options: transports.sentOptions[0],
  };
}

async function sentToCustomer(identity: MailSenderIdentity): Promise<Attempt> {
  const transports = transportsAnswering(() => ACCEPTED);
  const sender = createGmailCustomerMailSender(
    CONFIGURATION,
    identity,
    transports.make,
  );
  const outcome = await sender.send(CUSTOMER_MESSAGE);
  return {
    outcome,
    transportsMade: transports.made(),
    options: transports.sentOptions[0],
  };
}

const PATHS = [
  [
    "the shop's adapter",
    (identity: MailSenderIdentity) => sentByShop(ownInbox(identity)),
    ORGANIZATION_ADDRESS_AS_WRITTEN,
  ],
  ["the customer adapter", sentToCustomer, CUSTOMER_AS_WRITTEN],
] as const;

describe("the deployment identity", () => {
  it("leaves the shop's options as they were, with no replyTo key", async () => {
    const { options } = await sentByShop(DEPLOYMENT_SHOP_ADDRESSING);

    expect(options).toStrictEqual({
      from: SENDER,
      to: INBOX,
      subject: SHOP_MESSAGE.subject,
      text: SHOP_MESSAGE.text,
      messageId:
        "<c0ab8998712d89f968586d58ae100939c8f3829dd94bdf85d297816298a65bd4@mail.example.com>",
    });
    expect("replyTo" in (options ?? {})).toBe(false);
  });

  it("leaves the customer's options as they were, with no replyTo key", async () => {
    const { options } = await sentToCustomer(DEPLOYMENT_MAIL_IDENTITY);

    expect(options).toStrictEqual({
      from: SENDER,
      to: CUSTOMER_AS_WRITTEN,
      subject: CUSTOMER_MESSAGE.subject,
      text: CUSTOMER_MESSAGE.text,
      messageId:
        "<2a484cfb7f94d60f4d97c086e0137a936a3d494971b4662e1318434b324d6526@mail.example.com>",
    });
    expect("replyTo" in (options ?? {})).toBe(false);
  });
});

describe.each(PATHS)(
  "an organization's identity through %s",
  (_path, send, recipientOnTheWire) => {
    it("hands the library the name and the sender's address as an object, and the Reply-To as a plain mailbox", async () => {
      const { options } = await send(
        organization("Acme, <Mobila> SRL", "Acme.Desk@Acme.Example"),
      );

      expect(options?.from).toStrictEqual({
        name: "Acme, <Mobila> SRL",
        address: SENDER,
      });
      expect(options?.replyTo).toBe("Acme.Desk@acme.example");
      expect(options?.to).toBe(recipientOnTheWire);
      expect(Object.keys(options ?? {})).toEqual([
        "from",
        "to",
        "subject",
        "text",
        "messageId",
        "replyTo",
      ]);
    });

    it("writes no replyTo key when the organization has no address to reply to", async () => {
      const { options } = await send(organization("Acme"));

      expect(options?.from).toStrictEqual({ name: "Acme", address: SENDER });
      expect("replyTo" in (options ?? {})).toBe(false);
    });

    it.each(["a@b.md, c@d.md", "a@b.md\n", "", ...NOT_ONE_PLAIN_MAILBOX])(
      "refuses to send, and builds no transport, when the Reply-To is %j",
      async (replyTo) => {
        const attempt = await send(organization("Acme", replyTo));

        expect(attempt.outcome).toBe(MAIL_REFUSED_UNSENT);
        expect(attempt.transportsMade).toBe(0);
      },
    );

    it.each([
      "a\r\nBcc: v@x.md",
      "\u202eevil",
      "a\u2028b",
      "a\u200bb",
      "",
      "  ",
    ])(
      "refuses to send, and builds no transport, when the display name is %j",
      async (displayName) => {
        const attempt = await send(organization(displayName, "a@b.md"));

        expect(attempt.outcome).toBe(MAIL_REFUSED_UNSENT);
        expect(attempt.transportsMade).toBe(0);
      },
    );
  },
);

describe("an organization's address as the shop's recipient", () => {
  it("is the one recipient, and the configured inbox is not consulted", async () => {
    const { options } = await sentByShop(ownInbox(DEPLOYMENT_MAIL_IDENTITY));

    expect(options?.to).toBe(ORGANIZATION_ADDRESS_AS_WRITTEN);
    expect(JSON.stringify(options)).not.toContain("Bücher");
  });

  it.each(["", ...NOT_ONE_PLAIN_MAILBOX])(
    "refuses to send, and builds no transport, when the address is %j",
    async (address) => {
      const attempt = await sentByShop({
        recipient: { kind: "address", address },
        identity: DEPLOYMENT_MAIL_IDENTITY,
      });

      expect(attempt.outcome).toBe(MAIL_REFUSED_UNSENT);
      expect(attempt.transportsMade).toBe(0);
      expect(() =>
        buildGmailMessage(SHOP_MESSAGE, CONFIGURATION, {
          recipient: { kind: "address", address },
          identity: DEPLOYMENT_MAIL_IDENTITY,
        }),
      ).toThrow(UnusableRecipientError);
    },
  );

  it("cannot be `none`: a recipient with no mailbox has no adapter", () => {
    const addressing: ShopMailAddressing<DeliverableMailRecipient> = {
      // @ts-expect-error -- the adapter's recipient type leaves `none` out, so a mis-wired caller does not compile
      recipient: { kind: "none" },
      identity: DEPLOYMENT_MAIL_IDENTITY,
    };

    expect(addressing.identity).toBe(DEPLOYMENT_MAIL_IDENTITY);
  });
});

describe("the identity's errors", () => {
  it("name the part and never the value", () => {
    const secretName = "Nume\u202eSecret";
    const secretReplyTo = "secret.reply@to@example.com";

    const nameError = thrownBy(() =>
      buildGmailMessage(
        SHOP_MESSAGE,
        CONFIGURATION,
        ownInbox(organization(secretName)),
      ),
    );
    const replyToError = thrownBy(() =>
      buildGmailCustomerMessage(
        CUSTOMER_MESSAGE,
        CONFIGURATION,
        organization("Acme", secretReplyTo),
      ),
    );

    expect(nameError).toBeInstanceOf(UnusableMailIdentityError);
    expect((nameError as UnusableMailIdentityError).part).toBe("displayName");
    expect(nameError.message).not.toContain("Secret");
    expect((replyToError as UnusableMailIdentityError).part).toBe("replyTo");
    expect(replyToError.message).not.toContain("secret.reply");
  });
});

function thrownBy(action: () => unknown): Error {
  try {
    action();
  } catch (thrown) {
    return thrown as Error;
  }
  throw new Error("expected a throw");
}

/** The name as a reader decodes it from the `From` header: unquoted, or its encoded words joined. */
function displayNameOf(from: string, address: string): string {
  const suffix = ` <${address}>`;
  expect(from.endsWith(suffix)).toBe(true);
  const written = from.slice(0, -suffix.length);
  if (written.startsWith('"'))
    return written.slice(1, -1).replace(/\\(.)/g, "$1");
  if (written.startsWith("=?")) return decodedWords(written);
  return written;
}

function decodedWords(written: string): string {
  const words = [...written.matchAll(/=\?UTF-8\?([BQ])\?([^?]*)\?=/gi)];
  expect(words.map((word) => word[0]).join(" ")).toBe(written);
  return words
    .map(([, encoding, payload]) =>
      encoding?.toUpperCase() === "B"
        ? Buffer.from(payload ?? "", "base64").toString("utf8")
        : decodedQuotedPrintableWord(payload ?? ""),
    )
    .join("");
}

function decodedQuotedPrintableWord(payload: string): string {
  const bytes: number[] = [];
  const text = payload.replace(/_/g, " ");
  for (let index = 0; index < text.length; index += 1) {
    const hex = text.slice(index + 1, index + 3);
    if (text.charAt(index) === "=" && /^[0-9A-F]{2}$/i.test(hex)) {
      bytes.push(Number.parseInt(hex, 16));
      index += 2;
    } else {
      bytes.push(text.charCodeAt(index));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

const whitespaceFree = (text: string): string =>
  text.replace(/\s+/g, " ").trim();

function expectOneFromOneToAtMostOneReplyTo(
  composed: RawMessage,
  recipient: string,
): void {
  const countOf = (name: string): number =>
    composed.headerNames.filter((header) => header === name).length;
  expect(countOf("from")).toBe(1);
  expect(countOf("to")).toBe(1);
  expect(countOf("reply-to")).toBeLessThanOrEqual(1);
  expect(
    composed.headerNames.filter(
      (name) => !HEADERS_WITH_REPLY_TO.includes(name),
    ),
  ).toEqual([]);
  expect(composed.envelopeRecipients).toEqual([recipient]);
  expect(composed.envelopeSender).toBe(SENDER_AS_COMPOSED);
}

const FIXED_NAMES: readonly (readonly [string, string])[] = [
  ["a plain name", "Acme"],
  ["a comma and angle brackets", "A, B <x@y.z>"],
  ["quotes", '"Q"'],
  ["a backslash", "Acme\\Mobila"],
  ["Cyrillic letters", "Мебель Плюс"],
  ["120 Cyrillic letters", "Д".repeat(120)],
];

describe.each(PATHS)(
  "a display name composed by the library's own composer, through %s",
  (_path, send, recipientOnTheWire) => {
    it.each(FIXED_NAMES)(
      "with %s writes one From, one To, one Reply-To and no other header",
      async (_label, name) => {
        const { options } = await send(organization(name, "a@b.md"));
        if (options === undefined) throw new Error("expected a send");

        const composed = await composeRaw(options);

        expectOneFromOneToAtMostOneReplyTo(composed, recipientOnTheWire);
        expect(
          composed.headerNames.filter((header) => header === "reply-to"),
        ).toHaveLength(1);
        expect(
          displayNameOf(composed.headers.get("from") ?? "", SENDER_AS_COMPOSED),
        ).toBe(name);
      },
    );

    it("writes the Cyrillic name as an encoded word, in one header", async () => {
      const { options } = await send(organization("Мебель Плюс"));

      const composed = await composeRaw(options ?? ({} as never));

      expect(composed.headers.get("from")).toMatch(/^=\?UTF-8\?[BQ]\?/i);
    });
  },
);

describe("any usable display name, composed by the library's own composer", () => {
  const characterUnit = fc.oneof(
    {
      weight: 3,
      arbitrary: fc.constantFrom(...Array.from("\"\\,;:<>@()[]=?_.' -&")),
    },
    {
      weight: 3,
      arbitrary: fc.constantFrom(...Array.from("Мебель Плюсäöüßñçł漢字😀")),
    },
    { weight: 2, arbitrary: fc.constantFrom(...Array.from("abcXYZ019")) },
    {
      weight: 4,
      arbitrary: fc
        .oneof(
          fc.integer({ min: 0x20, max: 0xd7ff }),
          fc.integer({ min: 0xe000, max: 0x10ffff }),
        )
        .map((codePoint) => String.fromCodePoint(codePoint)),
    },
  );
  const anyName = fc.string({
    unit: characterUnit,
    minLength: 0,
    maxLength: 130,
  });

  it("yields one From, one To, at most one Reply-To, no other header and one envelope recipient", async () => {
    const tally = { checked: 0, quotedOrAngled: 0, nonAscii: 0 };

    await fc.assert(
      fc.asyncProperty(
        anyName.filter(isUsableMailDisplayName),
        fc.boolean(),
        async (name, hasReplyTo) => {
          const { options } = await sentByShop(
            ownInbox(
              hasReplyTo
                ? organization(name, "reply@acme.example")
                : organization(name),
            ),
          );
          if (options === undefined)
            throw new Error("a usable name was refused");

          const composed = await composeRaw(options);

          expectOneFromOneToAtMostOneReplyTo(
            composed,
            ORGANIZATION_ADDRESS_AS_WRITTEN,
          );
          expect(composed.headerNames.includes("reply-to")).toBe(hasReplyTo);
          expect(
            whitespaceFree(
              displayNameOf(
                composed.headers.get("from") ?? "",
                SENDER_AS_COMPOSED,
              ),
            ),
          ).toBe(whitespaceFree(name));
          tally.checked += 1;
          if (/["<>,\\]/.test(name)) tally.quotedOrAngled += 1;
          if (/\P{ASCII}/u.test(name)) tally.nonAscii += 1;
        },
      ),
      { numRuns: 250 },
    );

    expect(tally.checked).toBeGreaterThanOrEqual(150);
    expect(tally.quotedOrAngled).toBeGreaterThanOrEqual(40);
    expect(tally.nonAscii).toBeGreaterThanOrEqual(40);
  });

  it("is refused, and no transport is made, once a control, format or separator character is inserted", async () => {
    const refusedCharacter = fc.constantFrom(
      ...Array.from(
        "\u0000\t\n\r\u007f\u0085\u202e\u2066\u200b\ufeff\u00ad\u2028\u2029",
      ),
    );
    await fc.assert(
      fc.asyncProperty(
        anyName.filter(isUsableMailDisplayName),
        refusedCharacter,
        fc.nat(),
        async (name, character, position) => {
          const at = position % (name.length + 1);
          const hostile = `${name.slice(0, at)}${character}${name.slice(at)}`;

          const attempt = await sentByShop(
            ownInbox(organization(hostile, "a@b.md")),
          );

          expect(attempt.outcome).toBe(MAIL_REFUSED_UNSENT);
          expect(attempt.transportsMade).toBe(0);
        },
      ),
      { numRuns: 200 },
    );
  });
});
