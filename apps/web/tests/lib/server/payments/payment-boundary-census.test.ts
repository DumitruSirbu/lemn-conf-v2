import { posix } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  declarationsInEnvExample,
  isOnlyCommentedInEnvExample,
  readSource,
  sourceFilesMatching,
} from "../server-source-support";

// M22 §11.4 W3a-10 and §13.4 W3b-11, read from source: who may use the payments folder, and each page and route that
// does is named here.

const PAYMENTS = "lib/server/payments/";
const PAYMENT_ENTRY_FILES: readonly string[] = [
  "app/[locale]/account/credits/page.tsx",
  "app/[locale]/account/test-payment/page.tsx",
  "app/api/payments/callback/[provider]/route.ts",
  "app/api/payments/checkout/route.ts",
  "app/api/payments/mock/completion/route.ts",
];
const INSTANCE = `${PAYMENTS}payment-gateway-instance.ts`;
/** Asks for the intent store; only the consumer organization the payment gate admitted may be asked for. */
const INTENT_STORE_USERS: readonly string[] = [
  `${PAYMENTS}handle-provider-event.ts`,
  `${PAYMENTS}payment-intent-store-instance.ts`,
  `${PAYMENTS}read-own-payment-intent.ts`,
  `${PAYMENTS}start-pack-checkout.ts`,
];
const SELECTION = `${PAYMENTS}payment-selection.ts`;
/** What builds or signs for the mock; only the instance may take these, so only it can make one. */
const MOCK_BUILDERS: ReadonlySet<string> = new Set([
  "createMockPaymentProvider",
  "createMockVerifier",
  "signCallback",
]);
/** Signs a completion as a provider would; only these files under src may name it. */
const COMPLETION_SIGNERS: readonly string[] = [
  `${PAYMENTS}complete-mock-payment.ts`,
];
const ENVIRONMENT_NAMES: ReadonlySet<string> = new Set([
  "NODE_ENV",
  "VERCEL_ENV",
]);

const sources = sourceFilesMatching(/(?:)/).map((path) => ({
  path: path.split("\\").join("/"),
  text: readSource(path),
}));

function nodesOf(path: string, text: string): ts.Node[] {
  const nodes: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    nodes.push(node);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
  return nodes;
}

/** Every module specifier a file names: imports, re-exports, `import()` and `require()`, aliased or relative. */
function importedPaths(path: string, text: string): string[] {
  return nodesOf(path, text)
    .filter((node) => ts.isStringLiteralLike(node))
    .filter((node) => isModuleSpecifier(node))
    .map(({ text: specifier }) =>
      specifier.startsWith(".")
        ? posix.join(posix.dirname(path), specifier)
        : posix.normalize(specifier.replace(/^@\//, "")),
    );
}

function isModuleSpecifier({ parent }: ts.Node): boolean {
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) {
    return true;
  }
  if (ts.isLiteralTypeNode(parent)) return ts.isImportTypeNode(parent.parent);
  if (!ts.isCallExpression(parent)) return false;
  const callee = parent.expression;
  return (
    callee.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(callee) && callee.text === "require")
  );
}

function importsPayments(path: string, text: string): boolean {
  return importedPaths(path, text).some((imported) =>
    `${imported}/`.startsWith(PAYMENTS),
  );
}

function namesIn(path: string, text: string): string[] {
  return nodesOf(path, text)
    .filter((node) => ts.isIdentifier(node) || ts.isStringLiteralLike(node))
    .map((node) => node.text);
}

function namesAMockBuilder(path: string, text: string): boolean {
  return namesIn(path, text).some((name) => MOCK_BUILDERS.has(name));
}

function namersOfCompletionSigning(files: typeof sources): string[] {
  return files
    .filter(({ path, text }) => namesIn(path, text).includes("signCompletion"))
    .map(({ path }) => path);
}

const paymentSources = sources.filter(({ path }) => path.startsWith(PAYMENTS));

describe("who outside the payments folder uses it (reads source)", () => {
  it("is the payment pages and routes alone", () => {
    const importers = sources
      .filter(({ path }) => !path.startsWith(PAYMENTS))
      .filter(({ path, text }) => importsPayments(path, text))
      .map(({ path }) => path)
      .sort();

    expect(sources.length).toBeGreaterThan(300);
    expect(importers).toEqual(PAYMENT_ENTRY_FILES);
  });

  it.each([
    ['import { a } from "@/lib/server/payments/mock-signer";'],
    ['export * from "../payments/mock-signer";'],
    ['await import("@/lib/server/payments/payment-gateway-instance");'],
    ['type A = import("../payments/payment-selection").PaymentSelection;'],
    ['import { a } from "@/lib/server/account/../payments/mock-signer";'],
    ['import { a } from "@/lib/server/./payments/mock-signer";'],
  ])("sees a planted %s (control)", (source) => {
    expect(importsPayments("lib/server/account/planted.ts", source)).toBe(true);
  });

  it.each([
    ['import { a } from "@/lib/server/payments-report";'],
    ['const a = "@/lib/server/payments/mock-signer";'],
  ])("does not take %s for an import (control)", (source) => {
    expect(importsPayments("lib/server/account/planted.ts", source)).toBe(
      false,
    );
  });
});

