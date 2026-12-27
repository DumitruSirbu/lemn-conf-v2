import { describe, expect, it } from "vitest";

import { AccountMailLinkError } from "@/lib/server/mail/account-mail-messages";
import {
  buildSignUpVerificationMail,
  SIGN_UP_VERIFICATION_MAIL_KEYS,
  SignUpVerificationMailError,
  type SignUpVerificationMailInput,
} from "@/lib/server/mail/signup-verification-mail";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import { PLATFORM_NAME } from "@/signup/platform-name";
import proposals from "@/signup/signup-message-proposals.json";

// eslint-disable-next-line no-restricted-imports -- the sign-up lifetime is persistence's and not exported from its entry point; the mail is held to the same figure.
import { SIGN_UP_LIFETIME_HOURS } from "../../../../../../packages/persistence/src/provisioning-sign-up-store";
import { leafAt, type Catalogue } from "../../../support/catalogues";
import { readSource } from "../server-source-support";

// The sign-up verification mail: a pure builder with no route and no sender (`signup-verification-delivery.ts` calls it). Its words are the approved
// proposals, which the tests merge into the published catalogue the way a caller will; the catalogue holds the same words.
const TOKEN = "Zx9_-".repeat(8) + "abc";
const SIGN_UP_HOST = "signup.example.test";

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

/** The catalogue with some of the `signUp.mail` words replaced, and nothing else changed. */
function withMailWords(words: Record<string, string>): Record<string, unknown> {
  const { signUp } = MESSAGES as { signUp: { mail: Record<string, string> } };
  return {
    ...MESSAGES,
    signUp: { ...signUp, mail: { ...signUp.mail, ...words } },
  };
}

const INPUT: SignUpVerificationMailInput = {
  recipient: "owner@acme.example.test",
  locale: "ro",
  token: TOKEN,
  signUpHost: SIGN_UP_HOST,
  lifetimeHours: SIGN_UP_LIFETIME_HOURS,
  messages: MESSAGES,
};

const build = (change: Partial<SignUpVerificationMailInput> = {}) =>
  buildSignUpVerificationMail({ ...INPUT, ...change });

const LINK = `https://${SIGN_UP_HOST}/ro/signup/verify#t=${TOKEN}`;

function occurrencesOf(text: string, part: string): number {
  return text.split(part).length - 1;
}

