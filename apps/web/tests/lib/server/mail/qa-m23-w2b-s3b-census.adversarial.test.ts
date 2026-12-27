import { describe, expect, it } from "vitest";

import { readSource, sourceFilesMatching } from "../server-source-support";

/**
 * M23 W2b S3b, adversarial, read from the source tree: no production code is left that supplies the deployment's
 * recipient or identity where a caller did not, and the one place a default remains (the fakes', for tests) cannot be
 * reached from production. The three callers once passed the deployment's constants by name; S4, S5 and S7b replaced
 * them, and each caller's line below names what it passes now.
 */
const FAKE_MODULE = "lib/server/mail/fake-mail-sender.ts";
const FACTORIES = [
  "lib/server/mail/create-mail-sender.ts",
  "lib/server/mail/create-customer-mail-sender.ts",
];
const DEPLOYMENT_CONSTANT =
  /\bDEPLOYMENT_(?:SHOP_ADDRESSING|MAIL_IDENTITY|MAIL_RECIPIENT)\b/;

const FACTORY_CALL = /\bcreate(?:Customer)?MailSender\s*\(/;

const withoutComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

const sourceOf = (path: string): string => withoutComments(readSource(path));

/** The top-level arguments of every call of `callee` in `code`, as written. */
function callsOf(code: string, callee: string): string[][] {
  const calls: string[][] = [];
  let from = 0;
  for (;;) {
    const start = code.indexOf(`${callee}(`, from);
    if (start === -1) return calls;
    const args: string[] = [];
    let depth = 0;
    let current = "";
    for (const character of code.slice(start + callee.length + 1)) {
      if ("([{".includes(character)) depth += 1;
      if (")]}".includes(character)) {
        if (depth === 0) break;
        depth -= 1;
      }
      if (character === "," && depth === 0) {
        args.push(current.trim());
        current = "";
      } else current += character;
    }
    if (current.trim() !== "") args.push(current.trim());
    calls.push(args);
    from = start + callee.length + 1;
  }
}

const PARAMETER_DEFAULT =
  /^\s*(?:readonly\s+)?(?:identity|addressing|recipient)\b[^=;{}()\n]*=\s*[^=>\s]/m;

describe("a default for the recipient or the identity, in production code", () => {
  const FALLBACK_TO_DEPLOYMENT =
    /(?:\?\?|\|\||\?)\s*DEPLOYMENT_(?:SHOP_ADDRESSING|MAIL_IDENTITY|MAIL_RECIPIENT)\b/;

  it.each([
    "  identity: MailSenderIdentity = DEPLOYMENT_MAIL_IDENTITY,",
    "  addressing: ShopMailAddressing = DEPLOYMENT_SHOP_ADDRESSING,",
    "  recipient = { kind: 'deployment' },",
    "  identity?: MailSenderIdentity = { kind: 'deployment' },",
  ])("sees a planted default: %s", (line) => {
    expect(PARAMETER_DEFAULT.test(line)).toBe(true);
  });

  it.each([
    "  const identity = organizationIdentityOf(name);",
    "  identity: MailSenderIdentity,",
    "  makeTransport: MakeMailTransport = DEFAULT_MAKE_TRANSPORT,",
  ])("does not cry wolf at: %s", (line) => {
    expect(PARAMETER_DEFAULT.test(line)).toBe(false);
  });

  it("remains in the fakes alone, and nowhere else under src", () => {
    const holders = sourceFilesMatching(/\b(?:identity|addressing|recipient)\b/)
      .filter((path) => PARAMETER_DEFAULT.test(sourceOf(path)))
      .sort();

    expect(holders).toEqual([FAKE_MODULE]);
  });

  it("is the deployment's constant in both of the fakes' parameters, and in no other form", () => {
    const code = sourceOf(FAKE_MODULE);

    expect(code).toMatch(
      /addressing:\s*ShopMailAddressing<DeliverableMailRecipient>\s*=\s*DEPLOYMENT_SHOP_ADDRESSING/,
    );
    expect(code).toMatch(
      /identity:\s*MailSenderIdentity\s*=\s*DEPLOYMENT_MAIL_IDENTITY/,
    );
    expect(code.match(/=\s*DEPLOYMENT_\w+\s*[,)]/g)).toHaveLength(2);
  });

  it("is never reached from production: the fake has no importer but the two factories, and each passes its second argument", () => {
    const importers = sourceFilesMatching(/fake-mail-sender/).filter(
      (path) => path !== FAKE_MODULE,
    );
    expect(importers.sort()).toEqual([...FACTORIES].sort());

    const shopCalls = callsOf(
      sourceOf(FACTORIES[0] ?? ""),
      "createFakeMailSender",
    );
    const customerCalls = callsOf(
      sourceOf(FACTORIES[1] ?? ""),
      "createFakeCustomerMailSender",
    );
    expect(shopCalls).toHaveLength(1);
    expect(shopCalls[0]).toHaveLength(2);
    expect(shopCalls[0]?.[1]).toBe("deliverable");
    expect(customerCalls).toHaveLength(1);
    expect(customerCalls[0]).toHaveLength(2);
    expect(customerCalls[0]?.[1]).toBe("identity");
  });

  it("is not made through a fallback expression anywhere: no `??`, `||` or ternary names a deployment constant", () => {
    const holders = sourceFilesMatching(DEPLOYMENT_CONSTANT).filter((path) =>
      FALLBACK_TO_DEPLOYMENT.test(sourceOf(path)),
    );

    expect(holders).toEqual([]);
  });

  it("is absent from the adapters and the factories: none of their parameters has one, and none names a deployment constant", () => {
    for (const path of ["lib/server/mail/gmail-mail-sender.ts", ...FACTORIES]) {
      expect(DEPLOYMENT_CONSTANT.test(sourceOf(path)), path).toBe(false);
    }
  });

  it("is absent from the adapters' parameter lists: the recipient and identity come before the transport maker, and neither is optional", () => {
    const code = sourceOf("lib/server/mail/gmail-mail-sender.ts");

    expect(code).toMatch(
      /createGmailMailSender\(\s*configuration: MailConfiguration,\s*addressing: ShopMailAddressing<DeliverableMailRecipient>,\s*makeTransport: MakeMailTransport = DEFAULT_MAKE_TRANSPORT,?\s*\)/,
    );
    expect(code).toMatch(
      /createGmailCustomerMailSender\(\s*configuration: MailConfiguration,\s*identity: MailSenderIdentity,\s*makeTransport: MakeMailTransport = DEFAULT_MAKE_TRANSPORT,?\s*\)/,
    );
    for (const builder of ["buildGmailMessage", "buildGmailCustomerMessage"]) {
      const [call] = callsOf(code, `function ${builder}`);
      expect(call, builder).toHaveLength(3);
      expect(call?.[2], builder).not.toContain("=");
    }
  });
});

