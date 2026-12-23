import { domainToASCII } from "node:url";

import type {
  HostDirectoryEntry,
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  buildGmailCustomerMessage,
  buildGmailMessage,
  UnusableMailIdentityError,
} from "@/lib/server/mail/gmail-mail-sender";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import type {
  DeliverableMailRecipient,
  MailSenderIdentity,
} from "@/lib/server/mail/mail-identity";
import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";
import {
  buildSmtpCustomerMessage,
  SMTP_STARTTLS_PORT,
  type SmtpMailSettings,
} from "@/lib/server/mail/smtp-mail-sender";
import { UnusableRecipientError } from "@/lib/server/mail/smtp-transport";
import { mailIdentityOf } from "@/lib/server/organization/organization-mail-identity";
import type { MailIdentityOutcome } from "@/lib/server/organization/organization-mail-identity";

import { forbidNetwork, releaseNetwork } from "./mail-test-support";

beforeEach(() => {
  forbidNetwork();
});
afterEach(releaseNetwork);

/**
 * M23 W2b mini-review, re-check. One address rule (`asciiMailboxOf`) is asked by the identity and by both adapters, and
 * what the identity resolves is handed on unchanged. Asked over addresses whose Unicode form and ASCII form straddle 254
 * characters: IDN labels (each character of which grows to several in the ASCII form), mathematical letters and
 * full-width letters (two UTF-16 units, or one, for one ASCII character), upper case, and local parts to the 64 limit.
 */
const SWEEP_SEED = 20_261_224;
const ADDRESS_LIMIT = 254;

const GMAIL: MailConfiguration = {
  senderAddress: "orders@mail.example.com",
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: "inbox@example.com",
};
const SMTP: SmtpMailSettings = {
  host: "smtp.example.com",
  port: SMTP_STARTTLS_PORT,
  user: "user",
  password: "secret-sentinel",
  fromAddress: "orders@mail.example.com",
  notificationAddress: "inbox@example.com",
};
const COPY = { key: "k/1", subject: "s", text: "t" } as const;

const ENTRY: HostDirectoryEntry = {
  organization: {
    id: 3 as OrganizationId,
    slug: "acme",
    kind: "manufacturer",
    displayName: "Acme",
    status: "active",
  },
  hosts: ["shop.acme.example"],
  isFallbackForUnmappedHosts: false,
  canonical: { kind: "host", host: "shop.acme.example" },
};

function identityOf(address: string): MailIdentityOutcome {
  const settings: OrganizationSettings = {
    locales: ["ro", "ru"],
    defaultLocale: "ru",
    displayName: "ignored",
    notificationAddress: address,
    usesDeploymentNotificationAddress: false,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: false,
  };
  return mailIdentityOf({
    entry: ENTRY,
    settings: { status: "read", settings },
    environment: {},
  });
}

type Resolved = Extract<MailIdentityOutcome, { kind: "resolved" }>;

function resolvedOf(address: string): Resolved["identity"] {
  const outcome = identityOf(address);
  if (outcome.kind !== "resolved") throw new Error("the identity refused");
  return outcome.identity;
}

/** What the identity says of an address, and what both adapters then do with what it says. */
function checkTheIdentityAndTheAdapters(address: string): "address" | "none" {
  const { addressing } = resolvedOf(address);
  const { recipient, identity } = addressing;
  const ascii = asciiMailboxOf(address);
  if (recipient.kind === "none") {
    expect(ascii, "the one rule answers as the identity did").toBeUndefined();
    expect(() =>
      buildGmailCustomerMessage({ ...COPY, recipient: address }, GMAIL, {
        kind: "deployment",
      }),
    ).toThrow(UnusableRecipientError);
    expect(() =>
      buildSmtpCustomerMessage({ ...COPY, recipient: address }, SMTP),
    ).toThrow(UnusableRecipientError);
    expect(() =>
      buildGmailCustomerMessage({ ...COPY, recipient: "a@b.example" }, GMAIL, {
        kind: "organization",
        displayName: "Acme",
        replyTo: address,
      }),
    ).toThrow(UnusableMailIdentityError);
    return "none";
  }
  if (recipient.kind !== "address") throw new Error("a deployment recipient");
  expect(recipient.address).toBe(ascii);
  checkAccepted(recipient.address, address, recipient, identity);
  return "address";
}

