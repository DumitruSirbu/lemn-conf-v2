import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import {
  createGmailCustomerMailSender,
  createGmailMailSender,
} from "@/lib/server/mail/gmail-mail-sender";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import type { MailSenderIdentity } from "@/lib/server/mail/mail-identity";
import { isUsableMailDisplayName } from "@/lib/server/mail/mail-identity";
import type { MailMessage, MailOutcome } from "@/lib/server/mail/mail-sender";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";
import {
  capturingMaker,
  countOf,
  headersOf,
  mailboxOf,
  present,
  valueOf,
  withEncodedWordsDecoded,
  type ComposedMessage,
} from "./qa-m23-w2b-s3a-support";

/**
 * M23 W2b S3a, adversarial: what a name, a Reply-To and a recipient typed by a stranger do to a message once the
 * library's own composer has written it. The message is parsed back, and the claim is the plan's (W2b-3): one `From`,
 * one `To`, at most one `Reply-To`, no other header, one envelope recipient, and a name that reads as the name that was
 * given. The library is never trusted as the guard: a value the adapter should refuse must not reach it (no transport
 * is made for it).
 */
const SENDER = "Orders.Desk@Mail.Example.COM";
const SENDER_AS_COMPOSED = "Orders.Desk@mail.example.com";
const CONFIGURATION: MailConfiguration = {
  senderAddress: SENDER,
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: "inbox@example.com",
};
const SHOP_MESSAGE: MailMessage = {
  key: "lead-notification/req-1",
  subject: "Cerere LM-ABCD2345",
  text: "Nume: Test\n",
};
const CUSTOMER_MESSAGE: CustomerMailMessage = {
  key: "account/verify/req-9",
  recipient: "client@example.test",
  subject: "Confirmare",
  text: "Deschide linkul.\n",
};
const ORGANIZATION_INBOX = "Acme.Desk@Acme.Example";
const ORGANIZATION_INBOX_ON_THE_WIRE = "Acme.Desk@acme.example";
const ALLOWED_HEADERS = [
  "content-transfer-encoding",
  "content-type",
  "date",
  "from",
  "message-id",
  "mime-version",
  "reply-to",
  "subject",
  "to",
];
const PLAIN_MAILBOX = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]+@[a-z0-9.-]+$/;

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
});
afterEach(() => {
  releaseFetch();
  releaseNetwork();
});

interface Attempt {
  readonly outcome: MailOutcome;
  readonly composed: ComposedMessage | undefined;
  readonly transportsMade: number;
}

async function viaShop(
  identity: MailSenderIdentity,
  address: string = ORGANIZATION_INBOX,
): Promise<Attempt> {
  const maker = capturingMaker();
  const sender = createGmailMailSender(
    CONFIGURATION,
    {
      recipient: { kind: "address", address },
      identity,
    },
    maker.makeTransport,
  );
  const outcome = await sender.send(SHOP_MESSAGE);
  return {
    outcome,
    composed: maker.composed[0],
    transportsMade: maker.transportsMade(),
  };
}

async function viaCustomer(
  identity: MailSenderIdentity,
  recipient: string = CUSTOMER_MESSAGE.recipient,
): Promise<Attempt> {
  const maker = capturingMaker();
  const sender = createGmailCustomerMailSender(
    CONFIGURATION,
    identity,
    maker.makeTransport,
  );
  const outcome = await sender.send({ ...CUSTOMER_MESSAGE, recipient });
  return {
    outcome,
    composed: maker.composed[0],
    transportsMade: maker.transportsMade(),
  };
}

const organization = (
  displayName: string,
  replyTo?: string,
): MailSenderIdentity =>
  replyTo === undefined
    ? { kind: "organization", displayName }
    : { kind: "organization", displayName, replyTo };

function expectNothingReachedTheLibrary(attempt: Attempt): void {
  expect(attempt.outcome).toEqual({ ok: false, kind: "refused" });
  expect(attempt.transportsMade).toBe(0);
  expect(attempt.composed).toBeUndefined();
}

