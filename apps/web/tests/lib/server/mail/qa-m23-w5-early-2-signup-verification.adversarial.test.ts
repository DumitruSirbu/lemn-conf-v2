import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AccountMailLinkError } from "@/lib/server/mail/account-mail-messages";
import { createGmailCustomerMailSender } from "@/lib/server/mail/gmail-mail-sender";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";
import {
  buildSignUpVerificationMail,
  SignUpVerificationMailError,
} from "@/lib/server/mail/signup-verification-mail";
import type {
  SignUpVerificationMail,
  SignUpVerificationMailInput,
} from "@/lib/server/mail/signup-verification-mail";
import roMessages from "@/messages/ro.json";
import proposals from "@/signup/signup-message-proposals.json";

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
} from "./qa-m23-w2b-s3a-support";

/**
 * M23 W5 early, second pass, adversarial: the sign-up verification mail (a pure builder, no route calls it). Hostile
 * token, hosts, recipient, locale and lifetime against an independent statement of what may be composed; the token
 * only after `#t=` whatever the words hold; the message through the library's own composer as the deployment's
 * identity; the Romanian at the hours a reader will meet; and the organization's host at its extremes.
 */
const SIGN_UP_HOST = "signup.example.test";
const ORGANIZATION_HOST = "acme-kitchens.tenants.example.test";
const TOKEN = "Zx9_-".repeat(8) + "abc";
const CONFIGURATION: MailConfiguration = {
  senderAddress: "Orders.Desk@Mail.Example.COM",
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: "inbox@example.com",
};

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
});
afterEach(() => {
  releaseFetch();
  releaseNetwork();
});

function nested(
  entries: readonly { key: string; ro: string }[],
): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const { key, ro: text } of entries) {
    const parts = key.split(".");
    let node = root;
    for (const part of parts.slice(0, -1)) {
      node = (node[part] ??= {}) as Record<string, unknown>;
    }
    node[parts.slice(-1).join()] = text;
  }
  return root;
}

const MAIL_WORDS = proposals.filter(({ key }) =>
  key.startsWith("signUp.mail."),
);
const MESSAGES: Record<string, unknown> = {
  ...roMessages,
  ...nested(MAIL_WORDS),
};
const INPUT: SignUpVerificationMailInput = {
  recipient: "owner@acme.example.test",
  locale: "ro",
  token: TOKEN,
  signUpHost: SIGN_UP_HOST,
  organizationHost: ORGANIZATION_HOST,
  lifetimeHours: 24,
  messages: MESSAGES,
};
const build = (change: Partial<SignUpVerificationMailInput> = {}) =>
  buildSignUpVerificationMail({ ...INPUT, ...change });

// --- An independent statement of what may be composed -------------------------------------------------------------

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function isPublicHostByTheSpec(host: unknown): boolean {
  if (typeof host !== "string" || host.length > 253) return false;
  const labels = host.split(".");
  return (
    labels.length >= 2 &&
    labels.every((label) => LABEL.test(label)) &&
    /^[a-z]/.test(labels[labels.length - 1] ?? "") &&
    host !== "localhost" &&
    !host.endsWith(".localhost")
  );
}
const isTokenByTheSpec = (token: unknown) =>
  typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
const isLifetimeByTheSpec = (hours: unknown) =>
  typeof hours === "number" && Number.isInteger(hours) && hours >= 1;
const isRecipientByTheSpec = (recipient: unknown) =>
  typeof recipient === "string" && asciiMailboxOf(recipient) !== undefined;

type Refusal =
  | "recipient"
  | "signUpHost"
  | "organizationHost"
  | "lifetimeHours"
  | "token"
  | undefined;

/** The first thing the spec refuses, in the order the plan states them: recipient, hosts, lifetime, then the token. */
function firstRefusalBySpec(input: Record<string, unknown>): Refusal {
  if (!isRecipientByTheSpec(input.recipient)) return "recipient";
  if (!isPublicHostByTheSpec(input.signUpHost)) return "signUpHost";
  if (!isPublicHostByTheSpec(input.organizationHost)) return "organizationHost";
  if (!isLifetimeByTheSpec(input.lifetimeHours)) return "lifetimeHours";
  if (!isTokenByTheSpec(input.token)) return "token";
  return undefined;
}

