import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { ACME } from "../organization/directory-for-tests";
import { readSource } from "../server-source-support";

// The setup puts a world's store in place of this module for every other file; this file is about the module itself.
vi.unmock("@/lib/server/entitlement/premium-pass-store-instance");

const constructed = vi.hoisted(() => ({
  organizationsOfStores: [] as unknown[],
}));

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
  NeonPremiumPassStore: vi.fn(function Store(executor: {
    organization: unknown;
  }) {
    constructed.organizationsOfStores.push(executor.organization);
  }),
}));

const { getPremiumPassStore } = await import(
  "@/lib/server/entitlement/premium-pass-store-instance"
);

describe("getPremiumPassStore", () => {
  it("makes no store when the module is imported, so a build opens no connection", () => {
    expect(constructed.organizationsOfStores).toEqual([]);
  });

  it("makes an organization's store on first use over an executor bound to it, and the same one for every use after", () => {
    const first = getPremiumPassStore(LEMNARIA_ORGANIZATION_ID);
    const second = getPremiumPassStore(LEMNARIA_ORGANIZATION_ID);

    expect(second).toBe(first);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
    ]);
  });

  it("makes another store for another organization, each over its own executor", () => {
    const lemnaria = getPremiumPassStore(LEMNARIA_ORGANIZATION_ID);
    const acme = getPremiumPassStore(ACME.id);

    expect(acme).not.toBe(lemnaria);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
      ACME.id,
    ]);
  });
});

describe("premium-pass-store-instance.ts", () => {
  const source = readSource(
    "lib/server/entitlement/premium-pass-store-instance.ts",
  );

  it("reads source: begins with the server-only import and makes the store inside its getter alone", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source.match(/new NeonPremiumPassStore\(/g)).toHaveLength(1);
  });

  it("reads source: repository.ts, which route tests mock whole, does not hold it", () => {
    expect(readSource("lib/server/repository.ts")).not.toMatch(
      /NeonPremiumPassStore/,
    );
  });
});
