import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import {
  createGmailCustomerMailSender,
  createGmailMailSender,
} from "@/lib/server/mail/gmail-mail-sender";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import {
  DEPLOYMENT_MAIL_IDENTITY,
  DEPLOYMENT_SHOP_ADDRESSING,
  type MailSenderIdentity,
} from "@/lib/server/mail/mail-identity";
import { isUsableMailDisplayName } from "@/mail/usable-mail-display-name";
import type { MailMessage, MailOutcome } from "@/lib/server/mail/mail-sender";
import { guardedByPlatformMailCeiling } from "@/lib/server/mail/platform-mail-ceiling";
import { MAIL_SENT_CEILING } from "@/lib/server/rate-limit/limit-policy";

import {
  currentPlatformCeilingStore,
  freshPlatformCeilingStore,
} from "../../../support/platform-ceiling-store";
import {
  consoleCallsOf,
  forbidFetch,
  forbidNetwork,
  readMailModuleSource,
  releaseFetch,
  releaseNetwork,
  sourceFilesMatching,
  spyOnEveryConsoleMethod,
} from "./mail-test-support";
import {
  capturingMaker,
  countOf,
  headersOf,
  mailboxOf,
  valueOf,
  type CapturingMaker,
} from "./qa-m23-w2b-s3a-support";

/**
 * M23 W2b S3a, adversarial: the answer to a name, a Reply-To or a recipient the adapter cannot write is "refused,
 * unsent", whatever the value is (a string with a forbidden character, a value that throws when read, a value of the
 * wrong type); no transport is made for it and nothing logs it; the two factories still pass Lemnaria's own addressing
 * explicitly; and a refused identity costs the platform ceiling what any other refusal costs.
 */
const CONFIGURATION: MailConfiguration = {
  senderAddress: "orders@mail.example.com",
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
const REFUSED_UNSENT: MailOutcome = { ok: false, kind: "refused" };
const MARKER = "QA-S3A-MARKER-7f3c1a";

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  freshPlatformCeilingStore();
});
afterEach(() => {
  releaseFetch();
  releaseNetwork();
});

type Path = "shop" | "customer";

async function send(
  path: Path,
  identity: unknown,
  maker: CapturingMaker,
  recipientAddress: unknown = "Acme.Desk@Acme.Example",
): Promise<MailOutcome> {
  if (path === "customer") {
    return createGmailCustomerMailSender(
      CONFIGURATION,
      identity as MailSenderIdentity,
      maker.makeTransport,
    ).send(CUSTOMER_MESSAGE);
  }
  return createGmailMailSender(
    CONFIGURATION,
    {
      recipient: { kind: "address", address: recipientAddress as string },
      identity: identity as MailSenderIdentity,
    },
    maker.makeTransport,
  ).send(SHOP_MESSAGE);
}

