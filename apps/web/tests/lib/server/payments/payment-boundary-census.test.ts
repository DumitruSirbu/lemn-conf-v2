import { posix } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  declarationsInEnvExample,
  isOnlyCommentedInEnvExample,
  readSource,
  sourceFilesMatching,
} from "../server-source-support";

// M22 §11.4 W3a-10, read from source: nothing uses payments yet. W3b narrows the first claim on purpose, naming the
// routes it lets import the instance.

const PAYMENTS = "lib/server/payments/";
const INSTANCE = `${PAYMENTS}payment-gateway-instance.ts`;
const SELECTION = `${PAYMENTS}payment-selection.ts`;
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
        : specifier.replace(/^@\//, ""),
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

const paymentSources = sources.filter(({ path }) => path.startsWith(PAYMENTS));

describe("nothing outside the payments folder uses it (reads source)", () => {
  it("finds no import of it in any other file under src", () => {
    const importers = sources
      .filter(({ path }) => !path.startsWith(PAYMENTS))
      .filter(({ path, text }) => importsPayments(path, text))
      .map(({ path }) => path);

    expect(sources.length).toBeGreaterThan(300);
    expect(importers).toEqual([]);
  });

  it.each([
    ['import { a } from "@/lib/server/payments/mock-signer";'],
    ['export * from "../payments/mock-signer";'],
    ['await import("@/lib/server/payments/payment-gateway-instance");'],
    ['type A = import("../payments/payment-selection").PaymentSelection;'],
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

describe("which payment modules touch the environment (reads source)", () => {
  it("leaves process to the instance alone", () => {
    const readers = paymentSources
      .filter(({ path, text }) => namesIn(path, text).includes("process"))
      .map(({ path }) => path);

    expect(paymentSources).toHaveLength(4);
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

describe("the example environment file", () => {
  it.each(["PAYMENT_PROVIDER", "MOCK_PAYMENT_SIGNING_SECRET"])(
    "names %s once, commented and without a value",
    (name) => {
      expect(declarationsInEnvExample(name)).toEqual([`${name}=`]);
      expect(isOnlyCommentedInEnvExample(name)).toBe(true);
    },
  );
});