/** The plan's W2b-3 property, read off the parsed message. */
function expectOneFromOneToAtMostOneReplyTo(
  composed: ComposedMessage,
  { to, hasReplyTo }: { to: string; hasReplyTo: boolean },
): { name: string | undefined } {
  const { headers, longestHeaderLine } = headersOf(composed.raw);
  expect(countOf(headers, "from")).toBe(1);
  expect(countOf(headers, "to")).toBe(1);
  expect(countOf(headers, "reply-to")).toBe(hasReplyTo ? 1 : 0);
  expect(
    headers
      .map(({ name }) => name.toLowerCase())
      .filter((name) => !ALLOWED_HEADERS.includes(name)),
  ).toEqual([]);
  expect(longestHeaderLine).toBeLessThanOrEqual(998);
  const from = mailboxOf(valueOf(headers, "from"));
  expect(from.address).toBe(SENDER_AS_COMPOSED);
  expect(mailboxOf(valueOf(headers, "to")).address).toBe(to);
  expect(mailboxOf(valueOf(headers, "to")).name).toBeUndefined();
  if (hasReplyTo)
    expect(mailboxOf(valueOf(headers, "reply-to")).address).toBe(
      "reply@acme.example",
    );
  expect(composed.envelope.to).toEqual([to]);
  expect(composed.envelope.from).toBe(SENDER_AS_COMPOSED);
  return { name: from.name };
}

const whitespaceFree = (text: string): string =>
  text.replace(/\s+/g, " ").trim();
const looksLikeAnEncodedWord = (text: string): boolean =>
  /=\?[^?\s]+\?[BbQq]\?[^?\s]*\?=/.test(text);
const hasLoneSurrogate = (text: string): boolean =>
  /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(
    text,
  );

