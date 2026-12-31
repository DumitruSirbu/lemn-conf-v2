import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SIGN_UP_LIFETIME_HOURS } from "@lemnaria/persistence";

import {
  buildGmailMessage,
  type GmailMessageOptions,
} from "@/lib/server/mail/gmail-mail-sender";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import {
  buildSignUpVerificationMail,
  SignUpVerificationMailError,
  type SignUpVerificationMailInput,
} from "@/lib/server/mail/signup-verification-mail";
import { deployedCatalogueOf } from "@/lib/server/translations/translation-deployed";
import { PLATFORM_NAME } from "@/signup/platform-name";

import { drainAfterTasks, forgetAfterTasks } from "../support/after-queue";
import { freshPlatformCeilingStore } from "../support/platform-ceiling-store";
import {
  forgetMintedTokens,
  forgetSenders,
  mintedTokens,
  scheduling,
  senders,
  sentMails,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  stubSiteverify,
  stubSubmitEnvironment,
  submitPost,
  VALID_FORM,
} from "../support/signup-submit-world";
import { SIGNUP_HOST } from "../support/signup-surface-world";
import {
  forbidNetwork,
  releaseNetwork,
} from "../lib/server/mail/mail-test-support";

vi.mock("next/server", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.nextServerWithRefusableAfter(
    await original<typeof import("next/server")>(),
  );
});
vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.fakeMailSenderModule(
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>(),
  );
});
vi.mock("@/lib/server/account/email-token", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.emailTokenModule(
    await original<typeof import("@/lib/server/account/email-token")>(),
  );
});

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a (QA), plan section 10 (*The name*) and D15: the sign-up mail names the platform and never the shop, is
 * Romanian whatever the sign-up chose, and holds nothing the visitor typed but the address it is sent to; and the builder
 * refuses every input it cannot make a safe link from.
 */

const CONFIGURATION: MailConfiguration = {
  senderAddress: "Orders.Desk@Mail.Example.COM",
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: "inbox@example.com",
};

beforeEach(() => {
  forbidNetwork();
  stubSubmitEnvironment();
  stubSiteverify();
  captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
});