describe("the factories' own parameters", () => {
  it("are required: neither the shop's nor the customer's takes a default or an optional argument", () => {
    const shop = sourceOf(FACTORIES[0] ?? "");
    const customer = sourceOf(FACTORIES[1] ?? "");

    expect(callsOf(shop, "export function createMailSender")[0]).toEqual([
      "environment: MailEnvironment",
      "addressing: ShopMailAddressing",
    ]);
    expect(
      callsOf(customer, "export function createCustomerMailSender")[0],
    ).toEqual(["environment: MailEnvironment", "identity: MailSenderIdentity"]);
  });

  it("hand the adapters exactly what they were given: the shop's recipient and identity through one rebuilt object, the customer's identity as it came", () => {
    const shop = callsOf(sourceOf(FACTORIES[0] ?? ""), "createGmailMailSender");
    const customer = callsOf(
      sourceOf(FACTORIES[1] ?? ""),
      "createGmailCustomerMailSender",
    );

    expect(shop).toEqual([["configured.configuration", "deliverable"]]);
    expect(customer).toEqual([["configured.configuration", "identity"]]);
  });
});

describe("the three callers of the factories (the interim S4, S5 and S7b closed)", () => {
  it("pass what their organization's identity resolved, by name, and nothing computed, so a caller that stopped doing so is read", () => {
    const calls = [
      // S4 closed the digest's interim: it hands the factory the addressing its organization's own identity resolved.
      [
        "app/api/cron/staff-change-digest/route.ts",
        "createMailSender",
        "addressing",
      ],
      // S5 closed the contact's: the addressing its organization's identity resolved, built in the ports' own module.
      [
        "lib/server/contact/contact-mail-ports.ts",
        "createMailSender",
        "addressing",
        "environment",
      ],
      // S7b closed account mail's: the identity its organization's own resolution made, never a constant.
      [
        "lib/server/account/queue-account-mail.ts",
        "createCustomerMailSender",
        "identity.addressing.identity",
      ],
    ] as const;

    for (const [path, callee, constant, environment = "process.env"] of calls) {
      const found = callsOf(sourceOf(path), callee);

      expect(found, path).toEqual([[environment, constant]]);
    }
  });

  it("are the only files that call a factory, and each calls it once", () => {
    const callsByCaller = Object.fromEntries(
      sourceFilesMatching(FACTORY_CALL)
        .filter((path) => !FACTORIES.includes(path))
        .map((path) => [path, sourceOf(path).split(FACTORY_CALL).length - 1]),
    );

    expect(callsByCaller).toEqual({
      "app/api/cron/staff-change-digest/route.ts": 1,
      "lib/server/account/queue-account-mail.ts": 1,
      "lib/server/contact/contact-mail-ports.ts": 1,
      "lib/server/signup/signup-verification-delivery.ts": 1,
    });
  });
});