describe("isUsableMailDisplayName, a name's characters one by one", () => {
  // D7 names four general categories; the rule adds "not blank", which means nothing to see (default-ignorable
  // characters, combining marks alone, U+2800, spaces). What follows is what the rule answers, so a change to it is seen.
  const REFUSED: readonly (readonly [string, string])[] = [
    ["U+0000 NUL", "\u0000"],
    ["a private-use character (ruling D)", "\ue000"],
    ["a plane 15 private-use character (ruling D)", "\u{f0000}"],
    ["U+0009 tab", "\t"],
    ["U+000A", "\n"],
    ["U+000B", "\u000b"],
    ["U+000C", "\u000c"],
    ["U+000D", "\r"],
    ["U+001B", "\u001b"],
    ["U+007F", "\u007f"],
    ["U+0085", "\u0085"],
    ["U+009F", "\u009f"],
    ["U+00AD soft hyphen", "\u00ad"],
    ["U+0600 Arabic number sign", "\u0600"],
    ["U+061C Arabic letter mark", "\u061c"],
    ["U+180E Mongolian vowel separator", "\u180e"],
    ["U+200B zero-width space", "\u200b"],
    ["U+200C", "\u200c"],
    ["U+200D", "\u200d"],
    ["U+200E", "\u200e"],
    ["U+200F", "\u200f"],
    ["U+2028", "\u2028"],
    ["U+2029", "\u2029"],
    ["U+202A", "\u202a"],
    ["U+202E", "\u202e"],
    ["U+2060 word joiner", "\u2060"],
    ["U+2066", "\u2066"],
    ["U+2069", "\u2069"],
    ["U+FEFF", "\ufeff"],
    ["U+FFF9 interlinear annotation", "\ufff9"],
    ["U+FFFB", "\ufffb"],
    ["U+E0001 language tag", "\u{e0001}"],
    ["U+E0020 tag space", "\u{e0020}"],
    ["U+E007F cancel tag", "\u{e007f}"],
    ["U+1D173 musical symbol begin beam", "\u{1d173}"],
  ];
  const PASSES_AS_WRITTEN: readonly (readonly [string, string])[] = [
    ["a combining mark after a letter", "e\u0301"],
    ["U+FFFC object replacement", "\ufffc"],
    ["U+FFFD replacement character", "\ufffd"],
    ["an unassigned code point", "\u0378"],
    ["U+2800 beside a letter", "A\u2800"],
    ["U+00A0 between two letters", "A\u00a0B"],
  ];
  const NOTHING_TO_SEE: readonly (readonly [string, string])[] = [
    ["a combining acute accent alone", "\u0301"],
    ["a run of combining marks", "\u0301\u0302\u0303"],
    ["U+3164 Hangul filler, which renders blank", "\u3164"],
    ["U+115F Hangul choseong filler", "\u115f"],
    ["U+1160 Hangul jungseong filler", "\u1160"],
    ["U+FFA0 halfwidth Hangul filler", "\uffa0"],
    ["U+2800 braille blank", "\u2800"],
    ["U+FE0F variation selector 16 alone", "\ufe0f"],
    ["U+FE00 variation selector 1 alone", "\ufe00"],
    ["U+E0100 variation selector 17 alone", "\u{e0100}"],
    ["U+034F combining grapheme joiner", "\u034f"],
    ["U+17B4 Khmer vowel inherent AQ", "\u17b4"],
    ["a combining mark beside spaces", " \u0301 "],
    ["a filler beside a variation selector and a space", "\u3164\ufe0f "],
    ["braille blanks and spaces", "\u2800 \u2800"],
  ];
  const BLANK_BY_TRIM: readonly (readonly [string, string])[] = [
    ["the empty string", ""],
    ["spaces", "   "],
    ["a non-breaking space", "\u00a0"],
    ["an ideographic space", "\u3000"],
    ["an em space", "\u2003"],
    ["an ogham space mark", "\u1680"],
    ["a narrow no-break space", "\u202f"],
    ["a medium mathematical space", "\u205f"],
    ["a hair space", "\u200a"],
    ["a mix of the spaces", " \u00a0\u3000\u2003 "],
  ];

  it.each(REFUSED)(
    "refuses %s alone and inside a name",
    (_label, character) => {
      expect(isUsableMailDisplayName(character)).toBe(false);
      expect(isUsableMailDisplayName(`Acme${character}`)).toBe(false);
      expect(isUsableMailDisplayName(`${character}Acme`)).toBe(false);
      expect(isUsableMailDisplayName(`Ac${character}me`)).toBe(false);
    },
  );

  it.each(BLANK_BY_TRIM)("refuses %s as blank", (_label, name) => {
    expect(isUsableMailDisplayName(name)).toBe(false);
  });

  it.each(NOTHING_TO_SEE)(
    "refuses %s: a name with nothing to see is blank",
    (_label, name) => {
      expect(isUsableMailDisplayName(name)).toBe(false);
    },
  );

  it.each(PASSES_AS_WRITTEN)(
    "lets %s through: it has something to see, or D7 does not name it (documented)",
    (_label, name) => {
      expect(isUsableMailDisplayName(name)).toBe(true);
    },
  );

  it("agrees, for every BMP code point and a sample of the rest, with the categories D7 names and with nothing to see", () => {
    const disagreements: string[] = [];
    const named = /[\p{Cc}\p{Cf}\p{Co}\p{Zl}\p{Zp}]/u;
    const showsNothing = /[\s\p{Z}\p{DI}\p{M}\u2800]/u;
    const codePoints = [
      ...Array.from({ length: 0x10000 }, (_unused, code) => code),
      ...Array.from(
        { length: 0x1000 },
        (_unused, step) => 0x10000 + step * 0x10,
      ),
      ...Array.from({ length: 0x100 }, (_unused, step) => 0xe0000 + step),
    ].filter((code) => code < 0xd800 || code > 0xdfff);
    for (const code of codePoints) {
      const character = String.fromCodePoint(code);
      const expected = !named.test(character) && !showsNothing.test(character);
      if (isUsableMailDisplayName(character) !== expected) {
        disagreements.push(`U+${code.toString(16)}`);
      }
    }
    expect(disagreements).toEqual([]);
  });

  it("does not trim what it writes: a name with spaces at its ends is usable as it stands", () => {
    expect(isUsableMailDisplayName("  Acme  ")).toBe(true);
  });
});