// --- Generators -------------------------------------------------------------------------------------------------

const tokens = fc.oneof(
  { weight: 6, arbitrary: fc.stringMatching(/^[A-Za-z0-9_-]{43}$/) },
  { weight: 2, arbitrary: fc.stringMatching(/^[A-Za-z0-9_-]{40,46}$/) },
  { weight: 2, arbitrary: fc.string({ unit: "binary", maxLength: 60 }) },
  { weight: 1, arbitrary: fc.constantFrom(undefined, null, 5, {}, []) },
);
const hostLabels = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
const hosts = fc.oneof(
  {
    weight: 6,
    arbitrary: fc
      .array(hostLabels, { minLength: 1, maxLength: 4 })
      .map((labels) => `${labels.join(".")}.test`),
  },
  { weight: 3, arbitrary: fc.string({ unit: "binary", maxLength: 40 }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      "localhost",
      "a.localhost",
      "x.example.test:3000",
      "x.example.test.",
      "X.example.test",
      "10.0.0.1",
      "a..test",
      "-a.test",
      "xn--80ak6aa92e.test",
      `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(55)}.test`,
      `${"a".repeat(64)}.test`,
      undefined,
      null,
      7,
    ),
  },
);
const recipients = fc.oneof(
  {
    weight: 6,
    arbitrary: fc
      .tuple(
        fc.stringMatching(/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]{1,20}$/),
        fc.constantFrom(
          "example.test",
          "bücher.example",
          "x.co",
          "EXAMPLE.test",
        ),
      )
      .map(([local, domain]) => `${local}@${domain}`),
  },
  { weight: 3, arbitrary: fc.string({ unit: "binary", maxLength: 40 }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      "a@b.test, c@d.test",
      "Acme <a@b.test>",
      "a@b.test\r\nBcc: x@y.test",
      "a@b.test\nBcc: x@y.test",
      '"a b"@c.test',
      "a@b",
      "",
      undefined,
      null,
      7,
    ),
  },
);
const locales = fc.oneof(
  { weight: 4, arbitrary: fc.constantFrom("ro", "ru") },
  { weight: 3, arbitrary: fc.string({ unit: "binary", maxLength: 12 }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      "__proto__",
      "constructor",
      "length",
      "RO",
      "ro-RO",
      "ro\n",
      "../x",
      "ro/../../evil",
      "",
      undefined,
      null,
      5,
      ["ro"],
    ),
  },
);
const lifetimes = fc.oneof(
  { weight: 5, arbitrary: fc.integer({ min: 1, max: 400 }) },
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      0,
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      2 ** 53,
      1e21,
      "24",
      null,
      undefined,
    ),
  },
);

