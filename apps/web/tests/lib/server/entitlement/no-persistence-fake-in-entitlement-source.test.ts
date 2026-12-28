import { readdirSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readSource } from "../server-source-support";

const ENTITLEMENT_DIRECTORY = "lib/server/entitlement";
const NAMES_A_PERSISTENCE_FAKE = /\bFake[A-Z]\w*|fake-[a-z-]+-store/;

function sourceFilesOfEntitlementDirectory(): string[] {
  return readdirSync(
    new URL(`../../../../src/${ENTITLEMENT_DIRECTORY}/`, import.meta.url),
  )
    .filter((name) => name.endsWith(".ts"))
    .map((name) => `${ENTITLEMENT_DIRECTORY}/${name}`);
}

describe("which entitlement files name a persistence fake", () => {
  it.each([
    "import { FakeDailyAllowanceStore } from '@lemnaria/persistence';",
    "new FakePremiumPassStore(organization)",
    "const tables = new FakeDailyAllowanceTables();",
    'import x from "../../persistence/src/fake-daily-allowance-store.js";',
  ])("reads source: the pattern recognises %s", (text) => {
    expect(NAMES_A_PERSISTENCE_FAKE.test(text)).toBe(true);
  });

  it.each([
    "import { NeonDailyAllowanceStore } from '@lemnaria/persistence';",
    "import type { PremiumPassStore } from '@lemnaria/persistence';",
  ])("reads source: the pattern leaves out %s", (text) => {
    expect(NAMES_A_PERSISTENCE_FAKE.test(text)).toBe(false);
  });

  it("reads source: finds no file of lib/server/entitlement that names a fake", () => {
    const files = sourceFilesOfEntitlementDirectory();

    expect(files).toEqual(
      expect.arrayContaining([
        `${ENTITLEMENT_DIRECTORY}/request-entitlements.ts`,
        `${ENTITLEMENT_DIRECTORY}/daily-allowance-store-instance.ts`,
        `${ENTITLEMENT_DIRECTORY}/premium-pass-store-instance.ts`,
        `${ENTITLEMENT_DIRECTORY}/free-allowance-figure.ts`,
      ]),
    );
    expect(
      files.filter((file) => NAMES_A_PERSISTENCE_FAKE.test(readSource(file))),
    ).toEqual([]);
  });
});