afterEach(() => {
  releaseNetwork();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let sequence = 0;
function freshPost(form: Readonly<Record<string, unknown>> = {}) {
  sequence += 1;
  return submitPost(
    {
      ...VALID_FORM,
      subdomain: `q${sequence.toString(36).padStart(5, "0")}`,
      email: `person${String(sequence)}@acme-mobila.example.test`,
      ...form,
    },
    {
      network: `10.${String((sequence >> 8) & 255)}.${String(sequence & 255)}.3`,
    },
  );
}

async function mailOf(form: Readonly<Record<string, unknown>> = {}) {
  const response = await route.POST(freshPost(form));
  await drainAfterTasks();
  const mails = sentMails();
  const sent = mails[mails.length - 1];
  return { response, sent, options: optionsOf(sent) };
}

function optionsOf(
  sent: ReturnType<typeof sentMails>[number] | undefined,
): GmailMessageOptions | undefined {
  return sent === undefined
    ? undefined
    : buildGmailMessage(sent.message, CONFIGURATION, sent.addressing);
}

describe("everything the mail is made of, for a sign-up in either language and under a shop's public origin", () => {
  it.each(["ro", "ru"] as const)(
    "is Romanian, from the platform, to one address, with a link on the configured host, for a sign-up whose default language is %s",
    async (defaultLanguage) => {
      vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "http://127.0.0.1:3000");

      const { response, sent, options } = await mailOf({
        languages: ["ro", "ru"],
        defaultLanguage,
      });

      expect(response.status).toBe(202);
      if (sent === undefined || options === undefined) {
        throw new Error("no mail was sent");
      }
      const wire = JSON.stringify({ message: sent.message, options });
      expect(wire).not.toMatch(/lemnaria/i);
      expect(/\p{Script=Cyrillic}/u.test(wire)).toBe(false);
      expect(sent.message.html).toContain('lang="ro"');
      expect(wire).toContain(`https://${SIGNUP_HOST}/ro/signup/verify#t=`);
      expect(wire).not.toContain("/ru/");
      expect(wire).not.toContain("127.0.0.1");
      expect(sent.message.subject).toContain(PLATFORM_NAME);
      expect(options.from).toEqual({
        name: PLATFORM_NAME,
        address: CONFIGURATION.senderAddress,
      });
      expect(options.subject).not.toMatch(/[\r\n]/);
      expect(
        Array.isArray(options.to) ? options.to : [options.to],
      ).toHaveLength(1);
      expect(options.replyTo).toBeUndefined();
      expect(sent.message.text).toContain(
        `${String(SIGN_UP_LIFETIME_HOURS)} de ore`,
      );
    },
  );

  it("takes a different link, a different key and a different token for every sign-up, and the token only once in each mail's text", async () => {
    for (let attempt = 0; attempt < 4; attempt += 1) await mailOf();

    const texts = sentMails().map(({ message }) => message.text);
    expect(new Set(mintedTokens).size).toBe(4);
    for (const [index, token] of mintedTokens.entries()) {
      expect(texts[index]?.split(token)).toHaveLength(2);
      expect(texts.filter((text) => text.includes(token))).toHaveLength(1);
    }
    expect(senders.made).toHaveLength(4);
  });
});

describe("nothing the visitor typed is in the mail, whatever the company name holds", () => {
  const MARKER = "ZQXMARK";
  const HOSTILE_SUFFIXES = [
    "<script>alert(1)</script>",
    '<a href="https://evil.example.test">x</a>',
    "&amp; &lt; &#x3C;",
    "{brand} {hours} {email} {0}",
    "'; DROP TABLE organization_signups; --",
    "${process.env.SECRET}",
    "%0d%0aBcc:%20victim@example.test",
    "Bcc: victim@example.test",
    "\\r\\n",
    "@",
    "😀",
  ] as const;

  const DISTINCTIVE_OF: Readonly<Record<string, readonly string[]>> = {
    "<script>alert(1)</script>": ["<script>", "alert(1)"],
    '<a href="https://evil.example.test">x</a>': ["evil.example.test"],
    "&amp; &lt; &#x3C;": ["&#x3C;", "&lt;"],
    "'; DROP TABLE organization_signups; --": ["DROP TABLE"],
    "${process.env.SECRET}": ["process.env"],
    "%0d%0aBcc:%20victim@example.test": ["%0d%0a", "victim@"],
    "Bcc: victim@example.test": ["Bcc:", "victim@"],
  };

  it.each(HOSTILE_SUFFIXES)(
    "a company name ending in %j appears in no part, and the mail's wire holds one recipient and no extra header",
    async (suffix) => {
      const { response, sent, options } = await mailOf({
        companyName: `${MARKER} ${suffix}`,
      });

      expect(response.status).toBe(202);
      const wire = JSON.stringify({ message: sent?.message, options });
      expect(wire).not.toContain(MARKER);
      for (const distinctive of DISTINCTIVE_OF[suffix] ?? []) {
        expect(wire).not.toContain(distinctive);
      }
      expect(Object.keys(options ?? {}).sort()).not.toContain("headers");
      expect(options?.subject).toBe(sent?.message.subject);
    },
  );

  it("holds, over any usable company name, no part of it in subject, text, html, sender name or key", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ minLength: 1, maxLength: 30 }),
        async (tail) => {
          // Every sent mail counts against the platform's one daily share, which the runs would otherwise use up.
          freshPlatformCeilingStore();

          const companyName = `${MARKER}${tail}`;
          const sentBefore = sentMails().length;

          const { response, sent, options } = await mailOf({ companyName });

          if (response.status === 400) return;
          expect(response.status).toBe(202);
          expect(sentMails().length).toBe(sentBefore + 1);
          const wire = JSON.stringify({ message: sent?.message, options });
          expect(wire).not.toContain(MARKER);
          expect(options?.from).toEqual({
            name: PLATFORM_NAME,
            address: CONFIGURATION.senderAddress,
          });
        },
      ),
      { numRuns: 80 },
    );
  });

  it("holds neither the slug nor the address in the subject, the text or the html", async () => {
    const { sent } = await mailOf({
      subdomain: "uniqueslugvalue",
      email: "Unique.Person@acme-mobila.example.test",
    });

    const parts = JSON.stringify(sent?.message);
    expect(parts).not.toMatch(/uniqueslugvalue|unique\.person|acme-mobila/i);
  });
});

/** A plain host of exactly `length` characters: three labels of 63, one of the rest and a one-letter top label. */
function hostOfLength(length: number): string {
  const fixed = [63, 63, 63].reduce((sum, label) => sum + label + 1, 0) + 2;
  const last = length - fixed;
  return [
    "a".repeat(63),
    "b".repeat(63),
    "c".repeat(63),
    "d".repeat(last),
    "e",
  ].join(".");
}