// M22 §13.9: the W2 export census does not see this getter, which is not one of W2's names.
describe("who asks for the payment-intent store (reads source)", () => {
  const usersOfTheStore = (files: typeof sources): string[] =>
    files
      .filter(({ path, text }) =>
        namesIn(path, text).includes("getPaymentIntentStore"),
      )
      .map(({ path }) => path)
      .sort();

  it("is the files listed", () => {
    expect(usersOfTheStore(sources)).toEqual(INTENT_STORE_USERS);
  });

  it.each([
    [
      'import { getPaymentIntentStore as open } from "@/lib/server/payments/payment-intent-store-instance";',
    ],
    ['stores["getPaymentIntentStore"](organization);'],
  ])("sees a planted %s (control)", (text) => {
    const planted = { path: "lib/server/account/planted.ts", text };

    expect(usersOfTheStore([planted])).toEqual([planted.path]);
  });
});

describe("only the instance takes the mock's builders from the domain (reads source)", () => {
  it("finds them named in no other file under src", () => {
    const namers = sources
      .filter(({ path, text }) => namesAMockBuilder(path, text))
      .map(({ path }) => path);

    expect(namers).toEqual([INSTANCE]);
  });

  it.each([
    [
      'import { createMockPaymentProvider } from "@lemnaria/configurator-domain";',
    ],
    ['import { signCallback as sign } from "@lemnaria/configurator-domain";'],
    ['export { createMockVerifier } from "@lemnaria/configurator-domain";'],
    [
      '(await import("@lemnaria/configurator-domain")).createMockPaymentProvider;',
    ],
    ['domain["createMockPaymentProvider"]({});'],
  ])("sees a planted %s (control)", (source) => {
    expect(namesAMockBuilder("lib/server/account/planted.ts", source)).toBe(
      true,
    );
  });
});

describe("who may have the mock sign a completion (reads source)", () => {
  it("finds signCompletion named in no file under src but those listed", () => {
    expect(namersOfCompletionSigning(sources)).toEqual(COMPLETION_SIGNERS);
  });

  it.each([
    ["configuration.mock.signCompletion(payment, result);"],
    ['mock["signCompletion"](payment, result);'],
    ["const { signCompletion } = configuration.mock;"],
    ["const { signCompletion: sign } = configuration.mock;"],
    ["mock?.[`signCompletion`]?.(payment, result);"],
    ["mock.sign\\u0043ompletion(payment, result);"],
  ])("sees a planted %s (control)", (text) => {
    const planted = { path: "lib/server/account/planted.ts", text };

    expect(namersOfCompletionSigning([planted])).toEqual([planted.path]);
  });
});

// M22 §13.2 D24: nothing under src completes a checkout from the mock's memory, or scripts its charges.
describe("the mock's stateful controls (reads source)", () => {
  const namesAStatefulControl = (path: string, text: string): boolean =>
    namesIn(path, text).some((name) =>
      ["completeCheckout", "scriptNextCharge"].includes(name),
    );

  it("are named in no file under src", () => {
    const namers = sources
      .filter(({ path, text }) => namesAStatefulControl(path, text))
      .map(({ path }) => path);

    expect(namers).toEqual([]);
  });

  it.each([
    ['configuration.mock.completeCheckout(id, "succeeded");'],
    ['mock["scriptNextCharge"]("declined");'],
  ])("sees a planted %s (control)", (text) => {
    expect(namesAStatefulControl("lib/server/account/planted.ts", text)).toBe(
      true,
    );
  });
});

describe("which payment modules touch the environment (reads source)", () => {
  it("leaves process to the instance alone", () => {
    const readers = paymentSources
      .filter(({ path, text }) => namesIn(path, text).includes("process"))
      .map(({ path }) => path);

    expect(paymentSources).toHaveLength(13);
    expect(readers).toEqual([INSTANCE]);
  });

  it("leaves the deployment's and the runtime's variables to the selection alone", () => {
    const readers = paymentSources
      .filter(({ path, text }) =>
        namesIn(path, text).some((name) => ENVIRONMENT_NAMES.has(name)),
      )
      .map(({ path }) => path);

    expect(readers).toEqual([SELECTION]);
  });

  it("starts every module server-only", () => {
    for (const { path, text } of paymentSources) {
      expect(text.startsWith('import "server-only";'), path).toBe(true);
    }
  });
});

// M22 §13.4 W3b-13, D29: no page links to the checkout yet.
describe("who names the checkout or a payment page by its address (reads source)", () => {
  const ADDRESS = /api\/payments\/checkout|account\/(credits|test-payment)/;
  const namers = (files: typeof sources): string[] =>
    files
      .filter(({ text }) => ADDRESS.test(text))
      .map(({ path }) => path)
      .sort();

  it("is the files of the checkout itself, so nothing leads there", () => {
    expect(namers(sources)).toEqual([
      "account/payments/test-payment-screen.tsx",
      INSTANCE,
      `${PAYMENTS}start-pack-checkout.ts`,
    ]);
  });

  it.each([
    ["<a href={`/${locale}/account/credits`} />"],
    ['await fetch("/api/payments/checkout", init);'],
    ['router.push("account/test-payment");'],
  ])("sees a planted %s (control)", (text) => {
    const planted = { path: "app/planted.tsx", text };

    expect(namers([planted])).toEqual([planted.path]);
  });
});

describe("the example environment file", () => {
  it.each(["PAYMENT_PROVIDER", "MOCK_PAYMENT_SIGNING_SECRET"])(
    "names %s once, commented and without a value",
    (name) => {
      expect(declarationsInEnvExample(name)).toEqual([`${name}=`]);
      expect(isOnlyCommentedInEnvExample(name)).toBe(true);
    },
  );
});