describe("the link", () => {
  it("is the sign-up host, the locale, the verify page and the token after `#t=`, the form the account pages read", () => {
    const { message } = build();

    expect(message.text.split("\n")).toContain(LINK);
    expect(message.html).toContain(`<a href="${LINK}"`);
    expect(message.html).toContain(`<br>${LINK}</p>`);
  });

  it("has no query and no path beyond the verify page, and carries the token in no other place", () => {
    const { message, addressing } = build();
    const everywhere = [message.subject, message.text, message.html];

    expect(occurrencesOf(message.text, TOKEN)).toBe(1);
    expect(occurrencesOf(message.html, TOKEN)).toBe(2);
    expect(occurrencesOf(message.html, `#t=${TOKEN}`)).toBe(2);
    expect(everywhere.join("\n")).not.toMatch(/\?t=|\?token|[?&]t=/);
    expect(message.subject).not.toContain(TOKEN);
    expect(JSON.stringify(addressing)).not.toContain(TOKEN);
  });

  it("has no preheader and no hidden text for the token to hide in, and the title is the subject", () => {
    const { message } = build();

    expect(message.html).not.toMatch(
      /display:\s*none|visibility:\s*hidden|font-size:\s*0/,
    );
    expect(message.html).toContain(`<title>${message.subject}</title>`);
  });

  it("is written in the language served, and in the default one for a language that is not", () => {
    expect(build({ locale: "ru" }).message.text).toContain(
      `https://${SIGN_UP_HOST}/ru/signup/verify#t=${TOKEN}`,
    );
    expect(build({ locale: "xx" }).message.text).toContain(LINK);
    expect(build({ locale: "../x" }).message.text).toContain(LINK);
  });

  it.each([
    ["empty", ""],
    ["one character short", TOKEN.slice(1)],
    ["one character long", `${TOKEN}a`],
    ["with a slash", `${TOKEN.slice(1)}/`],
    ["with a hash", `${TOKEN.slice(1)}#`],
    ["with a question mark", `${TOKEN.slice(1)}?`],
    ["with an angle bracket", `${TOKEN.slice(1)}<`],
    ["with a quote", `${TOKEN.slice(1)}"`],
    ["with a line break", `${TOKEN.slice(1)}\n`],
    ["with a space", `${TOKEN.slice(1)} `],
    ["padded", ` ${TOKEN.slice(2)} `],
  ])(
    "refuses a token that is %s, and the refusal holds neither the token nor a host",
    (_name, token) => {
      let thrown: unknown;
      try {
        build({ token });
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(AccountMailLinkError);
      const text = (thrown as Error).message;
      expect(token === "" || !text.includes(token)).toBe(true);
      expect(text).not.toContain(SIGN_UP_HOST);
    },
  );
});

describe("the hosts", () => {
  const HOSTILE_HOSTS = [
    ["empty", ""],
    ["one label", "signup"],
    ["localhost", "localhost"],
    ["under localhost", "lemnaria.localhost"],
    ["with a port", "signup.example.test:8443"],
    ["with a path", "signup.example.test/x"],
    ["with a query", "signup.example.test?next=1"],
    ["with a fragment", "signup.example.test#x"],
    ["with userinfo", "me@signup.example.test"],
    ["with a scheme", "https://signup.example.test"],
    ["in upper case", "Signup.example.test"],
    ["with a space", " signup.example.test"],
    ["with a trailing dot", "signup.example.test."],
    ["with a line break", "signup.example.test\nBcc: x@y.test"],
    ["with markup", 'signup.example.test"><b>'],
    ["an address", "10.0.0.1"],
    ["not text", 7],
  ] as const;

  it.each(HOSTILE_HOSTS)(
    "refuses a sign-up host that is %s, naming the field and not the value",
    (_name, signUpHost) => {
      const attempt = () => build({ signUpHost: signUpHost as string });

      expect(attempt).toThrow(SignUpVerificationMailError);
      expect(attempt).toThrow(/signUpHost/);
      expect(attempt).not.toThrow(/Bcc|<b>|10\.0/);
    },
  );
});

describe("the recipient and the identity", () => {
  it("goes to the one address, under the platform's own name and no Reply-To, handed back with the message", () => {
    const result = build();

    expect(result.addressing).toEqual({
      recipient: { kind: "address", address: "owner@acme.example.test" },
      identity: { kind: "organization", displayName: PLATFORM_NAME },
    });
    expect(PLATFORM_NAME).toBe("Furniture Builder");
    expect(Object.keys(result).sort()).toEqual(["addressing", "message"]);
  });

  it("never says the deployed shop's name, in the subject, the text, the html or the sender, whatever the catalogue's brand is", () => {
    const { message, addressing } = build({
      messages: { ...MESSAGES, brand: "Lemnaria" },
    });

    const everything = JSON.stringify([message, addressing]);

    expect(everything).not.toMatch(/lemnaria/i);
    expect(message.subject).toContain(PLATFORM_NAME);
    expect(message.text).toContain(`configurator ${PLATFORM_NAME}`);
    expect(message.html).toContain(
      `Trimis din configuratorul ${PLATFORM_NAME}`,
    );
  });

  it("reads no brand from the catalogue: another brand there, or none, makes the same mail", () => {
    const withoutBrand = Object.fromEntries(
      Object.entries(MESSAGES).filter(([name]) => name !== "brand"),
    );

    expect(build({ messages: { ...MESSAGES, brand: "Another" } })).toEqual(
      build(),
    );
    expect(build({ messages: withoutBrand })).toEqual(build());
  });

  it.each([
    ["empty", ""],
    ["two addresses", "a@b.test, c@d.test"],
    ["a display name", "Acme <a@b.test>"],
    ["a line break and a header", "a@b.test\r\nBcc: x@y.test"],
    ["no domain", "owner"],
    ["not text", 7],
  ])("refuses a recipient that is %s", (_name, recipient) => {
    expect(() => build({ recipient: recipient as string })).toThrow(
      /recipient/,
    );
  });
});

describe("the lifetime", () => {
  it("is the figure passed in, and the persistence constant's figure is the one that reads 24", () => {
    expect(SIGN_UP_LIFETIME_HOURS).toBe(24);
    expect(build().message.text).toContain("24 de ore");
    expect(
      readSource("lib/server/mail/signup-verification-mail.ts"),
    ).not.toMatch(/\b24\b|SIGN_UP_LIFETIME/);
  });

  it.each([
    [1, "1"],
    [2, "2 ore"],
    [12, "12 ore"],
    [20, "20 de ore"],
    [48, "48 de ore"],
  ])("tells %i hours in Romanian's plural", (hours, expected) => {
    const { text } = build({ lifetimeHours: hours }).message;

    if (expected === "1") {
      expect(text).not.toMatch(/\b1 /);
    } else {
      expect(text).toContain(expected);
    }
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "24"])(
    "refuses %j as a lifetime",
    (lifetimeHours) => {
      expect(() => build({ lifetimeHours: lifetimeHours as number })).toThrow(
        /lifetimeHours/,
      );
    },
  );
});

describe("nothing the visitor typed", () => {
  it("has no member for one: the input's members are exactly the ones listed", () => {
    const source = readSource("lib/server/mail/signup-verification-mail.ts");
    const declaration =
      /export interface SignUpVerificationMailInput \{([\s\S]*?)\n\}/.exec(
        source,
      )?.[1];
    const members = [...(declaration ?? "").matchAll(/readonly (\w+):/g)].map(
      (match) => match[1],
    );

    expect(members).toEqual([
      "recipient",
      "locale",
      "token",
      "signUpHost",
      "lifetimeHours",
      "messages",
    ]);
  });

  it("writes nothing of a company name, a slug or an organization host that is handed over anyway", () => {
    const typed =
      "Acme Mobila <b>SRL</b> acme-mobila-srl acme-mobila-srl.tenants.example.test";
    const planted = {
      ...INPUT,
      companyName: typed,
      displayName: typed,
      slug: "acme-mobila-srl",
      organizationHost: "acme-mobila-srl.tenants.example.test",
    } as SignUpVerificationMailInput;

    const result = buildSignUpVerificationMail(planted);

    expect(JSON.stringify(result)).not.toMatch(/mobila|srl|tenants/i);
    expect(result).toEqual(build());
  });
});

describe("the html", () => {
  it("escapes what the words carry, in the body and in the title, and the text does not", () => {
    const hostile = 'A & B "C" > D';
    const { message } = build({
      messages: withMailWords({ subject: hostile, intro: hostile }),
    });

    expect(message.html).not.toContain(hostile);
    expect(message.html).toContain("A &amp; B &quot;C&quot; &gt; D");
    expect(message.html).toContain(
      `<title>${message.subject.replace("&", "&amp;").replace(/"/g, "&quot;").replace(">", "&gt;")}</title>`,
    );
    expect(message.text).toContain(hostile);
    expect(message.subject).toBe(hostile);
  });

  it("is one document in the account mails' layout, in the mail's language", () => {
    const { html } = build().message;

    expect(html.startsWith('<!DOCTYPE html><html lang="ro">')).toBe(true);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html.match(/<a /g)).toHaveLength(1);
  });
});

