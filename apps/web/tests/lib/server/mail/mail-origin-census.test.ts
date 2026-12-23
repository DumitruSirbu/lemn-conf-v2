import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { sourceFilesMatching } from "../server-source-support";

/**
 * M23 W2b S8, D14 (W2b's share of M-3): a census of every module of `apps/web/src` that names the deployment's mail
 * recipient, the deployment's public origin or the deployment's mail identity, with the reason each one may. The scan is
 * a pure function over a map of path to text, so the planted files below show it fails for a new reader. A reader that
 * is added later is added to `READERS` with its reason (W5's verification mail, which has no organization and uses the
 * sign-up host's origin, is the first one expected).
 */
type Files = Readonly<Record<string, string>>;

/** Each symbol the census follows, by the word that names it in the source. */
const SYMBOLS = {
  LEAD_NOTIFICATION_ADDRESS: /\bLEAD_NOTIFICATION_ADDRESS\w*/,
  LEMNARIA_PUBLIC_ORIGIN: /\bLEMNARIA_PUBLIC_ORIGIN\b/,
  PUBLIC_ORIGIN_VARIABLE: /\bPUBLIC_ORIGIN_VARIABLE\b/,
  readPublicOrigin: /\breadPublicOrigin\b/,
  isLoopbackPublicOrigin: /\bisLoopbackPublicOrigin\b/,
  publicOriginOfCanonicalHost: /\bpublicOriginOfCanonicalHost\b/,
  notificationAddress: /\bnotificationAddress\b/,
  deploymentIdentity:
    /\bDEPLOYMENT_(?:MAIL_IDENTITY|MAIL_RECIPIENT|SHOP_ADDRESSING)\b|\bkind:\s*"deployment"/,
} as const;
type Symbol = keyof typeof SYMBOLS;

interface Reader {
  readonly symbols: readonly Symbol[];
  readonly reason: string;
}

/** Every module that names a symbol, and why it may. A module absent here may name none of them. */
const READERS: Readonly<Record<string, Reader>> = {
  "lib/server/mail/mail-configuration.ts": {
    symbols: ["LEAD_NOTIFICATION_ADDRESS", "notificationAddress"],
    reason:
      "the name, the list, the usability rule and the read of the one inbox (D6); it is a recipient only through `deployment`",
  },
  "lib/server/mail/gmail-mail-sender.ts": {
    symbols: ["notificationAddress"],
    reason:
      "checks the configuration's address is usable for the `deployment` recipient; `to` is the resolved recipient's",
  },
  "lib/server/mail/smtp-mail-sender.ts": {
    symbols: ["notificationAddress"],
    reason: "imported by nothing (the W3 sender census pins it)",
  },
  "lib/server/public-origin-variable.ts": {
    symbols: ["LEMNARIA_PUBLIC_ORIGIN", "PUBLIC_ORIGIN_VARIABLE"],
    reason: "the variable's name",
  },
  "lib/server/public-origin.ts": {
    symbols: [
      "PUBLIC_ORIGIN_VARIABLE",
      "readPublicOrigin",
      "isLoopbackPublicOrigin",
      "publicOriginOfCanonicalHost",
    ],
    reason: "defines the three readers of an origin",
  },
  "lib/server/mail/mail-identity.ts": {
    symbols: ["deploymentIdentity"],
    reason: "defines the deployment's recipient, identity and addressing",
  },
  "lib/server/organization/organization-mail-identity.ts": {
    symbols: [
      "readPublicOrigin",
      "publicOriginOfCanonicalHost",
      "deploymentIdentity",
      "notificationAddress",
    ],
    reason:
      "the one module that resolves an organization's origin, recipient and identity, and the only one that passes the deployment's (D4)",
  },
  "lib/server/mail/fake-mail-sender.ts": {
    symbols: ["deploymentIdentity"],
    reason:
      "the fake's defaults, so a test that names no identity records the deployment's; it sends nothing",
  },
  "lib/server/contact/contact-availability.ts": {
    symbols: ["notificationAddress"],
    reason:
      "reads the organization's own settings field: whether any address can receive its notice (S5)",
  },
  "lib/server/contact/contact-mail-ports.ts": {
    symbols: ["PUBLIC_ORIGIN_VARIABLE", "readPublicOrigin"],
    reason:
      "the contact path's port of that name, answered from the identity; the variable is named only in the no-origin answer",
  },
  "lib/server/contact/contact-production-ports.ts": {
    symbols: ["readPublicOrigin"],
    reason: "the name of the port, whose value contact-mail-ports gives it",
  },
  "lib/server/contact/submit-contact.ts": {
    symbols: ["readPublicOrigin"],
    reason: "hands that port on to the notice's delivery",
  },
  "lib/server/contact/deliver-notice.ts": {
    symbols: ["readPublicOrigin"],
    reason: "calls that port for the notice's kitchen link",
  },
  "lib/server/translations/translation-handlers.ts": {
    symbols: ["PUBLIC_ORIGIN_VARIABLE", "readPublicOrigin"],
    reason:
      "reads a one-entry environment holding the fixed example origin, for a preview of an organization that has no origin (D13); never `process.env`",
  },
  "lib/server/account/turnstile-verification.ts": {
    symbols: [
      "LEMNARIA_PUBLIC_ORIGIN",
      "readPublicOrigin",
      "isLoopbackPublicOrigin",
    ],
    reason:
      "the expected hostname and the test-secret rule: unchanged until W5 (plan §5)",
  },
};

function codeOf(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "");
}