describe("the builder, handed what the route never hands it", () => {
  const MESSAGES = deployedCatalogueOf("ro") as Readonly<
    Record<string, unknown>
  >;
  const TOKEN = "A".repeat(43);
  const BASE: SignUpVerificationMailInput = {
    recipient: "person@acme-mobila.example.test",
    locale: "ro",
    token: TOKEN,
    signUpHost: "signup.tenants.example",
    lifetimeHours: SIGN_UP_LIFETIME_HOURS,
    messages: MESSAGES,
  };

  it.each([
    ["localhost", "localhost"],
    ["a name under localhost", "signup.localhost"],
    ["a single label", "signup"],
    ["upper case", "Signup.Tenants.Example"],
    ["a trailing dot", "signup.tenants.example."],
    ["a port", "signup.tenants.example:443"],
    ["a path", "signup.tenants.example/x"],
    ["userinfo", "evil@signup.tenants.example"],
    ["a query", "signup.tenants.example?x=1"],
    ["an address literal", "203.0.113.9"],
    ["a label of 64 characters", `${"a".repeat(64)}.example`],
    ["254 characters", hostOfLength(254)],
    ["a space", "signup tenants.example"],
    ["a Unicode name", `s${String.fromCharCode(0xee)}gnup.tenants.example`],
    ["the empty text", ""],
  ])("refuses a sign-up host that is %s", (_name, signUpHost) => {
    expect(() => buildSignUpVerificationMail({ ...BASE, signUpHost })).toThrow(
      SignUpVerificationMailError,
    );
  });

  it.each([
    ["not a number", Number.NaN],
    ["infinite", Number.POSITIVE_INFINITY],
    ["zero", 0],
    ["negative", -24],
    ["fractional", 0.5],
    ["text", "24" as unknown as number],
  ])("refuses a lifetime that is %s", (_name, lifetimeHours) => {
    expect(() =>
      buildSignUpVerificationMail({ ...BASE, lifetimeHours }),
    ).toThrow(SignUpVerificationMailError);
  });

  it.each([
    ["a name with a display part", "Person <person@acme-mobila.example.test>"],
    ["two addresses", "a@x.md,b@y.md"],
    ["a semicolon", "a@x.md;b@y.md"],
    ["a line break", "a@x.md\r\nBcc: b@y.md"],
    ["a quoted local part", '"a b"@x.md'],
    ["no domain", "person@"],
    ["not text", 7 as unknown as string],
  ])("refuses a recipient with %s", (_name, recipient) => {
    expect(() => buildSignUpVerificationMail({ ...BASE, recipient })).toThrow(
      SignUpVerificationMailError,
    );
  });

  it.each([
    ["empty", ""],
    ["42 characters", "A".repeat(42)],
    ["44 characters", "A".repeat(44)],
    ["a space inside", `${"A".repeat(20)} ${"A".repeat(22)}`],
    ["a fragment", `${"A".repeat(30)}#evil${"A".repeat(8)}`],
    ["markup", `${"A".repeat(40)}<b>`],
    ["a quote", `${"A".repeat(42)}"`],
    ["padding", `${"A".repeat(42)}=`],
    ["a Unicode letter", `${"A".repeat(42)}é`],
  ])("refuses a token that is %s, so no link carries it", (_name, token) => {
    expect(() => buildSignUpVerificationMail({ ...BASE, token })).toThrow();
  });

  it("refuses a catalogue missing a sentence, as the translator's own failure, so that nothing is held for a mail that cannot be made", () => {
    const withoutSignUp = Object.fromEntries(
      Object.entries(MESSAGES).filter(([name]) => name !== "signUp"),
    );

    expect(() =>
      buildSignUpVerificationMail({ ...BASE, messages: withoutSignUp }),
    ).toThrow();
  });

  it("writes an unknown locale as Romanian, and the link on that locale", () => {
    const { message } = buildSignUpVerificationMail({ ...BASE, locale: "xx" });

    expect(message.text).toContain(
      `https://signup.tenants.example/ro/signup/verify#t=${TOKEN}`,
    );
  });

  it("accepts a sign-up host of exactly 253 characters, and builds the link on it", () => {
    const signUpHost = hostOfLength(253);

    const { message } = buildSignUpVerificationMail({ ...BASE, signUpHost });

    expect(message.text).toContain(`https://${signUpHost}/ro/signup/verify#t=`);
  });

  it("is pure: the same input gives the same mail, byte for byte", () => {
    expect(buildSignUpVerificationMail(BASE)).toEqual(
      buildSignUpVerificationMail(BASE),
    );
  });
});