describe("the words", () => {
  const PUBLISHED = ["accountMail.noReply", "accountMail.linkFallback"];

  function without(
    dottedKey: string,
    node: Record<string, unknown> = MESSAGES,
  ): Record<string, unknown> {
    const [head = "", ...rest] = dottedKey.split(".");
    const kept = Object.entries(node).filter(
      ([name]) => name !== head || rest.length > 0,
    );
    return Object.fromEntries(
      kept.map(([name, value]) =>
        name === head
          ? [name, without(rest.join("."), value as Record<string, unknown>)]
          : [name, value],
      ),
    );
  }

  it("are the proposals under `signUp.mail`, exactly the keys the builder reads: none missing and none unused", () => {
    expect(MAIL_WORDS.map(({ key }) => key).sort()).toEqual(
      [...SIGN_UP_VERIFICATION_MAIL_KEYS].sort(),
    );
  });

  it.each([...SIGN_UP_VERIFICATION_MAIL_KEYS, ...PUBLISHED])(
    "cannot be written without %s, so the builder reads it",
    (key) => {
      expect(() => build({ messages: without(key) })).toThrow();
    },
  );

  it("are the Romanian catalogue's own leaves, word for word, and the Russian ones are drafts in Cyrillic", () => {
    for (const { key, ro: text } of MAIL_WORDS) {
      expect(leafAt(roMessages, key), key).toBe(text);
      const russian = leafAt(ruMessages as Catalogue, key);
      expect(/\p{Script=Cyrillic}/u.test(russian ?? ""), key).toBe(true);
    }
  });

  it("make the same mail from the catalogue itself as from the proposals", () => {
    expect(build({ messages: roMessages }).message).toEqual(build().message);
  });

  it("say what the link does, how long it lasts, and who may ignore it, in this order: the intro, the action and the note", () => {
    const { text } = build().message;
    const at = (part: string) => text.indexOf(part);
    const words = Object.fromEntries(
      MAIL_WORDS.map(({ key, ro }) => [key, ro]),
    ) as Record<string, string>;

    expect(at(LINK)).toBeGreaterThan(0);
    expect(at("24 de ore")).toBeGreaterThan(at(LINK));
    expect(words["signUp.mail.note"]).toContain("{hours");
  });
});

describe("the module", () => {
  const source = readSource("lib/server/mail/signup-verification-mail.ts");
  const code = source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("imports nothing that reads the environment, a store or the request", () => {
    const specifiers = [...code.matchAll(/from "([^"]+)"/g)].map(
      (match) => match[1],
    );

    expect(specifiers.sort()).toEqual([
      "@/lib/server/mail/account-mail-messages",
      "@/lib/server/mail/mail-identity",
      "@/lib/server/mail/plain-mailbox",
      "@/signup/platform-name",
      "next-intl",
    ]);
    expect(code).not.toMatch(
      /process\.env|\bfetch\(|\bheaders\(|\bcookies\(|NextRequest|persistence|neon|Date\.now|new Date/,
    );
  });
});