describe("a value that cannot be read, or is not what the type says, is refused unsent", () => {
  const throwingGetter = (member: string): object =>
    Object.defineProperty({}, member, {
      enumerable: true,
      get: () => {
        throw new Error(`${MARKER} read of ${member}`);
      },
    });
  const everythingThrows = (): object =>
    new Proxy(
      {},
      {
        get: () => {
          throw new Error(`${MARKER} proxy get`);
        },
        has: () => {
          throw new Error(`${MARKER} proxy has`);
        },
        ownKeys: () => {
          throw new Error(`${MARKER} proxy ownKeys`);
        },
      },
    );
  const withBadName = (displayName: unknown): unknown => ({
    kind: "organization",
    displayName,
  });
  const withBadReplyTo = (replyTo: unknown): unknown => ({
    kind: "organization",
    displayName: "Acme",
    replyTo,
  });
  const throwingToString = {
    toString: () => {
      throw new Error(`${MARKER} toString`);
    },
  };

  const MUST_BE_REFUSED: readonly (readonly [string, unknown])[] = [
    [
      "a displayName getter that throws",
      Object.defineProperties(
        { kind: "organization" },
        {
          displayName: {
            enumerable: true,
            get: () => {
              throw new Error(`${MARKER} displayName`);
            },
          },
        },
      ),
    ],
    [
      "a replyTo getter that throws",
      Object.defineProperties(
        { kind: "organization", displayName: "Acme" },
        {
          replyTo: {
            enumerable: true,
            get: () => {
              throw new Error(`${MARKER} replyTo`);
            },
          },
        },
      ),
    ],
    [
      "a kind getter that throws",
      Object.defineProperty({ displayName: "Acme" }, "kind", {
        enumerable: true,
        get: () => {
          throw new Error(`${MARKER} kind`);
        },
      }),
    ],
    ["a proxy that throws on every access", everythingThrows()],
    ["an identity that is null", null],
    ["an identity that is a string", "organization"],
    ["a displayName that is missing", { kind: "organization" }],
    ["a displayName that is undefined", withBadName(undefined)],
    ["a displayName that is null", withBadName(null)],
    ["a displayName that is a number", withBadName(5)],
    ["a displayName that is a boolean", withBadName(true)],
    ["a displayName that is an array", withBadName(["Acme"])],
    ["a displayName that is an object", withBadName({})],
    ["a displayName that is a function", withBadName(() => "Acme")],
    ["a displayName that is a symbol", withBadName(Symbol("Acme"))],
    ["a displayName that is a bigint", withBadName(5n)],
    ["a displayName whose toString throws", withBadName(throwingToString)],
    ["a replyTo that is null", withBadReplyTo(null)],
    ["a replyTo that is a number", withBadReplyTo(5)],
    ["a replyTo that is an array of one mailbox", withBadReplyTo(["a@b.md"])],
    ["a replyTo that is an object", withBadReplyTo({})],
    ["a replyTo that is a symbol", withBadReplyTo(Symbol("a@b.md"))],
    ["a replyTo whose toString throws", withBadReplyTo(throwingToString)],
  ];

  describe.each(["shop", "customer"] as const)(
    "through the %s's sender",
    (path) => {
      it.each(MUST_BE_REFUSED)(
        "answers refused, makes no transport and logs nothing for %s",
        async (_label, identity) => {
          const maker = capturingMaker();
          const consoleSpies = spyOnEveryConsoleMethod();

          const outcome = await send(path, identity, maker);

          expect(outcome).toEqual(REFUSED_UNSENT);
          expect(maker.transportsMade()).toBe(0);
          expect(maker.handedToLibrary).toEqual([]);
          expect(JSON.stringify(consoleCallsOf(consoleSpies))).not.toContain(
            MARKER,
          );
          expect(consoleCallsOf(consoleSpies)).toEqual([]);
        },
      );

      it("never rejects, whatever the identity is", async () => {
        for (const [, identity] of MUST_BE_REFUSED) {
          await expect(
            send(path, identity, capturingMaker()),
          ).resolves.toBeDefined();
        }
      });
    },
  );

  it("answers refused for a shop recipient that cannot be read or is not a string, and makes no transport", async () => {
    const recipients: readonly unknown[] = [
      throwingGetter("address"),
      everythingThrows(),
      null,
      undefined,
      { kind: "address" },
      { kind: "address", address: null },
      { kind: "address", address: 5 },
      { kind: "address", address: ["a@b.md"] },
      { kind: "address", address: throwingToString },
      { kind: "none" },
      { kind: "tenant" },
    ];
    for (const recipient of recipients) {
      const maker = capturingMaker();
      const consoleSpies = spyOnEveryConsoleMethod();

      const outcome = await createGmailMailSender(
        CONFIGURATION,
        {
          recipient,
          identity: DEPLOYMENT_MAIL_IDENTITY,
        } as never,
        maker.makeTransport,
      ).send(SHOP_MESSAGE);

      expect(outcome).toEqual(REFUSED_UNSENT);
      expect(maker.transportsMade()).toBe(0);
      expect(consoleCallsOf(consoleSpies)).toEqual([]);
    }
  });

  it("answers refused for a whole addressing that is null or has no identity, and for a customer whose address is not a string", async () => {
    const cases: readonly (() => Promise<MailOutcome>)[] = [
      () =>
        createGmailMailSender(
          CONFIGURATION,
          null as never,
          capturingMaker().makeTransport,
        ).send(SHOP_MESSAGE),
      () =>
        createGmailMailSender(
          CONFIGURATION,
          {
            recipient: { kind: "deployment" },
          } as never,
          capturingMaker().makeTransport,
        ).send(SHOP_MESSAGE),
      () =>
        createGmailCustomerMailSender(
          CONFIGURATION,
          null as never,
          capturingMaker().makeTransport,
        ).send(CUSTOMER_MESSAGE),
      () =>
        createGmailCustomerMailSender(
          CONFIGURATION,
          DEPLOYMENT_MAIL_IDENTITY,
          capturingMaker().makeTransport,
        ).send({ ...CUSTOMER_MESSAGE, recipient: 5 as never }),
      () =>
        createGmailCustomerMailSender(
          CONFIGURATION,
          DEPLOYMENT_MAIL_IDENTITY,
          capturingMaker().makeTransport,
        ).send({ ...CUSTOMER_MESSAGE, recipient: null as never }),
    ];
    for (const attempt of cases) {
      expect(await attempt()).toEqual(REFUSED_UNSENT);
    }
  });

  it("never lets a name that passed the check be a different name by the time it is written (a value read twice)", async () => {
    // The adapter reads `displayName` once to check it and once to write it. Plain data cannot change between the two
    // reads, so this is an input the directory never produces; the plan's "trust nodemailer as the guard" is a must-not
    // all the same, and one read closes it.
    for (const path of ["shop", "customer"] as const) {
      const reads = { count: 0 };
      const flipping = Object.defineProperties(
        { kind: "organization" },
        {
          displayName: {
            enumerable: true,
            get: () => {
              reads.count += 1;
              return reads.count === 1 ? "Acme" : "Acme\r\nBcc: v@x.md";
            },
          },
        },
      );
      const maker = capturingMaker();

      const outcome = await send(path, flipping, maker);

      const handed = maker.handedToLibrary[0] as
        | { from: { name: string } }
        | undefined;
      if (handed === undefined) {
        expect(outcome).toEqual(REFUSED_UNSENT);
        continue;
      }
      expect(isUsableMailDisplayName(handed.from.name)).toBe(true);
      const { headers } = headersOf(maker.composed[0]?.raw ?? "");
      expect(countOf(headers, "bcc")).toBe(0);
      expect(mailboxOf(valueOf(headers, "from")).address).toBe(
        "orders@mail.example.com",
      );
    }
  });

  it("reads each value it writes exactly as often as it checks it, for a Reply-To and a recipient address (one value, one read that is both)", async () => {
    const reads = { replyTo: 0, address: 0 };
    const identity = {
      kind: "organization",
      displayName: "Acme",
      get replyTo() {
        reads.replyTo += 1;
        return reads.replyTo === 1 ? "a@b.md" : "a@b.md, c@d.md";
      },
    };
    const recipient = {
      kind: "address",
      get address() {
        reads.address += 1;
        return reads.address === 1 ? "x@y.md" : "x@y.md, z@w.md";
      },
    };
    const maker = capturingMaker();

    await createGmailMailSender(
      CONFIGURATION,
      {
        recipient,
        identity,
      } as never,
      maker.makeTransport,
    ).send(SHOP_MESSAGE);

    const sent = maker.composed[0];
    if (sent === undefined) return;
    expect(sent.envelope.to).toHaveLength(1);
    const { headers } = headersOf(sent.raw);
    expect(valueOf(headers, "reply-to")).not.toContain(",");
    expect(valueOf(headers, "to")).not.toContain(",");
  });
});