describe("a name typed by a stranger, through the shop's mail and the customer's", () => {
  const PATHS = [
    ["the shop's mail", viaShop, ORGANIZATION_INBOX_ON_THE_WIRE],
    ["the customer's mail", viaCustomer, "client@example.test"],
  ] as const;

  const HOSTILE: readonly (readonly [string, string])[] = [
    ["a comma list that looks like two mailboxes", "A, B <x@y.z>"],
    ["an angle-bracketed address", "<ceo@evil.example>"],
    ["a name that is an address", "ceo@evil.example"],
    [
      "a name that ends in an address in angle brackets",
      "Acme <ceo@evil.example>",
    ],
    ["a quote that closes the name early", 'Acme" <ceo@evil.example>, "x'],
    ["a backslash before the closing quote", "Acme\\"],
    ["escaped quotes and backslashes", 'a\\"b\\\\c"d'],
    ["a semicolon and a group", "Group: a@b.md, c@d.md;"],
    ["a comment in parentheses", "Acme (Orders) (nested (x))"],
    ["square brackets and an at sign", "[ceo]@[evil]"],
    ["a colon", "Re: Acme"],
    ["an equals sign run", "=== Acme ==="],
    ["a leading and a trailing space", " Acme "],
    ["two spaces inside", "A  B"],
    ["a dot", "A. B."],
    ["an exclamation and a percent", "100% Acme!"],
    ["Cyrillic", "Мебель Плюс"],
    ["CJK and emoji", "日本語の家具 😀"],
    ["Arabic and Hebrew", "מוצרי עץ نجارة"],
    ["a combining mark after a letter", "Acme\u0301"],
    ["a non-breaking space", "Acme\u00a0Mobila"],
    ["a name of 120 letters", "x".repeat(120)],
    ["a name of 120 quotes", '"'.repeat(120)],
    ["a name of 120 backslashes", "\\".repeat(120)],
    ["a name of 120 Cyrillic letters", "Д".repeat(120)],
    ["a name of 120 emoji", "😀".repeat(120)],
    ["a name of 60 words", "ab ".repeat(60).trim()],
  ];

  describe.each(PATHS)("through %s", (_path, send, recipientOnTheWire) => {
    it.each(HOSTILE)(
      "writes one clean message for %s, the name reading as it was given",
      async (_label, name) => {
        expect(isUsableMailDisplayName(name)).toBe(true);

        const attempt = await send(organization(name, "reply@acme.example"));

        expect(attempt.outcome.ok).toBe(true);
        const { name: written } = expectOneFromOneToAtMostOneReplyTo(
          present(attempt.composed),
          {
            to: recipientOnTheWire,
            hasReplyTo: true,
          },
        );
        expect(whitespaceFree(written ?? "")).toBe(whitespaceFree(name));
      },
    );

    it("keeps the spaces of a name as typed, inside and at the ends", async () => {
      const attempt = await send(organization("  Acme   Mobila  "));

      const { name } = expectOneFromOneToAtMostOneReplyTo(
        present(attempt.composed),
        {
          to: recipientOnTheWire,
          hasReplyTo: false,
        },
      );
      expect(name?.trim()).toBe("Acme   Mobila");
    });
  });

  const BREAKS = [
    ["a carriage return", "\r"],
    ["a line feed", "\n"],
    ["both", "\r\n"],
    ["a next-line", "\u0085"],
    ["a line separator", "\u2028"],
    ["a paragraph separator", "\u2029"],
    ["a vertical tab", "\u000b"],
    ["a form feed", "\u000c"],
    ["the file, group, record and unit separators", "\u001c\u001d\u001e\u001f"],
    ["a NUL", "\u0000"],
    ["a tab", "\t"],
    ["an escape", "\u001b"],
    ["a delete", "\u007f"],
    ["a C1 control", "\u009b"],
    ["a smuggled Bcc after CRLF", "\r\nBcc: v@x.md"],
    ["a smuggled header after a bare CR", "\rReply-To: v@x.md"],
    ["a smuggled body after two breaks", "\r\n\r\nInjected body"],
    ["an SMTP end of data", "\r\n.\r\nRCPT TO:<v@x.md>"],
    ["a right-to-left override", "\u202e"],
    ["a left-to-right mark", "\u200e"],
    ["an isolate", "\u2066"],
    ["a zero-width space", "\u200b"],
    ["a soft hyphen", "\u00ad"],
    ["a byte-order mark", "\ufeff"],
    ["an Arabic letter mark", "\u061c"],
    ["a tag character", "\u{e0041}"],
  ] as const;

  describe.each(PATHS)("a refused character, through %s", (_path, send) => {
    it.each(BREAKS)(
      "refuses a name holding %s, at the start, the middle and the end, and makes no transport",
      async (_label, character) => {
        for (const name of [
          `${character}Acme`,
          `Ac${character}me`,
          `Acme${character}`,
          character,
        ]) {
          expectNothingReachedTheLibrary(
            await send(organization(name, "a@b.md")),
          );
        }
      },
    );
  });

  it("is checked on every name a fast-check search can build from the hostile alphabets: usable names compose cleanly, the rest reach no transport", async () => {
    const piece = fc.oneof(
      {
        weight: 4,
        arbitrary: fc.constantFrom(
          ...Array.from("\"\\,;:<>@()[]=?_.' -&!%*+/{}|~^`#$"),
        ),
      },
      {
        weight: 3,
        arbitrary: fc.constantFrom(...Array.from("Мебель Плюсäöüßñçł漢字😀אب")),
      },
      {
        weight: 3,
        arbitrary: fc.constantFrom(
          "\r",
          "\n",
          "\r\n",
          "\u0085",
          "\u2028",
          "\u2029",
          "\t",
          "\u202e",
          "\u200b",
          "\u00ad",
          "\ufeff",
          "\u0000",
        ),
      },
      {
        weight: 2,
        arbitrary: fc.constantFrom(
          "=?utf-8?B?",
          "?=",
          "=?",
          "Bcc: ",
          "Cc: ",
          "To: ",
          "\r\nBcc: v@x.md",
        ),
      },
      {
        weight: 3,
        arbitrary: fc
          .integer({ min: 0x20, max: 0x10ffff })
          .filter((code) => code < 0xd800 || code > 0xdfff)
          .map((code) => String.fromCodePoint(code)),
      },
    );
    const anyName = fc
      .array(piece, { minLength: 1, maxLength: 40 })
      .map((pieces) => pieces.join(""));
    const tally = { usable: 0, refused: 0 };

    await fc.assert(
      fc.asyncProperty(anyName, fc.boolean(), async (name, onCustomerPath) => {
        const attempt = await (onCustomerPath ? viaCustomer : viaShop)(
          organization(name, "reply@acme.example"),
        );

        if (!isUsableMailDisplayName(name)) {
          tally.refused += 1;
          expectNothingReachedTheLibrary(attempt);
          return;
        }
        tally.usable += 1;
        expect(attempt.outcome.ok).toBe(true);
        expectOneFromOneToAtMostOneReplyTo(present(attempt.composed), {
          to: onCustomerPath
            ? "client@example.test"
            : ORGANIZATION_INBOX_ON_THE_WIRE,
          hasReplyTo: true,
        });
      }),
      { seed: 23_071_301, numRuns: 400 },
    );

    // Ruling D made every private-use code point (about one in eight of the generator's range) refuse a name: 73 of 400.
    expect(tally.usable).toBeGreaterThanOrEqual(50);
    expect(tally.refused).toBeGreaterThanOrEqual(80);
  });
});

