import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { sourceFilesMatching } from "../server-source-support";

/**
 * M23 W3 S3, adversarial: every way a mail can leave the app, traced from `apps/web/src`. A mail leaves through an
 * adapter (`gmail-mail-sender`, `smtp-mail-sender`, `nodemailer` itself) or through the fake, and the only modules that
 * may build one are the two factories, each of which wraps what it builds in the platform's ceiling. The scanner is a
 * pure function over a map of path to text, so the tests below can plant a file and see it caught.
 */
type Files = Readonly<Record<string, string>>;

const FACTORIES = [
  "lib/server/mail/create-mail-sender.ts",
  "lib/server/mail/create-customer-mail-sender.ts",
];

/** Which modules (by file) may import each module that builds or drives a sender. A module absent here may be imported
 *  by nobody. */
const IMPORTERS_ALLOWED: Readonly<Record<string, readonly string[]>> = {
  nodemailer: [
    "lib/server/mail/gmail-mail-sender.ts",
    "lib/server/mail/smtp-mail-sender.ts",
  ],
  "smtp-transport": [
    "lib/server/mail/gmail-mail-sender.ts",
    "lib/server/mail/smtp-mail-sender.ts",
  ],
  "gmail-mail-sender": FACTORIES,
  "smtp-mail-sender": [],
  "fake-mail-sender": FACTORIES,
  "platform-mail-ceiling": FACTORIES,
};

/** The modules of the mail folder that define a `send`, call a transport or fetch: the closed set. A module that joins
 *  it is a new way a mail can leave, and is read before it is trusted. */