describe("hostile token, hosts, recipient, locale and lifetime", () => {
  it("composes exactly when the spec's own rules accept every field, and refuses with the first field the spec refuses, in the plan's order", () => {
    let composed = 0;
    let refused = 0;
    fc.assert(
      fc.property(
        tokens,
        hosts,
        hosts,
        recipients,
        locales,
        lifetimes,
        (
          token,
          signUpHost,
          organizationHost,
          recipient,
          locale,
          lifetimeHours,
        ) => {
          const input = {
            recipient,
            locale,
            token,
            signUpHost,
            organizationHost,
            lifetimeHours,
            messages: MESSAGES,
          } as unknown as SignUpVerificationMailInput;
          const expected = firstRefusalBySpec(
            input as unknown as Record<string, unknown>,
          );
          let result: SignUpVerificationMail | undefined;
          let thrown: unknown;
          try {
            result = buildSignUpVerificationMail(input);
          } catch (error) {
            thrown = error;
          }

          if (expected === undefined) {
            composed += 1;
            expect(thrown).toBeUndefined();
            expect(result).toBeDefined();
            return;
          }
          refused += 1;
          expect(result).toBeUndefined();
          if (expected === "token") {
            expect(thrown).toBeInstanceOf(AccountMailLinkError);
          } else {
            expect(thrown).toBeInstanceOf(SignUpVerificationMailError);
            expect((thrown as SignUpVerificationMailError).field).toBe(
              expected,
            );
          }
        },
      ),
      { numRuns: 6_000 },
    );
    expect(composed).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(100);
  });

  it("carries no value in a refusal: not its message, not a member it holds, not its cause", () => {
    fc.assert(
      fc.property(tokens, hosts, recipients, (token, host, recipient) => {
        const values = [token, host, recipient].filter(
          (value): value is string =>
            typeof value === "string" && value.length >= 6,
        );
        let thrown: unknown;
        try {
          buildSignUpVerificationMail({
            ...INPUT,
            token: token as string,
            signUpHost: host as string,
            organizationHost: host as string,
            recipient: recipient as string,
          });
        } catch (error) {
          thrown = error;
        }
        if (!(thrown instanceof Error)) return;
        const everything = [
          thrown.message,
          JSON.stringify(
            Object.getOwnPropertyNames(thrown)
              .filter((name) => name !== "stack")
              .map((name) => String(Reflect.get(thrown as object, name))),
          ),
          String(thrown.cause),
        ].join("\n");

        for (const value of values) {
          expect(everything.includes(value), value).toBe(false);
        }
      }),
      { numRuns: 3_000 },
    );
  });

  it("writes the link's locale as one of the platform's own, whatever is handed over", () => {
    fc.assert(
      fc.property(locales, (locale) => {
        const { message } = build({ locale: locale as string });
        const link = message.text
          .split("\n")
          .find((line) => line.startsWith("https://"));

        expect(link).toMatch(
          new RegExp(
            `^https://${SIGN_UP_HOST.replaceAll(".", "\\.")}/(?:ro|ru)/signup/verify#t=${TOKEN}$`,
          ),
        );
      }),
      { numRuns: 1_000 },
    );
  });

  it("takes no longer to refuse a 253-character host that nearly matches than a short one (no backtracking on the hosts' rule)", () => {
    const nearlyAHost = [
      `${"a-".repeat(30)}a.`.repeat(4).slice(0, 252) + "!",
      `${"a".repeat(62)}-`.repeat(4).slice(0, 253),
      `${"a.".repeat(126)}!`,
      `${"a-".repeat(126)}!`,
    ];
    const started = performance.now();

    for (const host of nearlyAHost) {
      for (let run = 0; run < 200; run += 1) {
        expect(() => build({ signUpHost: host })).toThrow(
          SignUpVerificationMailError,
        );
      }
    }

    expect(performance.now() - started).toBeLessThan(1_500);
  });
});