function checkAccepted(
  resolved: string,
  stored: string,
  recipient: DeliverableMailRecipient,
  identity: Resolved["identity"]["addressing"]["identity"],
): void {
  expect(resolved).toMatch(/^[\u0021-\u007e]+$/);
  expect(resolved.length).toBeLessThanOrEqual(ADDRESS_LIMIT);
  expect(asciiMailboxOf(resolved), "a fixed point of the rule").toBe(resolved);
  const shop = buildGmailMessage(COPY, GMAIL, { recipient, identity });
  expect(shop.to).toBe(resolved);
  expect(shop.replyTo).toBe(resolved);
  const forCustomer = (given: string) => ({ ...COPY, recipient: given });
  const customerIdentity: MailSenderIdentity = {
    kind: "organization",
    displayName: "Acme",
    replyTo: resolved,
  };
  expect(
    buildGmailCustomerMessage(forCustomer(resolved), GMAIL, customerIdentity)
      .to,
  ).toBe(resolved);
  expect(buildSmtpCustomerMessage(forCustomer(resolved), SMTP).to).toBe(
    resolved,
  );
  expect(buildSmtpCustomerMessage(forCustomer(stored), SMTP).to).toBe(resolved);
  expect(
    buildGmailCustomerMessage(forCustomer(stored), GMAIL, customerIdentity).to,
  ).toBe(resolved);
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");
const LABEL_CHARACTERS = [
  ...LETTERS,
  ..."0123456789".split(""),
  "\u00e9",
  "\u00fc",
  "\u00df",
  "\u0436",
  "\u65e5",
  "\u672c",
  "\u{1d431}",
  "\uff58",
  "\u00c9",
  "\u0416",
];

const mixedLabel = (maxLength: number) =>
  fc
    .array(fc.constantFrom(...LABEL_CHARACTERS), {
      minLength: 1,
      maxLength,
    })
    .map((characters) => characters.join(""))
    .filter((text) => !text.startsWith("-"));

/** Two UTF-16 units that the written form folds to one ASCII letter, so a stored address is longer than its form. */
const mathematicalLabel = fc
  .array(fc.constantFrom("\u{1d431}", "\u{1d41a}"), {
    minLength: 20,
    maxLength: 40,
  })
  .map((characters) => characters.join(""));

const label = (maxLength: number) =>
  fc.oneof(
    { weight: 3, arbitrary: mixedLabel(maxLength) },
    { weight: 1, arbitrary: mathematicalLabel },
  );

/** A domain of 1 to 30 labels, the last of letters, whose Unicode and ASCII forms sit on either side of the limit. */
const domainArbitrary = fc
  .tuple(
    fc.array(label(40), { minLength: 4, maxLength: 29, size: "max" }),
    fc.array(fc.constantFrom(...LETTERS), { minLength: 2, maxLength: 8 }),
  )
  .map(([labels, tld]) => [...labels, tld.join("")].join("."));

const localPartArbitrary = fc
  .array(fc.constantFrom(..."abcxyz0189._+-".split("")), {
    minLength: 1,
    maxLength: 64,
  })
  .map((characters) => characters.join(""))
  .filter((text) => /^[a-z0-9+_-]/.test(text) && /[a-z0-9+_-]$/.test(text))
  .filter((text) => !text.includes(".."));

describe("an address the identity resolves, and the two adapters", () => {
  it("is taken unchanged by the Gmail shop builder, the Gmail customer builder and the SMTP customer builder, and one that the identity gives no recipient to is refused by all of them", () => {
    const tally = {
      address: 0,
      none: 0,
      unicodeLongerThanAscii: 0,
      asciiLongerThanUnicode: 0,
      nearLimit: 0,
    };

    fc.assert(
      fc.property(localPartArbitrary, domainArbitrary, (local, domain) => {
        const address = `${local}@${domain}`;
        tally[checkTheIdentityAndTheAdapters(address)] += 1;
        const ascii = `${local}@${domainToASCII(domain)}`;
        if (address.length > ascii.length) tally.unicodeLongerThanAscii += 1;
        if (ascii.length > address.length) tally.asciiLongerThanUnicode += 1;
        if (Math.abs(ascii.length - ADDRESS_LIMIT) <= 12) tally.nearLimit += 1;
      }),
      { seed: SWEEP_SEED, numRuns: 3_000 },
    );

    expect(tally.address).toBeGreaterThan(300);
    expect(tally.none).toBeGreaterThan(300);
    expect(tally.unicodeLongerThanAscii).toBeGreaterThan(20);
    expect(tally.asciiLongerThanUnicode).toBeGreaterThan(300);
    expect(tally.nearLimit).toBeGreaterThan(30);
  });
});

describe("the limit, stepped one character at a time", () => {
  const LOCAL = "user";
  const CJK_LABEL = "\u65e5\u672c\u8a9e\u306e\u540d\u524d\u3068\u3057\u3066";

  function expectedByTheLimit(domain: string): boolean {
    const asciiDomain = domainToASCII(domain);
    return (
      asciiDomain !== "" &&
      asciiDomain.length <= 253 &&
      asciiDomain.split(".").every((part) => part.length <= 63) &&
      LOCAL.length + 1 + asciiDomain.length <= ADDRESS_LIMIT
    );
  }

  it.each([1, 2, 3, 4, 5, 6, 7])(
    "with %i IDN labels and an ASCII label of 1 to 63 characters, the identity gives a recipient exactly when the ASCII form is 254 or fewer, and the answer flips once",
    (labels) => {
      const decisions: boolean[] = [];
      const lengthsAtTheFlip: number[] = [];

      for (let pad = 1; pad <= 63; pad += 1) {
        const domain = `${Array.from({ length: labels }, () => CJK_LABEL).join(".")}.${"p".repeat(pad)}.example`;
        const address = `${LOCAL}@${domain}`;

        const answer = checkTheIdentityAndTheAdapters(address);

        expect(
          answer === "address",
          `${String(labels)} labels, pad ${String(pad)}`,
        ).toBe(expectedByTheLimit(domain));
        decisions.push(answer === "address");
        if (decisions.length > 1 && decisions.at(-2) !== decisions.at(-1)) {
          lengthsAtTheFlip.push(`${LOCAL}@${domainToASCII(domain)}`.length);
        }
      }

      expect(lengthsAtTheFlip.length).toBeLessThanOrEqual(1);
      if (lengthsAtTheFlip.length === 1) {
        expect(lengthsAtTheFlip[0]).toBe(ADDRESS_LIMIT + 1);
      }
    },
  );

  it("reaches both sides of the limit in that sweep, so the flip is real", () => {
    const sides = new Set<string>();

    for (let pad = 1; pad <= 63; pad += 1) {
      for (const labels of [4, 5, 6]) {
        const domain = `${Array.from({ length: labels }, () => CJK_LABEL).join(".")}.${"p".repeat(pad)}.example`;
        sides.add(expectedByTheLimit(domain) ? "inside" : "outside");
      }
    }

    expect([...sides].sort()).toEqual(["inside", "outside"]);
  });

  it("judges the written form, not the stored one: an address over 254 UTF-16 units of mathematical letters is one, and one under 254 of CJK letters that is longer in ASCII is not", () => {
    const mathematical = "\u{1d431}".repeat(60);
    const stored = `${LOCAL}@${[mathematical, mathematical, mathematical, mathematical, "com"].join(".")}`;
    const cjkLabels: string[] = [];
    while (
      `${LOCAL}@${domainToASCII([...cjkLabels, "com"].join("."))}`.length <=
      ADDRESS_LIMIT
    ) {
      cjkLabels.push(CJK_LABEL);
    }
    const cjkStored = `${LOCAL}@${[...cjkLabels, "com"].join(".")}`;

    expect(stored.length).toBeGreaterThan(ADDRESS_LIMIT);
    expect(checkTheIdentityAndTheAdapters(stored)).toBe("address");
    expect(cjkStored.length).toBeLessThan(ADDRESS_LIMIT);
    expect(checkTheIdentityAndTheAdapters(cjkStored)).toBe("none");
  });

  it("keeps the local part as given, case and all, and writes the domain in lower case", () => {
    const address = "First.Last+Tag@B\u00dcCHER.Example";

    const { recipient } = resolvedOf(address).addressing;

    expect(recipient).toEqual({
      kind: "address",
      address: "First.Last+Tag@xn--bcher-kva.example",
    });
  });
});

describe("the identity's own addresses are written in the rule's form for the Reply-To as well", () => {
  it("hands the very string the recipient has as the Reply-To of an organization identity", () => {
    fc.assert(
      fc.property(localPartArbitrary, domainArbitrary, (local, domain) => {
        const { addressing } = resolvedOf(`${local}@${domain}`);

        if (addressing.recipient.kind === "address") {
          expect(addressing.identity).toEqual({
            kind: "organization",
            displayName: "Acme",
            replyTo: addressing.recipient.address,
          });
        } else {
          expect(addressing.identity).toEqual({
            kind: "organization",
            displayName: "Acme",
          });
        }
      }),
      { seed: SWEEP_SEED, numRuns: 1_500 },
    );
  });
});