describe("the two factories still pass Lemnaria's own addressing explicitly", () => {
  /** The top-level arguments of the first call of `callee` in `source`, as written. */
  function argumentsOfCall(source: string, callee: string): string[] {
    const start = source.indexOf(`${callee}(`);
    if (start === -1) return [];
    const parts: string[] = [];
    let depth = 0;
    let current = "";
    for (const character of source.slice(start + callee.length + 1)) {
      if ("([{".includes(character)) depth += 1;
      if (")]}".includes(character)) {
        if (depth === 0) break;
        depth -= 1;
      }
      if (character === "," && depth === 0) {
        parts.push(current.trim());
        current = "";
      } else current += character;
    }
    if (current.trim() !== "") parts.push(current.trim());
    return parts;
  }

  it("gives the shop's adapter the addressing the factory was given, as its second argument", () => {
    const source = readMailModuleSource("create-mail-sender.ts");

    const args = argumentsOfCall(source, "createGmailMailSender");

    expect(args).toEqual(["configured.configuration", "deliverable"]);
  });

  it("gives the customer's adapter the identity the factory was given, as its second argument", () => {
    const source = readMailModuleSource("create-customer-mail-sender.ts");

    const args = argumentsOfCall(source, "createGmailCustomerMailSender");

    expect(args).toEqual(["configured.configuration", "identity"]);
  });

  it("names no deployment constant in either factory: the caller says whose mail it is", () => {
    for (const name of [
      "create-mail-sender.ts",
      "create-customer-mail-sender.ts",
    ]) {
      expect(readMailModuleSource(name)).not.toMatch(/DEPLOYMENT_/);
    }
  });

  it("has no other caller of the adapters' builders or senders in the source", () => {
    const callers = (name: string): string[] =>
      sourceFilesMatching(new RegExp(`\\b${name}\\(`)).filter(
        (path) => !path.endsWith("gmail-mail-sender.ts"),
      );

    expect(callers("createGmailMailSender").sort()).toEqual([
      "lib/server/mail/create-mail-sender.ts",
    ]);
    expect(callers("createGmailCustomerMailSender").sort()).toEqual([
      "lib/server/mail/create-customer-mail-sender.ts",
    ]);
    expect(callers("buildGmailMessage")).toEqual([]);
    expect(callers("buildGmailCustomerMessage")).toEqual([]);
  });

  it("exports frozen deployment constants that a holder cannot turn into an organization's", () => {
    expect(Object.isFrozen(DEPLOYMENT_MAIL_IDENTITY)).toBe(true);
    expect(Object.isFrozen(DEPLOYMENT_SHOP_ADDRESSING.recipient)).toBe(true);
    expect(() => {
      (DEPLOYMENT_MAIL_IDENTITY as { kind: string }).kind = "organization";
    }).toThrow();
    expect(DEPLOYMENT_MAIL_IDENTITY).toEqual({ kind: "deployment" });
    expect(DEPLOYMENT_SHOP_ADDRESSING.recipient).toEqual({
      kind: "deployment",
    });
  });
});

