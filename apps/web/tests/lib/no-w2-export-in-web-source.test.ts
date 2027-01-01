// The web application reaches the credit ledger and payment tables only from the files and under the names listed
// below (M22 plan D18, W2-18, W3b-11): their migrations are attended, so a new caller is a recorded choice.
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
const COMMENT = /\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm;

/** The tables of §12.2 D16. Source that names one would reach it without importing anything of W2. */
const W2_TABLE_NAMES: readonly string[] = [
  "credit_ledger_entries",
  "credit_balances",
  "payment_intents",
  "provider_events",
];
const W2_TABLE_NAME = new RegExp(`\\b(?:${W2_TABLE_NAMES.join("|")})\\b`);
const PERSISTENCE_SOURCE_DIR = join(
  REPOSITORY_ROOT,
  "packages/persistence/src",
);

/** Each file under `src` that may use W2, with exactly the names it uses. */
const PERMITTED_USES: readonly string[] = [
  "lib/server/payments/handle-provider-event.ts: IntentStatus",
  "lib/server/payments/handle-provider-event.ts: PaymentIntentStore",
  "lib/server/payments/handle-provider-event.ts: SettlementOutcome",
  "lib/server/payments/payment-intent-store-instance.ts: NeonPaymentIntentStore",
  "lib/server/payments/payment-intent-store-instance.ts: PaymentIntentStore",
  "lib/server/payments/payment-log.ts: AttachOutcome",
  "lib/server/payments/payment-log.ts: IntentStatus",
  "lib/server/payments/payment-log.ts: SettlementOutcome",
  "lib/server/payments/read-order-of-page.ts: IntentStatus",
  "lib/server/payments/read-own-payment-intent.ts: StoredPaymentIntent",
];

/** A comment inside an export block would otherwise become part of the next name, which then matches nothing. */
function withoutComments(source: string): string {
  return source.replace(COMMENT, " ");
}

/** The names `indexText` publishes from any of `modules`, as an importer would write them. */
function namesExportedFrom(
  indexText: string,
  modules: readonly string[],
): string[] {
  return [...withoutComments(indexText).matchAll(EXPORT_FROM_BLOCK)]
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

/** Whether a persistence module is part of what W2 adds: its code names a W2 table or imports a W2 module. */
function belongsToW2(source: string): boolean {
  const code = withoutComments(source);
  return (
    W2_TABLE_NAME.test(code) ||
    W2_MODULE_NAMES.some((name) => code.includes(`"./${name}.js"`))
  );
}

describe("apps/web/src reaches W2's exports only where listed (a scan of the source text)", () => {
  const files = filesUnder(WEB_SOURCE_DIR, SOURCE_FILE).map((path) => ({
    relativePath: relative(WEB_SOURCE_DIR, path).replaceAll("\\", "/"),
    source: readFileSync(path, "utf8"),
  }));

  it("names a W2 export or imports a W2 module only as listed", () => {
    expect(files.length).toBeGreaterThan(20);

    const uses = files.flatMap(({ relativePath, source }) =>
      w2ReachedBy(source).map((name) => `${relativePath}: ${name}`),
    );

    expect(uses.sort()).toEqual(PERMITTED_USES);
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
        "INTENT_STATUSES",
        "isAllowedIntentTransition",
        "IntentStatus",
      ]),
    );
  });

  // `import { X } …; export { X }`, a single-quoted specifier and `export *` all publish a module this census would
  // read no name from.
  it("reads a name from every W2 module that an index mentions", () => {
    const silent = W2_MODULES_BY_INDEX.flatMap(({ index, modules }) => {
      const indexText = readRepositoryText(index);
      return modules.filter(
        (moduleName) =>
          withoutComments(indexText).includes(`./${moduleName}.js`) &&
          namesExportedFrom(indexText, [moduleName]).length === 0,
      );
    });

    expect(silent).toEqual([]);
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

  it("reads every name of an export block that holds comments", () => {
    const index = [
      "export {",
      "  // composes a spend key",
      "  spendKeyOf,",
      "  /* and a grant's */ grantKeyOf,",
      '} from "./credit-keys.js";',
    ].join("\n");

    expect(namesExportedFrom(index, ["credit-keys"])).toEqual([
      "spendKeyOf",
      "grantKeyOf",
    ]);
  });

  it("names no W2 table, which raw SQL would reach with no W2 import", () => {
    const offenders = files
      .filter(({ source }) => W2_TABLE_NAME.test(source))
      .map(({ relativePath }) => relativePath);

    expect(offenders).toEqual([]);
    expect(W2_TABLE_NAME.test("select balance from credit_balances")).toBe(
      true,
    );
  });

  // The module list above is written by hand. A persistence module outside it that reaches the tables would be
  // published under names this census never reads.
  it("lists every persistence module that names a W2 table or imports a W2 module", () => {
    const unlisted = filesUnder(PERSISTENCE_SOURCE_DIR, SOURCE_FILE)
      .map((path) => relative(PERSISTENCE_SOURCE_DIR, path))
      .filter((path) => path !== "index.ts")
      .filter((path) =>
        belongsToW2(readFileSync(join(PERSISTENCE_SOURCE_DIR, path), "utf8")),
      )
      .filter((path) => !W2_MODULE_NAMES.includes(path.replace(/\.ts$/, "")));

    expect(unlisted).toEqual([]);
    expect(belongsToW2('import { x } from "./fake-billing-tables.js";')).toBe(
      true,
    );
    expect(belongsToW2("insert into provider_events default values")).toBe(
      true,
    );
    expect(belongsToW2("// reads credit_balances one day")).toBe(false);
  });

  it("passes as a control what W1 and W3a publish, which the application may use", () => {
    const source =
      'import { judgeCreditEntry, routePayment, type CreditPack } from "@lemnaria/configurator-domain";';

    expect(w2ReachedBy(source)).toEqual([]);
  });
});