describe("the token, only after `#t=`, whatever the words hold", () => {
  const WORDS = [
    "Acme",
    "A & B",
    "\"quoted\" and 'single'",
    "<b>bold</b>",
    '<a href="https://evil.test/x">z</a>',
    "<script>alert(1)</script>",
    "=?utf-8?B?SGVsbG8=?=",
    "=?",
    "a\r\nBcc: x@y.test",
    "#t=0123456789012345678901234567890123456789012",
    "{host}",
    "{token}",
    "{url}",
    "{link}",
    "{recipient}",
    "{hours, plural, one {x} other {y}}",
    "'{'literal'}'",
    "{",
    "}",
    "#",
    "{brand}",
    "\u202egnirts",
    "\u0000",
    "",
  ];
  const words = fc.oneof(
    { weight: 6, arbitrary: fc.constant("Acme") },
    { weight: 6, arbitrary: fc.constantFrom(...WORDS) },
  );

  function messagesWith(
    change: Record<string, string>,
  ): Record<string, unknown> {
    const catalogue = structuredClone(MESSAGES);
    for (const [key, value] of Object.entries(change)) {
      const parts = key.split(".");
      let node = catalogue;
      for (const part of parts.slice(0, -1)) {
        node = node[part] as Record<string, unknown>;
      }
      node[parts.slice(-1).join()] = value;
    }
    return catalogue;
  }

  function placesOf(text: string, token: string): number[] {
    const places: number[] = [];
    for (
      let at = text.indexOf(token);
      at !== -1;
      at = text.indexOf(token, at + 1)
    ) {
      places.push(at);
    }
    return places;
  }

  it("is in the link and nowhere else when the brand, the footer or any of the mail's words is hostile: the text once, the html twice, the subject never, each after `#t=`", () => {
    let composed = 0;
    let refusedByTheWords = 0;
    fc.assert(
      fc.property(
        words,
        words,
        words,
        words,
        words,
        words,
        words,
        (brand, noReply, fallback, subject, intro, action, note) => {
          const messages = messagesWith({
            brand,
            "accountMail.noReply": noReply,
            "accountMail.linkFallback": fallback,
            "signUp.mail.subject": subject,
            "signUp.mail.intro": intro,
            "signUp.mail.action": action,
            "signUp.mail.note": note,
          });
          let result: SignUpVerificationMail;
          try {
            result = build({ messages });
          } catch (error) {
            refusedByTheWords += 1;
            expect((error as Error).message.includes(TOKEN)).toBe(false);
            expect(String((error as Error).stack).includes(TOKEN)).toBe(false);
            return;
          }
          composed += 1;
          const { subject: composedSubject, text, html } = result.message;

          expect(composedSubject.includes(TOKEN)).toBe(false);
          expect(placesOf(text, TOKEN)).toHaveLength(1);
          expect(placesOf(html, TOKEN)).toHaveLength(2);
          for (const [where, body] of [
            ["text", text],
            ["html", html],
          ] as const) {
            for (const at of placesOf(body, TOKEN)) {
              expect(body.slice(at - 3, at), where).toBe("#t=");
            }
          }
          expect(JSON.stringify(result.addressing).includes(TOKEN)).toBe(false);
          expect(html.match(/<a /g)).toHaveLength(1);
          expect(html).not.toMatch(/<script|<b>|<\/b>/);
        },
      ),
      { numRuns: 4_000 },
    );
    expect(composed).toBeGreaterThan(200);
    expect(refusedByTheWords).toBeGreaterThan(20);
  });

  it("refuses words that ask for a value the builder does not hold, and the refusal names neither the token nor a host", () => {
    for (const asks of [
      "{token}",
      "{url}",
      "{link}",
      "{recipient}",
      "{signUpHost}",
    ]) {
      let thrown: unknown;
      try {
        build({
          messages: messagesWith({ "signUp.mail.intro": `Hi ${asks}` }),
        });
      } catch (error) {
        thrown = error;
      }

      expect(thrown, asks).toBeInstanceOf(Error);
      const text = `${(thrown as Error).message}\n${String((thrown as Error).stack)}`;
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(SIGN_UP_HOST);
      expect(text).not.toContain("owner@acme.example.test");
    }
  });
});

// --- The message through the library's own composer ---------------------------------------------------------------

interface DecodedPart {
  readonly contentType: string;
  readonly body: string;
}

function decodeQuotedPrintable(text: string): string {
  const joined = text.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  const asBinary = Buffer.from(joined, "latin1");
  for (let index = 0; index < asBinary.length; index += 1) {
    const byte = asBinary[index] ?? 0;
    const hex = asBinary.subarray(index + 1, index + 3).toString("latin1");
    if (byte === 0x3d && /^[0-9A-F]{2}$/i.test(hex)) {
      bytes.push(Number.parseInt(hex, 16));
      index += 2;
    } else bytes.push(byte);
  }
  return Buffer.from(bytes).toString("utf8");
}

function decodedBody(encoding: string, body: string): string {
  const name = encoding.toLowerCase();
  if (name === "quoted-printable") return decodeQuotedPrintable(body);
  if (name === "base64") return Buffer.from(body, "base64").toString("utf8");
  return body;
}