describe("an encoded word written out as text in a name", () => {
  const ENCODED_NAMES = [
    [
      "an encoded word that decodes to a smuggled Bcc line",
      "=?utf-8?B?QkNDOiB2QHguY29t?=",
    ],
    [
      "an encoded word that decodes to CR LF and a Bcc line",
      "=?utf-8?Q?a=0D=0ABcc:_v@x.md?=",
    ],
    [
      "an encoded word that decodes to a right-to-left override",
      "=?utf-8?B?4oCuZXZpbA==?=",
    ],
    ["a quoted-printable zero-width space", "=?UTF-8?Q?Acme=E2=80=8B?="],
  ] as const;

  it.each(ENCODED_NAMES)(
    "is refused unsent on both paths, by its shape and without being decoded: %s",
    async (_label, name) => {
      expect(looksLikeAnEncodedWord(name)).toBe(true);
      expect(isUsableMailDisplayName(name)).toBe(false);

      for (const send of [viaShop, viaCustomer]) {
        expectNothingReachedTheLibrary(
          await send(organization(name, "reply@acme.example")),
        );
      }
    },
  );

  it("is not what a name that is only ordinary text decodes to: ordinary names read as they were written, under the same lenient reader", async () => {
    for (const name of [
      "Acme",
      "Мебель Плюс",
      "A, B <x@y.z>",
      "=== Acme ===",
    ]) {
      const attempt = await viaShop(organization(name));
      const { headers } = headersOf(present(attempt.composed).raw);

      expect(mailboxOf(valueOf(headers, "from"), { lenient: true }).name).toBe(
        name,
      );
    }
  });
});

describe("a name the library cannot write as it was given", () => {
  it("is rewritten, silently, when it holds a lone surrogate: the rule does not refuse it, and no database can hold one (documented)", async () => {
    const name = "Acme\ud800Mobila";

    const attempt = await viaShop(organization(name));
    const { headers } = headersOf(present(attempt.composed).raw);
    const shown = mailboxOf(valueOf(headers, "from")).name;

    expect(hasLoneSurrogate(name)).toBe(true);
    expect(isUsableMailDisplayName(name)).toBe(true);
    expect(attempt.outcome.ok).toBe(true);
    expect(shown).toBe("Acme\ufffdMobila");
  });

  it("is written within the line limit at the table's 120 characters, and past it at 2,000, which only a name the table refuses reaches (documented)", async () => {
    const atTheTableBound = await viaShop(organization("x".repeat(120)));
    const pastIt = await viaShop(organization("x".repeat(2000)));

    expect(
      headersOf(present(atTheTableBound.composed).raw).longestHeaderLine,
    ).toBeLessThanOrEqual(998);
    expect(
      headersOf(present(pastIt.composed).raw).longestHeaderLine,
    ).toBeGreaterThan(998);
  });
});

