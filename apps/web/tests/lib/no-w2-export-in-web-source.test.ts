// No code of the web application reaches the credit ledger or payment tables yet (M22 plan D18, W2-18): W2 merges
// before the tables exist on preview and production, and that is safe only while nothing under `src` can call them.
// Wave W3b narrows this deliberately, naming its routes.
import { readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { filesUnder } from "../support/files-under";

const REPOSITORY_ROOT = resolve(import.meta.dirname, "../../../..");
const WEB_SOURCE_DIR = join(REPOSITORY_ROOT, "apps/web/src");
const SOURCE_FILE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** Each package index that publishes W2's modules, with the module names the M22 plan gives them (§12.3). */
const W2_MODULES_BY_INDEX: readonly {
  readonly index: string;
  readonly modules: readonly string[];
}[] = [
  {
    index: "packages/persistence/src/index.ts",
    modules: [
      "credit-ledger-store",
      "fake-billing-tables",
      "fake-credit-ledger-store",
      "credit-ledger-statements",
      "neon-credit-ledger-store",
      "payment-intent-statements",
      "payment-intent-store",
      "neon-payment-intent-store",
      "fake-payment-intent-store",
    ],
  },
  {
    index: "packages/configurator-domain/src/billing/index.ts",
    modules: ["credit-keys", "payment-intent-status"],
  },
];

const W2_MODULE_NAMES = W2_MODULES_BY_INDEX.flatMap(({ modules }) => modules);

const EXPORT_FROM_BLOCK =
  /export\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"\.\/([\w-]+)\.js"/g;

/** The names `indexText` publishes from any of `modules`, as an importer would write them. */
function namesExportedFrom(
  indexText: string,
  modules: readonly string[],
): string[] {
  return [...indexText.matchAll(EXPORT_FROM_BLOCK)]
    .filter(([, , moduleName]) => modules.includes(moduleName ?? ""))
    .flatMap(([, specifiers]) => (specifiers ?? "").split(","))
    .map((specifier) =>
      specifier
        .trim()
        .replace(/^type\s+/, "")
        .replace(/^.*\sas\s+/, ""),
    )
    .filter((name) => name !== "");
}

function readRepositoryText(path: string): string {
  return readFileSync(join(REPOSITORY_ROOT, path), "utf8");
}

const W2_EXPORT_NAMES = W2_MODULES_BY_INDEX.flatMap(({ index, modules }) =>
  namesExportedFrom(readRepositoryText(index), modules),
);

/**
 * What of W2 a source text reaches. A name is matched as a whole word, so a named, type-only, multi-line, namespace or
 * dynamic import is caught alike; a deep import is caught by its module's file name.
 */
function w2ReachedBy(source: string): string[] {
  const names = W2_EXPORT_NAMES.filter((name) =>
    new RegExp(`\\b${name}\\b`).test(source),
  );
  const deepImports = W2_MODULE_NAMES.filter((moduleName) =>
    new RegExp(`["'\`][^"'\`\\n]*/${moduleName}(?:\\.[jt]s)?["'\`]`).test(
      source,
    ),
  );
  return [...names, ...deepImports];
}

describe("nothing under apps/web/src reaches W2's exports (a scan of the source text)", () => {
  const files = filesUnder(WEB_SOURCE_DIR, SOURCE_FILE).map((path) => ({
    relativePath: relative(WEB_SOURCE_DIR, path).replaceAll("\\", "/"),
    source: readFileSync(path, "utf8"),
  }));

  it("names no W2 export and imports no W2 module", () => {
    expect(files.length).toBeGreaterThan(20);

    const offenders = files.flatMap(({ relativePath, source }) =>
      w2ReachedBy(source).map((name) => `${relativePath}: ${name}`),
    );

    expect(offenders).toEqual([]);
  });

  it("reads the names out of both package indexes, values and types", () => {
    expect(W2_EXPORT_NAMES).toEqual(
      expect.arrayContaining([
        "CreditLedgerStore",
        "CreditLedgerStoreError",
        "FakeBillingTables",
        "FakeCreditLedgerStore",
        "spendKeyOf",
        "grantKeyOf",
        "SPEND_PURPOSES",
        "SpendPurpose",
      ]),
    );
  });

  it("reads no index that hides names behind `export *`", () => {
    for (const { index } of W2_MODULES_BY_INDEX) {
      expect(readRepositoryText(index), index).not.toMatch(/^export \*/m);
    }
  });

  it.each([
    [
      "a wrapped value import",
      'import {\n  FakeCreditLedgerStore,\n} from "@lemnaria/persistence";',
    ],
    [
      "a type import",
      'import type { CreditLedgerStore } from "@lemnaria/persistence";',
    ],
    [
      "a member of a namespace import",
      'import * as domain from "@lemnaria/configurator-domain";\ndomain.spendKeyOf("mint", "a");',
    ],
    [
      "a dynamic import's member",
      'const { grantKeyOf } = await import("@lemnaria/configurator-domain");',
    ],
    [
      "a deep import of a module not yet written",
      'import x from "../../../packages/persistence/src/neon-credit-ledger-store.js";',
    ],
  ])("is flagged as a control: %s", (_shape, source) => {
    expect(w2ReachedBy(source)).not.toEqual([]);
  });

  it("passes as a control what W1 and W3a publish, which the application may use", () => {
    const source =
      'import { judgeCreditEntry, routePayment, type CreditPack } from "@lemnaria/configurator-domain";';

    expect(w2ReachedBy(source)).toEqual([]);
  });
});
