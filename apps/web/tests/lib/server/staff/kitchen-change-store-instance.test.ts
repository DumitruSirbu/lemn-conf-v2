import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { ACME } from "../organization/directory-for-tests";
import { readSource } from "../server-source-support";

// A test of the module itself: it reaches the real getter, not a world's.
vi.unmock("@/lib/server/staff/kitchen-change-store-instance");

const constructed = vi.hoisted(() => ({
  organizationsOfStores: [] as unknown[],
}));

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
  NeonKitchenChangeStore: vi.fn(function Store(executor: {
    organization: unknown;
  }) {
    constructed.organizationsOfStores.push(executor.organization);
  }),
}));

const { getKitchenChangeStore } = await import(
  "@/lib/server/staff/kitchen-change-store-instance"
);

describe("getKitchenChangeStore", () => {
  it("makes no store when the module is imported, so a build opens no connection", () => {
    expect(constructed.organizationsOfStores).toEqual([]);
  });

  it("makes an organization's store on first use over an executor bound to it, and the same one for every use after", () => {
    const first = getKitchenChangeStore(LEMNARIA_ORGANIZATION_ID);
    const second = getKitchenChangeStore(LEMNARIA_ORGANIZATION_ID);

    expect(second).toBe(first);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
    ]);
  });

  it("makes another store for another organization, each over its own executor", () => {
    const lemnaria = getKitchenChangeStore(LEMNARIA_ORGANIZATION_ID);
    const acme = getKitchenChangeStore(ACME.id);

    expect(acme).not.toBe(lemnaria);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
      ACME.id,
    ]);
  });

  it("requires an organization: a call without one is a compile error", () => {
    const neverCalled = () => {
      // @ts-expect-error The getter has no default organization.
      getKitchenChangeStore();
    };

    expect(neverCalled).toBeTypeOf("function");
  });
});

describe("kitchen-change-store-instance.ts", () => {
  const source = readSource(
    "lib/server/staff/kitchen-change-store-instance.ts",
  );

  it("reads source: keeps its stores in a map by organization, never in a `let` binding, and makes one inside its getter", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source).toMatch(/new Map<OrganizationId,\s*KitchenChangeStore>\(\)/);
    expect(source).not.toMatch(/^let /m);
    expect(source.match(/new NeonKitchenChangeStore\(/g)).toHaveLength(1);
    expect(source).toMatch(
      /new NeonKitchenChangeStore\(\s*openScopedExecutor\(organization\),?\s*\)/,
    );
  });
});
