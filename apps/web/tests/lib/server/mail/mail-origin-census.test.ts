import { describe, expect, it } from "vitest";

import {
  codeOf,
  readersOf,
  realTree,
  SYMBOLS,
  type Files,
  type Symbol,
} from "./mail-origin-census-scan";

/**
 * A census of every module of `apps/web/src`, and of the configurations and scripts of `apps/web` that can import it,
 * that names the deployment's mail recipient, the deployment's public origin or the deployment's mail identity, with
 * the reason each one may. The scan (`mail-origin-census-scan.ts`) is a pure function over a map of path to text, so
 * the planted files below show it fails for a new reader. A reader that is added later is added to `READERS` with its
 * reason. The verification mail of sign-up was expected to be the first; it is none, since it goes out under the
 * platform's own name with a link on the sign-up host its caller read, and names nothing of the deployment's (the last
 * test of the real tree holds it, and the delivery and the submit that call it, to that). Names assembled at run time and imports whose specifier is computed are not seen.
 */
interface Reader {
  readonly symbols: readonly Symbol[];
  readonly reason: string;
}

/** Every module that names a symbol, and why it may. A module absent here may name none of them. */
const READERS: Readonly<Record<string, Reader>> = {
  "lib/server/mail/mail-configuration.ts": {
    symbols: ["LEAD_NOTIFICATION_ADDRESS", "notificationAddress"],
    reason:
      "the name, the list, the usability rule and the read of the one inbox; it is required of the deployment and is a recipient only through `deployment`",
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
      "publicOriginHost",
    ],
    reason:
      "the one module that resolves an organization's origin, visitor host, recipient and identity, and the only one that passes the deployment's",
  },
  "lib/server/mail/fake-mail-sender.ts": {
    symbols: ["deploymentIdentity"],
    reason:
      "the fake's defaults, so a test that names no identity records the deployment's; it sends nothing",
  },
  "lib/server/contact/contact-availability.ts": {
    symbols: ["notificationAddress"],
    reason:
      "reads the organization's own settings field: whether any address can receive its notice",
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
      "reads a one-entry environment holding the fixed example origin, for a preview of an organization that has no origin; never `process.env`",
  },
  "../vitest.config.ts": {
    symbols: ["LEMNARIA_PUBLIC_ORIGIN"],
    reason:
      "sets the deployment's variable for every test, to a value that says it is inherited from the shell; it reads nothing",
  },
  "../playwright.signup-journey.config.ts": {
    symbols: ["LEAD_NOTIFICATION_ADDRESS", "PUBLIC_ORIGIN_VARIABLE"],
    reason:
      "sets both to invented values for the sign-up journey's own server, whose mail goes to a local double; it reads neither",
  },
  "lib/server/account/account-log.ts": {
    symbols: ["publicOriginHost"],
    reason: "declares the type of a visitor's host; it makes none",
  },
  "lib/server/account/turnstile-verification.ts": {
    symbols: [
      "LEMNARIA_PUBLIC_ORIGIN",
      "readPublicOrigin",
      "isLoopbackPublicOrigin",
      "publicOriginHost",
    ],
    reason:
      "the deployment's host, which siteverify must report for Lemnaria and for any organization whose settings cannot be read, and the test-secret rule; a caller that names a host of its own (an organization, the sign-up host) does not use it",
  },
};

/** What is wrong with a tree: a module that names a symbol it has no reason for. */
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
        SYMBOLS.deploymentIdentity.test(codeOf(file, text)),
    )
    .map(([file]) => `${file} passes the deployment's recipient or identity`);
}

const DEPLOYMENT_MAY_BE_NAMED_IN = [
  "lib/server/mail/mail-identity.ts",
  "lib/server/organization/organization-mail-identity.ts",
  "lib/server/mail/fake-mail-sender.ts",
];

const TREE = realTree();

describe("every reader of the deployment's recipient, origin and identity, read from the source tree", () => {
  it("is exactly the readers the census lists, each for the symbols it gives a reason for", () => {
    expect(violationsOf(TREE)).toEqual([]);
  });

  it("lists no module that has stopped naming its symbols, so a reason never outlives its reader", () => {
    const readers = readersOf(TREE);
    const stale = Object.entries(READERS).flatMap(([file, reader]) => {
      const named = readers[file] ?? [];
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

  it("holds the sign-up verification mail and the submit that sends it to none of the deployment's names: the platform's own name, a link on the sign-up host", () => {
    const signUpPath = [
      "lib/server/mail/signup-verification-mail.ts",
      "lib/server/signup/submit-sign-up.ts",
      "lib/server/signup/signup-verification-delivery.ts",
    ];

    for (const file of signUpPath) {
      expect(TREE, file).toHaveProperty([file]);
      expect(readersOf({ [file]: TREE[file] ?? "" }), file).toEqual({});
    }
    expect(
      readersOf({
        "lib/server/signup/signup-verification-delivery.ts": `${TREE["lib/server/signup/signup-verification-delivery.ts"] ?? ""}\nreadPublicOrigin(process.env);`,
      }),
    ).toEqual({
      "lib/server/signup/signup-verification-delivery.ts": ["readPublicOrigin"],
    });
  });

  it("has no module outside the identity module that hands the deployment's recipient or identity on", () => {
    expect(passedOutsideTheIdentityModule(TREE)).toEqual([]);
  });

  it("reads the deployment's origin from an environment in the turnstile check, the identity module and the loopback rule alone", () => {
    const readers = Object.entries(TREE)
      .filter(([file, text]) =>
        /\breadPublicOrigin\(\s*(?:process\.env|environment)\b/.test(
          codeOf(file, text),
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
    [
      "the deployment recipient in single quotes",
      "createSender({ recipient: { kind: 'deployment' } });",
    ],
    [
      "the deployment recipient with a space before the colon",
      'createSender({ recipient: { kind : "deployment" } });',
    ],
    [
      "the deployment recipient under a quoted key",
      'createSender({ recipient: { "kind": "deployment" } });',
    ],
    [
      "the deployment recipient as a computed key",
      'createSender({ recipient: { ["kind"]: "deployment" } });',
    ],
    [
      "a Turnstile check that expects the deployment's host",
      'verifyTurnstile({ scope, expectedHost: { kind: "public-origin" }, token, expectedAction });',
    ],
    [
      "a reader after a mime wildcard in a string",
      'const accept = "image/*";\nreadPublicOrigin(process.env);\n/** doc */',
    ],
    [
      "a reader after a protocol-relative url on the same line",
      'const cdn = "//cdn.example/x.js"; readPublicOrigin(process.env);',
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

  it.each([
    ["a configuration of the app", "../planted.config.ts"],
    ["a script", "../scripts/planted.mjs"],
  ])("for a reader in %s, outside src", (_name, file) => {
    const violations = violationsOf({
      ...TREE,
      [file]: 'const origin = process.env["LEMNARIA_PUBLIC_ORIGIN"];',
    });

    expect(violations).toContain(`${file} names LEMNARIA_PUBLIC_ORIGIN`);
  });

  it("for a reader that is only in a comment, it does not: a comment reads nothing", () => {
    const violations = violationsOf(
      plantedWith(
        "// readPublicOrigin(process.env) is what a later module will do",
      ),
    );

    expect(violations.filter((line) => line.startsWith(PLANTED))).toEqual([]);
  });
});