/** The parts of a composed message, each decoded by its own transfer encoding. */
function partsOfComposed(raw: string): DecodedPart[] {
  const { headers } = headersOf(raw);
  const contentType = valueOf(headers, "content-type");
  const boundary = /boundary="?([^";\s]+)"?/i.exec(contentType)?.[1];
  const bodyOf = (text: string) => text.slice(text.indexOf("\r\n\r\n") + 4);
  if (boundary === undefined) {
    return [
      {
        contentType,
        body: decodedBody(
          valueOf(headers, "content-transfer-encoding"),
          bodyOf(raw),
        ),
      },
    ];
  }
  return raw
    .split(`--${boundary}`)
    .slice(1)
    .filter((section) => !section.startsWith("--"))
    .map((section) => {
      const trimmed = section.replace(/^\r\n/, "");
      const partHeaders = headersOf(
        `${trimmed.split("\r\n\r\n")[0] ?? ""}\r\n\r\n`,
      ).headers;
      return {
        contentType: valueOf(partHeaders, "content-type"),
        body: decodedBody(
          valueOf(partHeaders, "content-transfer-encoding"),
          bodyOf(trimmed).replace(/\r\n$/, ""),
        ),
      };
    });
}

function htmlLinesOf(html: string): string[] {
  return html
    .replace(/<title>[\s\S]*?<\/title>/g, "")
    .replace(/<\/p>|<br>/g, "\n")
    .replace(/<[^>]*>/g, "")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

/** The one address the mail goes to; a mail addressed to the deployment's own inbox would be a defect, so it throws. */
function addressOf(mail: SignUpVerificationMail): string {
  const { recipient } = mail.addressing;
  if (recipient.kind !== "address") {
    throw new Error("the verification mail is not addressed to a person");
  }
  return recipient.address;
}

async function composedThrough(mail: SignUpVerificationMail) {
  const maker = capturingMaker();
  const sender = createGmailCustomerMailSender(
    CONFIGURATION,
    mail.addressing.identity,
    maker.makeTransport,
  );
  const outcome = await sender.send({
    key: "signup/verify/abc123",
    recipient: addressOf(mail),
    subject: mail.message.subject,
    text: mail.message.text,
    html: mail.message.html,
  });
  return { outcome, composed: maker.composed[0], made: maker.transportsMade() };
}

describe("the message through the library's own composer, as the deployment's identity", () => {
  it("is one From (the configured sender, no display name), one To, no Reply-To, no Cc or Bcc, one envelope recipient", async () => {
    const mail = build();

    const { outcome, composed } = await composedThrough(mail);

    expect(outcome).toEqual({ ok: true });
    const { headers } = headersOf(present(composed).raw);
    expect(countOf(headers, "from")).toBe(1);
    expect(countOf(headers, "to")).toBe(1);
    expect(countOf(headers, "reply-to")).toBe(0);
    expect(countOf(headers, "cc")).toBe(0);
    expect(countOf(headers, "bcc")).toBe(0);
    expect(mailboxOf(valueOf(headers, "from"))).toEqual({
      name: undefined,
      address: "Orders.Desk@mail.example.com",
    });
    expect(mailboxOf(valueOf(headers, "to")).address).toBe(
      "owner@acme.example.test",
    );
    expect(present(composed).envelope.to).toEqual(["owner@acme.example.test"]);
    expect(headers.map(({ name }) => name.toLowerCase()).sort()).toEqual([
      "content-type",
      "date",
      "from",
      "message-id",
      "mime-version",
      "subject",
      "to",
    ]);
  });

  it("says the same in both parts: every line of the text is in the html, the html adds only the link-fallback sentence, and the links are the one link", async () => {
    const mail = build();
    const { composed } = await composedThrough(mail);

    const parts = partsOfComposed(present(composed).raw);
    const plain = parts.find((part) =>
      part.contentType.startsWith("text/plain"),
    );
    const markup = parts.find((part) =>
      part.contentType.startsWith("text/html"),
    );

    expect(parts).toHaveLength(2);
    expect(present(plain).body.replace(/\r\n/g, "\n").trimEnd()).toBe(
      mail.message.text.trimEnd(),
    );
    expect(present(markup).body).toBe(mail.message.html);
    const textLines = mail.message.text
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.replace(/:$/, ""));
    const markupLines = htmlLinesOf(present(markup).body);
    const fallback = (MESSAGES as { accountMail: { linkFallback: string } })
      .accountMail.linkFallback;

    for (const line of textLines) expect(markupLines, line).toContain(line);
    const extra = markupLines.filter((line) => !textLines.includes(line));
    expect(extra.every((line) => line.startsWith(fallback))).toBe(true);
    const links = (body: string) =>
      [...body.matchAll(/https?:\/\/[^\s"<]+/g)].map((match) => match[0]);
    expect(new Set(links(present(plain).body))).toEqual(
      new Set(links(present(markup).body)),
    );
  });

  it("keeps a link of any length whole through the transfer encoding: a 253-character sign-up host", async () => {
    const longHost = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.co`;
    expect(longHost.length).toBeLessThanOrEqual(253);
    const mail = build({ signUpHost: longHost });
    const { outcome, composed } = await composedThrough(mail);

    const parts = partsOfComposed(present(composed).raw);

    expect(outcome).toEqual({ ok: true });
    for (const part of parts) {
      expect(part.body).toContain(
        `https://${longHost}/ro/signup/verify#t=${TOKEN}`,
      );
    }
  });

  it("composes the same one recipient for any plain mailbox, the address in Unicode written in ASCII, and never a second mailbox", async () => {
    const mailboxes = fc
      .tuple(
        fc.stringMatching(/^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]{1,20}$/),
        fc.constantFrom(
          "example.test",
          "bücher.example",
          "EXAMPLE.test",
          "x.co",
        ),
      )
      .map(([local, domain]) => `${local}@${domain}`);

    await fc.assert(
      fc.asyncProperty(mailboxes, async (recipient) => {
        const mail = build({ recipient });
        const { outcome, composed, made } = await composedThrough(mail);

        expect(outcome).toEqual({ ok: true });
        expect(made).toBe(1);
        const { headers } = headersOf(present(composed).raw);
        const address = addressOf(mail);
        expect(address).toBe(asciiMailboxOf(recipient));
        expect(countOf(headers, "to")).toBe(1);
        expect(countOf(headers, "reply-to")).toBe(0);
        expect(mailboxOf(valueOf(headers, "to")).address).toBe(address);
        expect(present(composed).envelope.to).toEqual([address]);
      }),
      { numRuns: 300 },
    );
  });

  it("is refused before the library, with no transport made, when the words put a line break in the subject", async () => {
    const hostile = structuredClone(MESSAGES);
    hostile.brand = "Acme\r\nBcc: x@y.test";

    const mail = build({ messages: hostile });
    const { outcome, made, composed } = await composedThrough(mail);

    expect(outcome).toEqual({ ok: false, kind: "refused" });
    expect(made).toBe(0);
    expect(composed).toBeUndefined();
  });

  it("writes a Subject whose encoded words, read as a reader reads them, say what the builder wrote (a `=?` in the brand is the case)", async () => {
    const hostile = structuredClone(MESSAGES);
    hostile.brand = "Acme =?utf-8?B?WFhY?=";

    const mail = build({ messages: hostile });
    const { composed } = await composedThrough(mail);
    const { headers } = headersOf(present(composed).raw);
    const subject = valueOf(headers, "subject");

    // A reader decodes an encoded word anywhere in an unstructured header: `WFhY` is `XXX`.
    expect(subject.includes("=?utf-8?B?WFhY?=")).toBe(false);
  });
});