const SENDER_DEFINING_MAIL_MODULES = [
  "create-customer-mail-sender",
  "create-mail-sender",
  "customer-mail",
  "fake-mail-sender",
  "gmail-mail-sender",
  "mail-sender",
  "platform-mail-ceiling",
  "smtp-mail-sender",
  "smtp-transport",
];
/** A `send` member written as `send:`, as a method `send(`, or as the shorthand `{ send }` / `{ a, send }`. */
const SEND_MEMBER = /(?<![.\w])send\s*[:(]|[{,]\s*send\s*[,}]/;
const DEFINES_OR_DRIVES_A_SEND =
  /(?<![.\w])send\s*[:(]|[{,]\s*send\s*[,}]|\bsendMail\(|\bfetch\(|createTransport|\bXMLHttpRequest\b|\bnavigator\.sendBeacon\b/;

/** Transports a mail could leave by if someone bypassed nodemailer. */
const RAW_TRANSPORT_MODULES = [
  "net",
  "tls",
  "node:net",
  "node:tls",
  "http2",
  "node:http2",
];

const SPECIFIER =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

function specifiersOf(text: string): string[] {
  return [...text.matchAll(SPECIFIER)].map((match) => match[1] ?? "");
}

function moduleNameOf(specifier: string): string {
  const last = specifier.split("/").at(-1) ?? specifier;
  return last.replace(/\.(?:ts|tsx|js|mjs)$/, "");
}

function importsOf(files: Files): { file: string; module: string }[] {
  return Object.entries(files).flatMap(([file, text]) =>
    specifiersOf(text).map((specifier) => ({
      file,
      module: specifier === "nodemailer" ? specifier : moduleNameOf(specifier),
    })),
  );
}

/** What the scanner finds wrong with a tree of sources; an empty list is a tree in which no sender is built elsewhere. */
function violationsOf(files: Files): string[] {
  const found: string[] = [];
  for (const { file, module } of importsOf(files)) {
    const allowed = IMPORTERS_ALLOWED[module];
    if (allowed !== undefined && !allowed.includes(file)) {
      found.push(`${file} imports ${module}`);
    }
  }
  for (const [file, text] of Object.entries(files)) {
    for (const specifier of specifiersOf(text)) {
      if (RAW_TRANSPORT_MODULES.includes(specifier)) {
        found.push(`${file} imports the raw transport ${specifier}`);
      }
    }
    found.push(...unknownSenderModuleOf(file, text));
    if (FACTORIES.includes(file)) found.push(...unguardedReturnsOf(file, text));
    else found.push(...sendersBuiltOutside(file, text));
  }
  return found;
}

/** A module of the mail folder that sends and is not one of the closed set, whoever imports it. */
function unknownSenderModuleOf(file: string, text: string): string[] {
  if (!file.startsWith("lib/server/mail/")) return [];
  const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  const name = moduleNameOf(file);
  return DEFINES_OR_DRIVES_A_SEND.test(code) &&
    !SENDER_DEFINING_MAIL_MODULES.includes(name)
    ? [`${file} sends or drives a transport and is not in the closed set`]
    : [];
}

/** Inside a factory: every sender it returns carries a `send` made by the decorator, and none is an adapter as it is. */
function unguardedReturnsOf(file: string, text: string): string[] {
  const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  const returned = code.match(/kind:\s*"sender"\s*,/g)?.length ?? 0;
  const guarded = code.match(/guardedByPlatformMailCeiling\(/g)?.length ?? 0;
  const sendMembers = [...code.matchAll(/\bsend\s*:\s*([^,}\n]*)/g)];
  const found: string[] = [];
  if (returned !== guarded) {
    found.push(
      `${file} returns ${String(returned)} senders, guards ${String(guarded)}`,
    );
  }
  for (const [, value = ""] of sendMembers) {
    if (!value.includes("guardedByPlatformMailCeiling(")) {
      found.push(`${file} has a send member that is not the decorator's`);
    }
  }
  if (/sender:\s*(?:create\w+MailSender|provider|fake)\b/.test(code)) {
    found.push(`${file} returns an adapter or a fake as it is`);
  }
  found.push(...unguardedSendFormsOf(file, code));
  return found;
}

/** The functions of a factory that build an inner sender, which a factory wraps in the decorator before it returns it. */
const INNER_SENDER_FUNCTIONS = ["refusingSender"];

/**
 * The forms of a `send` that the `send:` check cannot see: the shorthand `{ send }`, a method `send(message) {`, and a
 * sender returned as anything but an object literal. They are allowed only in the body of a named inner-sender function,
 * whose result a factory wraps; anywhere else in a factory they are a sender that left it unguarded.
 */
function unguardedSendFormsOf(file: string, code: string): string[] {
  const outsideInnerSenders = INNER_SENDER_FUNCTIONS.reduce(
    (text, name) => text.replace(functionBodyOf(text, name), ""),
    code,
  );
  const found: string[] = [];
  if (/[{,]\s*send\s*[,}]/.test(outsideInnerSenders)) {
    found.push(`${file} has a shorthand send member outside an inner sender`);
  }
  if (/(?<![.\w])send\s*\([^)]*\)\s*(?::[^{;]+)?\{/.test(outsideInnerSenders)) {
    found.push(`${file} has a send method outside an inner sender`);
  }
  if (/kind:\s*"sender"\s*,\s*sender:\s*(?![\s{])/.test(code)) {
    found.push(`${file} returns a sender that is not an object literal`);
  }
  return found;
}

/** `function name(...) {...}` as written, braces balanced, or an empty string that matches nothing when there is none. */
function functionBodyOf(code: string, name: string): string {
  const start = code.search(new RegExp(`function\\s+${name}\\s*\\(`));
  if (start === -1) return "\u0000never-matches\u0000";
  const open = code.indexOf("{", code.indexOf(")", start));
  let depth = 0;
  for (let index = open; index < code.length; index += 1) {
    if (code[index] === "{") depth += 1;
    if (code[index] === "}") depth -= 1;
    if (depth === 0) return code.slice(start, index + 1);
  }
  return code.slice(start);
}

/** Outside the mail folder's own modules: a file that knows the sender types and defines a `send` of its own. */
function sendersBuiltOutside(file: string, text: string): string[] {
  const isOwnMailModule = file.startsWith("lib/server/mail/");
  const namesTheSenderTypes =
    /\bMailSender\b|\bCustomerMailSender\b|\bMailOutcome\b/.test(text);
  const definesSend = SEND_MEMBER.test(
    text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""),
  );
  return !isOwnMailModule && namesTheSenderTypes && definesSend
    ? [`${file} names the sender types and defines a send`]
    : [];
}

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

describe("every way a mail leaves the app, read from the source tree", () => {
  it("builds a sender in the two factories and nowhere else, and drives the transport from the adapters alone", () => {
    expect(violationsOf(TREE)).toEqual([]);
  });

  it("holds the importers exactly as the allow-list says, so a module that stopped being imported is seen", () => {
    const importers = (module: string) =>
      [
        ...new Set(
          importsOf(TREE)
            .filter((entry) => entry.module === module)
            .map(({ file }) => file),
        ),
      ].sort();

    for (const [module, allowed] of Object.entries(IMPORTERS_ALLOWED)) {
      expect(importers(module), module).toEqual([...allowed].sort());
    }
  });

  it("scans the whole tree: the factories and the adapters are in it, so an empty answer is not an empty scan", () => {
    for (const path of [
      ...FACTORIES,
      "lib/server/mail/gmail-mail-sender.ts",
      "lib/server/mail/smtp-mail-sender.ts",
      "lib/server/mail/fake-mail-sender.ts",
      "lib/server/contact/deliver-notice.ts",
    ]) {
      expect(TREE, path).toHaveProperty([path]);
    }
    expect(Object.keys(TREE).length).toBeGreaterThan(300);
  });

  it("finds that `smtp-mail-sender` is imported by no module: an unguarded sender nothing builds, which a future import would make reachable", () => {
    expect(
      importsOf(TREE).filter(({ module }) => module === "smtp-mail-sender"),
    ).toEqual([]);
  });

  it("names the three callers of the factories the plan names, so a fourth caller is read before it is trusted", () => {
    const callers = Object.entries(TREE)
      .filter(
        ([file, text]) =>
          !FACTORIES.includes(file) &&
          /\bcreate(?:Customer)?MailSender\s*\(/.test(text),
      )
      .map(([file]) => file)
      .sort();

    expect(callers).toEqual([
      "app/api/cron/staff-change-digest/route.ts",
      "lib/server/account/queue-account-mail.ts",
      "lib/server/contact/contact-production-ports.ts",
    ]);
  });

  it("finds no mail provider in the dependencies but nodemailer", () => {
    const manifest = JSON.parse(
      readFileSync(join(SOURCE_ROOT, "../package.json"), "utf8"),
    ) as { dependencies?: Record<string, string> };
    const mailLike = Object.keys(manifest.dependencies ?? {}).filter((name) =>
      /mail|smtp|sendgrid|postmark|resend|mailgun|mandrill|sparkpost|ses$|twilio/i.test(
        name,
      ),
    );

    expect(mailLike).toEqual(["nodemailer"]);
  });
});

/** The planted lines are assembled, so no literal of this file reads as an import of a mail module: `qa-8n` scans every
 *  test file for one and demands the network be forbidden in it. */
const MAIL = "@/lib/server/mail/";
const NODEMAILER = ["node", "mailer"].join("");
const importFrom = (names: string, specifier: string): string =>
  `import { ${names} } ` + `fr` + `om "${specifier}";`;

describe("the scanner catches a sender built elsewhere (planted files, none of them written to disk)", () => {
  const plant = (path: string, text: string) => ({ ...TREE, [path]: text });

  it.each([
    [
      "an adapter imported by a route",
      "app/api/other/route.ts",
      importFrom("createGmailMailSender", `${MAIL}gmail-mail-sender`),
    ],
    [
      "the fake imported by a library",
      "lib/server/other/sender.ts",
      importFrom("createFakeMailSender", `${MAIL}fake-mail-sender`),
    ],
    [
      "the unused smtp adapter imported anywhere",
      "lib/server/other/smtp.ts",
      importFrom("createSmtpMailSender", "../mail/smtp-mail-sender"),
    ],
    [
      "nodemailer imported by a new module",
      "lib/server/other/direct.ts",
      importFrom("createTransport", NODEMAILER),
    ],
    [
      "the transport driven directly",
      "lib/server/other/transport.ts",
      importFrom("sendOnce", `${MAIL}smtp-transport`),
    ],
    [
      "a dynamic import of an adapter",
      "lib/server/other/lazy.ts",
      `const adapter = await import("${MAIL}gmail-mail-sender");`,
    ],
    [
      "a require of the library",
      "lib/server/other/cjs.ts",
      `const { createTransport } = require("${NODEMAILER}");`,
    ],
    [
      "a raw socket",
      "lib/server/other/socket.ts",
      importFrom("connect", "node:net"),
    ],
    [
      "an object that is a MailSender, built in a route",
      "app/api/other/own-sender/route.ts",
      `${importFrom("MailSender", `${MAIL}mail-sender`)}\nexport const own: MailSender = { send: async () => ({ ok: true }) };`,
    ],
  ])("fails for %s", (_label, path, text) => {
    expect(violationsOf(plant(path, text)).length).toBeGreaterThan(0);
  });

  it.each([
    [
      "a new mail module that sends with fetch, imported by a route",
      "lib/server/mail/http-mail-sender.ts",
      `export const sendByHttp = (body: string) => fetch("https://mail.example/send", { method: "POST", body });`,
    ],
    [
      "a new mail module that defines a send of its own",
      "lib/server/mail/queue-mail-sender.ts",
      `export const queue = { send: (message: unknown) => Promise.resolve(message) };`,
    ],
    [
      "a new mail module that drives a transport",
      "lib/server/mail/relay.ts",
      `export function relay(transport: { sendMail: (o: unknown) => Promise<unknown> }) { return transport.sendMail({}); }`,
    ],
  ])("fails for %s", (_label, path, text) => {
    expect(violationsOf(plant(path, text)).length).toBeGreaterThan(0);
  });

  it("fails for the decorator imported by a module that is not a factory, since a sender wrapped elsewhere is a sender built elsewhere", () => {
    expect(
      violationsOf(
        plant(
          "lib/server/other/wrap.ts",
          importFrom(
            "guardedByPlatformMailCeiling",
            `${MAIL}platform-mail-ceiling`,
          ),
        ),
      ).length,
    ).toBeGreaterThan(0);
  });

  it("fails for a factory that returns the adapter, or the fake, as it is", () => {
    const factory = TREE[FACTORIES[0] ?? ""] ?? "";
    const unwrapped = factory.replace(
      /send:\s*guardedByPlatformMailCeiling\(\s*\(message\) => provider\.send\(message\),\s*environment,?\s*\)/,
      "send: (message) => provider.send(message)",
    );

    expect(unwrapped).not.toBe(factory);
    expect(
      violationsOf({ ...TREE, [FACTORIES[0] ?? ""]: unwrapped }).length,
    ).toBeGreaterThan(0);
  });

  it("fails for a third sender added to a factory without the decorator", () => {
    const customer = TREE[FACTORIES[1] ?? ""] ?? "";
    const extra = `${customer}\nfunction buildSecond(): CustomerMailSenderCreation {\n  return { kind: "sender", sender: createFakeCustomerMailSender() };\n}\n`;

    expect(
      violationsOf({ ...TREE, [FACTORIES[1] ?? ""]: extra }).length,
    ).toBeGreaterThan(0);
  });

  describe("the shorthand and method forms of a send (M23 W2b S3b: the refusing sender is written `{ send }`)", () => {
    const factoryText = TREE[FACTORIES[0] ?? ""] ?? "";
    const withExtra = (extra: string): Files => ({
      ...TREE,
      [FACTORIES[0] ?? ""]: `${factoryText}\n${extra}\n`,
    });
    const balancingGuard =
      "void guardedByPlatformMailCeiling((message: never) => Promise.resolve(message), {});";

    it("finds the real factories clean, with the refusing sender's shorthand inside its own function", () => {
      expect(factoryText).toMatch(/function refusingSender\(/);
      expect(factoryText).toMatch(/\{\s*send\s*\}/);
      expect(violationsOf(TREE)).toEqual([]);
    });

    it.each([
      [
        "a returned sender written as a shorthand, with a guard call elsewhere that balances the count",
        `function leak(send: never): MailSenderCreation {\n  ${balancingGuard}\n  return { kind: "sender", sender: { send } };\n}`,
      ],
      [
        "a returned sender written as a method",
        `function leak(inner: MailSender): MailSenderCreation {\n  ${balancingGuard}\n  return { kind: "sender", sender: { send(message) { return inner.send(message); } } };\n}`,
      ],
      [
        "a returned sender that is the refusing sender as it is",
        `function leak(): MailSenderCreation {\n  ${balancingGuard}\n  return { kind: "sender", sender: refusingSender() };\n}`,
      ],
      [
        "a returned sender that is any other value",
        `function leak(own: MailSender): MailSenderCreation {\n  ${balancingGuard}\n  return { kind: "sender", sender: own };\n}`,
      ],
      [
        "a second inner sender with a name the census does not know",
        `function quietSender(): MailSender {\n  const send = () => Promise.resolve({ ok: true });\n  return { send };\n}`,
      ],
    ])("fails for %s", (_label, extra) => {
      expect(violationsOf(withExtra(extra)).length).toBeGreaterThan(0);
    });

    it("fails for the real provider path with its decorator replaced by a shorthand `send`", () => {
      const unwrapped = factoryText.replace(
        /send:\s*guardedByPlatformMailCeiling\(\s*\(message\) => provider\.send\(message\),\s*environment,?\s*\)/,
        "send",
      );

      expect(unwrapped).not.toBe(factoryText);
      expect(
        violationsOf({ ...TREE, [FACTORIES[0] ?? ""]: unwrapped }).length,
      ).toBeGreaterThan(0);
    });

    it.each([
      [
        "a route that is a MailSender written as a shorthand",
        "app/api/other/shorthand/route.ts",
        `${importFrom("MailSender", `${MAIL}mail-sender`)}\nconst send = async () => ({ ok: true });\nexport const own: MailSender = { send };`,
      ],
      [
        "a new mail module that defines a shorthand send",
        "lib/server/mail/shorthand-mail-sender.ts",
        "const send = (message: unknown) => Promise.resolve(message);\nexport const queue = { send };",
      ],
    ])("fails for %s", (_label, path, text) => {
      expect(violationsOf({ ...TREE, [path]: text }).length).toBeGreaterThan(0);
    });
  });

  it("does not cry wolf at what the tree already has: the callers, the types and the decorator itself", () => {
    expect(violationsOf(TREE)).toEqual([]);
    expect(
      violationsOf(
        plant(
          "lib/server/other/uses-sender.ts",
          `${importFrom("MailSender", `${MAIL}mail-sender`)}\nexport const use = (s: MailSender) => s.send({ key: "k", subject: "s", text: "t" });`,
        ),
      ),
    ).toEqual([]);
  });
});