describe("W3's ceiling counts a refused identity as it counts any other refusal", () => {
  const ENVIRONMENT = { DIGEST_SECRET: "00".repeat(32) };
  const UNUSABLE_IDENTITIES: readonly (readonly [
    string,
    MailSenderIdentity,
  ])[] = [
    [
      "a name with a line break",
      { kind: "organization", displayName: "A\r\nBcc: v@x.md" },
    ],
    ["a name that is blank", { kind: "organization", displayName: "   " }],
    [
      "a name with a bidi override",
      { kind: "organization", displayName: "\u202eevil" },
    ],
    [
      "a Reply-To that is two mailboxes",
      { kind: "organization", displayName: "Acme", replyTo: "a@b.md, c@d.md" },
    ],
    [
      "a Reply-To that is empty",
      { kind: "organization", displayName: "Acme", replyTo: "" },
    ],
  ];

  function guardedShop(identity: MailSenderIdentity, maker: CapturingMaker) {
    return guardedByPlatformMailCeiling(
      createGmailMailSender(
        CONFIGURATION,
        {
          recipient: { kind: "address", address: "Acme.Desk@Acme.Example" },
          identity,
        },
        maker.makeTransport,
      ).send,
      ENVIRONMENT,
    );
  }

  function guardedCustomer(
    identity: MailSenderIdentity,
    maker: CapturingMaker,
  ) {
    return guardedByPlatformMailCeiling(
      createGmailCustomerMailSender(
        CONFIGURATION,
        identity,
        maker.makeTransport,
      ).send,
      ENVIRONMENT,
    );
  }

  function hitsAfter(action: () => Promise<unknown>): Promise<number> {
    const hits = { count: 0 };
    const original = currentPlatformCeilingStore().recordHits.bind(
      currentPlatformCeilingStore(),
    );
    currentPlatformCeilingStore().recordHits = (...args) => {
      hits.count += 1;
      return original(...args);
    };
    return action().then(() => hits.count);
  }

  it.each(UNUSABLE_IDENTITIES)(
    "costs one hit and answers refused for %s, as an unsendable message does and a sent one does",
    async (_label, identity) => {
      const refusedIdentity = capturingMaker();
      const sentMessage = capturingMaker();
      const unsendable = capturingMaker();

      const identityHits = await hitsAfter(() =>
        guardedShop(identity, refusedIdentity)(SHOP_MESSAGE),
      );
      freshPlatformCeilingStore();
      const sentHits = await hitsAfter(() =>
        guardedShop(
          { kind: "organization", displayName: "Acme" },
          sentMessage,
        )(SHOP_MESSAGE),
      );
      freshPlatformCeilingStore();
      const unsendableHits = await hitsAfter(() =>
        guardedShop(
          { kind: "organization", displayName: "Acme" },
          unsendable,
        )({
          ...SHOP_MESSAGE,
          subject: "a\nb",
        }),
      );

      expect([identityHits, sentHits, unsendableHits]).toEqual([1, 1, 1]);
      expect(refusedIdentity.transportsMade()).toBe(0);
      expect(unsendable.transportsMade()).toBe(0);
      expect(sentMessage.transportsMade()).toBe(1);
    },
  );

  it.each(UNUSABLE_IDENTITIES)(
    "answers refused, not quota-spent, below the figure, and costs the customer path the same one hit, for %s",
    async (_label, identity) => {
      const shop = capturingMaker();
      const customer = capturingMaker();

      const shopOutcome = await guardedShop(identity, shop)(SHOP_MESSAGE);
      const customerHits = await hitsAfter(() =>
        guardedCustomer(identity, customer)(CUSTOMER_MESSAGE),
      );
      const customerOutcome = await guardedCustomer(
        identity,
        capturingMaker(),
      )(CUSTOMER_MESSAGE);

      expect(shopOutcome).toEqual(REFUSED_UNSENT);
      expect(customerOutcome).toEqual(REFUSED_UNSENT);
      expect(customerHits).toBe(1);
    },
  );

  it("spends the day's figure on refused identities as on any send, and answers quota-spent past it before any identity is read", async () => {
    const identity = Object.defineProperty(
      { kind: "organization" },
      "displayName",
      {
        enumerable: true,
        get: () => {
          throw new Error(`${MARKER} read`);
        },
      },
    ) as MailSenderIdentity;
    const maker = capturingMaker();
    const send_ = guardedShop(identity, maker);

    const answers: MailOutcome[] = [];
    for (
      let attempt = 0;
      attempt < MAIL_SENT_CEILING.figure + 2;
      attempt += 1
    ) {
      answers.push(await send_(SHOP_MESSAGE));
    }

    expect(
      answers
        .slice(0, MAIL_SENT_CEILING.figure)
        .every((answer) => !answer.ok && answer.kind === "refused"),
    ).toBe(true);
    expect(answers.slice(MAIL_SENT_CEILING.figure)).toEqual([
      { ok: false, kind: "quota-spent" },
      { ok: false, kind: "quota-spent" },
    ]);
    expect(maker.transportsMade()).toBe(0);
  });
});