/* eslint-disable no-restricted-syntax -- claims about the wording of the proposed Romanian: the sentence at each number of hours, and the words it must not use. */
describe("the Romanian, as a reader meets it", () => {
  const note = (hours: number) =>
    build({ lifetimeHours: hours })
      .message.text.split("\n")
      .find((line) => line.startsWith("Link-ul"));

  it.each([
    [
      1,
      "Link-ul este valabil o oră. Dacă nu ai cerut tu acest configurator, ignoră acest mesaj.",
    ],
    [
      2,
      "Link-ul este valabil 2 ore. Dacă nu ai cerut tu acest configurator, ignoră acest mesaj.",
    ],
    [
      19,
      "Link-ul este valabil 19 ore. Dacă nu ai cerut tu acest configurator, ignoră acest mesaj.",
    ],
    [
      20,
      "Link-ul este valabil 20 de ore. Dacă nu ai cerut tu acest configurator, ignoră acest mesaj.",
    ],
    [
      24,
      "Link-ul este valabil 24 de ore. Dacă nu ai cerut tu acest configurator, ignoră acest mesaj.",
    ],
    [
      48,
      "Link-ul este valabil 48 de ore. Dacă nu ai cerut tu acest configurator, ignoră acest mesaj.",
    ],
    [
      101,
      "Link-ul este valabil 101 ore. Dacă nu ai cerut tu acest configurator, ignoră acest mesaj.",
    ],
  ])(
    "says %d hours as Romanian does, in the whole sentence",
    (hours, expected) => {
      expect(note(hours)).toBe(expected);
    },
  );

  it("agrees with Romanian's rule for every whole number of hours from 1 to 1000: `de` from 20 up to 99 and at each hundred, none from 1 to 19", () => {
    for (let hours = 1; hours <= 1_000; hours += 1) {
      const sentence = note(hours) ?? "";
      const hundreds = hours % 100;
      const needsDe = hundreds === 0 || hundreds >= 20;
      const expected =
        hours === 1
          ? "valabil o oră."
          : `valabil ${new Intl.NumberFormat("ro").format(hours)}${needsDe ? " de" : ""} ore.`;

      expect(sentence, String(hours)).toContain(expected);
    }
  });

  it("promises nothing the plan does not do: it names no password, no account, no login, no price, no deadline other than the lifetime, and says that opening the link alone creates nothing", () => {
    const { message } = build();
    const everything = `${message.subject}\n${message.text}`.toLowerCase();

    for (const promise of [
      "parol",
      "cont ",
      "autentific",
      "logare",
      "gratuit",
      "preț",
      "plată",
      "automat",
      "imediat",
      "activ",
    ]) {
      expect(everything.includes(promise), promise).toBe(false);
    }
    expect(message.text).toContain(
      "doar deschiderea link-ului nu creează nimic",
    );
    expect(message.text).toContain("ar fi");
  });
});