describe("a Reply-To and a recipient typed by a stranger", () => {
  const ADDRESSES = [
    "a@b.md, c@d.md",
    "a@b.md,c@d.md",
    "a@b.md;c@d.md",
    "a@b.md\n",
    "a@b.md\r\n",
    "a@b.md\r\nBcc: v@x.md",
    "\na@b.md",
    " a@b.md",
    "a@b.md ",
    "a b@c.md",
    "Name <a@b.md>",
    "<a@b.md>",
    '"a b"@c.md',
    '"a@b"@c.md',
    "a@b.md (comment)",
    "(c)a@b.md",
    "g: a@b.md, c@d.md;",
    "g:;",
    "a@b@c.md",
    "@b.md",
    "a@",
    "a@b",
    "a@.md",
    "a@b..md",
    "a@b.md.",
    "a@[1.2.3.4]",
    "a@1.2.3.4",
    "a@b.123",
    "a\\@b.md",
    "a@b\\.md",
    "a@b.md\u0000",
    "a\u0000@b.md",
    "ａ@b.md",
    "a@ｂ.md",
    "jürgen@b.md",
    "a@bücher.example",
    "a@Bücher.Example",
    "a@xn--bcher-kva.example",
    "a@XN--BCHER-KVA.EXAMPLE",
    "a@xn--a.md",
    "a@xn--bcher-kva",
    "a@b.md\u2028c@d.md",
    "a@b.md\u0085c@d.md",
    "a@b.md\u202e",
    "a@b.md\u200b",
    `${"a".repeat(64)}@b.md`,
    `${"a".repeat(65)}@b.md`,
    `a@${"b".repeat(63)}.md`,
    `a@${"b".repeat(64)}.md`,
    `a@${"b.".repeat(130)}md`,
    "",
    "   ",
    "a@b.md,",
    "A@B.MD",
    "a+tag@b.md",
    "a.b-c_d@b-c.md",
  ] as const;

  it.each(ADDRESSES)(
    "as a recipient, %j: refused before the library, or one mailbox and one envelope recipient, which is a plain mailbox",
    async (address) => {
      for (const send of [
        (a: string) => viaShop(organization("Acme"), a),
        (a: string) => viaCustomer(organization("Acme"), a),
      ]) {
        const attempt = await send(address);

        if (attempt.composed === undefined) {
          expectNothingReachedTheLibrary(attempt);
          continue;
        }
        const { headers } = headersOf(attempt.composed.raw);
        const to = mailboxOf(valueOf(headers, "to"));
        expect(countOf(headers, "to")).toBe(1);
        expect(to.name).toBeUndefined();
        expect(to.address).toMatch(PLAIN_MAILBOX);
        expect(attempt.composed.envelope.to).toEqual([to.address]);
      }
    },
  );

  it.each(ADDRESSES)(
    "as a Reply-To, %j: refused unsent, or at most one Reply-To that is one plain mailbox and no other header",
    async (replyTo) => {
      const attempt = await viaShop(organization("Acme", replyTo));

      if (attempt.composed === undefined) {
        expectNothingReachedTheLibrary(attempt);
        return;
      }
      const { headers } = headersOf(attempt.composed.raw);
      expect(countOf(headers, "reply-to")).toBe(1);
      expect(mailboxOf(valueOf(headers, "reply-to")).address).toMatch(
        PLAIN_MAILBOX,
      );
      expect(
        headers
          .map(({ name }) => name.toLowerCase())
          .filter((name) => !ALLOWED_HEADERS.includes(name)),
      ).toEqual([]);
      expect(attempt.composed.envelope.to).toHaveLength(1);
    },
  );

  it("writes an internationalised domain in its ASCII form, once, and takes an already ASCII one as it is", async () => {
    for (const [given, wire] of [
      ["a@Bücher.Example", "a@xn--bcher-kva.example"],
      ["a@xn--bcher-kva.example", "a@xn--bcher-kva.example"],
      ["A@B.MD", "A@b.md"],
    ] as const) {
      const attempt = await viaShop(organization("Acme", given), given);
      const { headers } = headersOf(present(attempt.composed).raw);

      expect(mailboxOf(valueOf(headers, "to")).address).toBe(wire);
      expect(mailboxOf(valueOf(headers, "reply-to")).address).toBe(wire);
      expect(present(attempt.composed).envelope.to).toEqual([wire]);
    }
  });

  it("holds for any string a fast-check search builds from addresses' own punctuation, in both positions", async () => {
    const piece = fc.constantFrom(
      "a",
      "b",
      "c.md",
      "@",
      ".",
      ",",
      ";",
      ":",
      "<",
      ">",
      "(",
      ")",
      '"',
      "\\",
      " ",
      "\t",
      "\r",
      "\n",
      "[",
      "]",
      "ü",
      "xn--",
      "-",
      "+",
      "%",
      "!",
      "\u0000",
      "\u2028",
      "=?",
      "?=",
    );
    const validAddress = fc.constantFrom(
      "a@b.md",
      "Acme.Desk@Acme.Example",
      "a+tag@b-c.md",
      "jürgen@b.md",
      "a@Bücher.Example",
    );
    const damagedAddress = fc
      .tuple(validAddress, piece, fc.nat(), fc.boolean())
      .map(([address, inserted, position, isDamaged]) => {
        const at = position % (address.length + 1);
        return isDamaged
          ? `${address.slice(0, at)}${inserted}${address.slice(at)}`
          : address;
      });
    const anyAddress = fc.oneof(
      damagedAddress,
      fc
        .array(piece, { minLength: 1, maxLength: 14 })
        .map((pieces) => pieces.join("")),
    );
    const tally = { composed: 0, refused: 0 };

    await fc.assert(
      fc.asyncProperty(anyAddress, fc.boolean(), async (address, asReplyTo) => {
        const attempt = asReplyTo
          ? await viaShop(organization("Acme", address))
          : await viaCustomer(organization("Acme"), address);

        if (attempt.composed === undefined) {
          tally.refused += 1;
          expectNothingReachedTheLibrary(attempt);
          return;
        }
        tally.composed += 1;
        const { headers } = headersOf(attempt.composed.raw);
        expect(countOf(headers, "to")).toBe(1);
        expect(countOf(headers, "reply-to")).toBe(asReplyTo ? 1 : 0);
        expect(attempt.composed.envelope.to).toHaveLength(1);
        expect(attempt.composed.envelope.to[0]).toMatch(PLAIN_MAILBOX);
        expect(withEncodedWordsDecoded(valueOf(headers, "to"))).toBe(
          valueOf(headers, "to"),
        );
      }),
      { seed: 23_071_302, numRuns: 800 },
    );

    expect(tally.composed).toBeGreaterThanOrEqual(10);
    expect(tally.refused).toBeGreaterThanOrEqual(400);
  });
});