function readersOf(files: Files): Record<string, Symbol[]> {
  const found: Record<string, Symbol[]> = {};
  for (const [file, text] of Object.entries(files)) {
    const code = codeOf(text);
    const named = (Object.keys(SYMBOLS) as Symbol[]).filter((symbol) =>
      SYMBOLS[symbol].test(code),
    );
    if (named.length > 0) found[file] = named;
  }
  return found;
}

/** What is wrong with a tree: a module that names a symbol it has no reason for, or an entry that no longer names one. */
function violationsOf(files: Files): string[] {
  const found: string[] = [];
  for (const [file, named] of Object.entries(readersOf(files))) {
    const allowed = READERS[file]?.symbols ?? [];
    for (const symbol of named) {
      if (!allowed.includes(symbol)) found.push(`${file} names ${symbol}`);
    }
  }
  found.push(...passedOutsideTheIdentityModule(files));
  return found;
}

/** The deployment's recipient or identity handed to a factory or a fake, anywhere but the identity module. */
function passedOutsideTheIdentityModule(files: Files): string[] {
  return Object.entries(files)
    .filter(
      ([file, text]) =>
        !DEPLOYMENT_MAY_BE_NAMED_IN.includes(file) &&
        SYMBOLS.deploymentIdentity.test(codeOf(text)),
    )
    .map(([file]) => `${file} passes the deployment's recipient or identity`);
}

const DEPLOYMENT_MAY_BE_NAMED_IN = [
  "lib/server/mail/mail-identity.ts",
  "lib/server/organization/organization-mail-identity.ts",
  "lib/server/mail/fake-mail-sender.ts",
];

const SOURCE_ROOT = join(import.meta.dirname, "../../../../src");

function realTree(): Record<string, string> {
  return Object.fromEntries(
    sourceFilesMatching(/./).map((path) => [
      path,
      readFileSync(join(SOURCE_ROOT, path), "utf8"),
    ]),
  );
}

const TREE = realTree();

describe("every reader of the deployment's recipient, origin and identity, read from the source tree", () => {
  it("is exactly the readers the census lists, each for the symbols it gives a reason for", () => {
    expect(violationsOf(TREE)).toEqual([]);
  });

  it("lists no module that has stopped naming its symbols, so a reason never outlives its reader", () => {
    const stale = Object.entries(READERS).flatMap(([file, reader]) => {
      const named = readersOf(TREE)[file] ?? [];
      return reader.symbols
        .filter((symbol) => !named.includes(symbol))
        .map((symbol) => `${file} no longer names ${symbol}`);
    });

    expect(stale).toEqual([]);
  });

  it("gives every entry a reason", () => {
    for (const [file, reader] of Object.entries(READERS)) {
      expect(reader.reason.length, file).toBeGreaterThan(10);
    }
  });

  it("scans the whole tree: the reader modules are in it", () => {
    for (const file of Object.keys(READERS)) {
      expect(Object.keys(TREE), file).toContain(file);
    }
  });

  it("has no module outside the identity module that hands the deployment's recipient or identity on", () => {
    expect(passedOutsideTheIdentityModule(TREE)).toEqual([]);
  });

  it("reads the deployment's origin from an environment in the turnstile check, the identity module and the loopback rule alone", () => {
    const readers = Object.entries(TREE)
      .filter(([, text]) =>
        /\breadPublicOrigin\(\s*(?:process\.env|environment)\b/.test(
          codeOf(text),
        ),
      )
      .map(([file]) => file);

    expect(readers.sort()).toEqual([
      "lib/server/account/turnstile-verification.ts",
      "lib/server/organization/organization-mail-identity.ts",
      "lib/server/public-origin.ts",
    ]);
  });
});

describe("the census fails for a reader planted in a copy of the tree", () => {
  const PLANTED = "lib/server/mail/planted-reader.ts";

  function plantedWith(text: string): Files {
    return { ...TREE, [PLANTED]: text };
  }

  it.each([
    ["the inbox variable", 'process.env["LEAD_NOTIFICATION_ADDRESS"]'],
    ["the origin variable", 'process.env["LEMNARIA_PUBLIC_ORIGIN"]'],
    [
      "the origin reader",
      'import { readPublicOrigin } from "@/lib/server/public-origin"; readPublicOrigin(process.env);',
    ],
    ["the loopback reader", "isLoopbackPublicOrigin(process.env);"],
    ["the canonical host reader", "publicOriginOfCanonicalHost(host);"],
    ["the configuration's address", "configuration.notificationAddress;"],
    ["the deployment addressing", "createSender(DEPLOYMENT_SHOP_ADDRESSING);"],
    ["the deployment identity", "createSender(DEPLOYMENT_MAIL_IDENTITY);"],
    [
      "the deployment recipient as a literal",
      'createSender({ recipient: { kind: "deployment" } });',
    ],
  ])("for %s", (_name, text) => {
    const violations = violationsOf(plantedWith(text));

    expect(violations.filter((line) => line.startsWith(PLANTED))).not.toEqual(
      [],
    );
  });

  it("for an allowed module that names a symbol it has no reason for", () => {
    const file = "lib/server/translations/translation-handlers.ts";
    const planted = {
      ...TREE,
      [file]: `${TREE[file] ?? ""}\nconst leaked = DEPLOYMENT_SHOP_ADDRESSING;\n`,
    };

    expect(violationsOf(planted)).toContain(`${file} names deploymentIdentity`);
  });

  it("for a reader that is only in a comment, it does not: a comment reads nothing", () => {
    const violations = violationsOf(
      plantedWith("// readPublicOrigin(process.env) is what W5 will do"),
    );

    expect(violations.filter((line) => line.startsWith(PLANTED))).toEqual([]);
  });
});