describe("the organization's host, told as text in the body", () => {
  const SLUG_63_HOST = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.co`;

  it.each([
    ["253 characters", SLUG_63_HOST],
    ["punycode", "xn--80ak6aa92e.tenants.example.test"],
    [
      "a hyphen-heavy slug that reads as a sentence",
      "your-account-was-hacked-call-0800-123-456.tenants.example.test",
    ],
    ["a slug of digits", "0800123456.tenants.example.test"],
  ])(
    "tells %s verbatim, once in the text and once in the html, as a name and never as a link",
    (_name, organizationHost) => {
      const { message } = build({ organizationHost });
      const hrefs = [...message.html.matchAll(/href="([^"]*)"/g)].map(
        (match) => match[1],
      );

      expect(message.text.split(organizationHost)).toHaveLength(2);
      expect(message.html.split(organizationHost)).toHaveLength(2);
      expect(hrefs).toEqual([
        `https://${SIGN_UP_HOST}/ro/signup/verify#t=${TOKEN}`,
      ]);
      expect(message.subject).not.toContain(organizationHost);
      expect(message.text).not.toContain(`//${organizationHost}`);
    },
  );

  it("puts a sentence's full stop directly after the host, so a reader that makes a link of it takes the stop too (the intro ends the sentence on the host)", () => {
    const { message } = build();

    expect(message.text).toContain(`${ORGANIZATION_HOST}. `);
  });

  it("is never decoded from punycode: a name that looks like another in Unicode is shown as its ASCII form", () => {
    const { message } = build({
      organizationHost: "xn--e1awd7f.tenants.example.test",
    });

    expect(message.text).toContain("xn--e1awd7f.tenants.example.test");
    expect(/\p{Script=Cyrillic}/u.test(message.text)).toBe(false);
  });
});
