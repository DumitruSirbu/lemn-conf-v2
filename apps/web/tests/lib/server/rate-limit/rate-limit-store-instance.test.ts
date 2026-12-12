import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { ACME } from "../organization/directory-for-tests";
import { readSource } from "../server-source-support";

// The setup puts a fake in place of this module for every other file; this file is about the module itself.
vi.unmock("@/lib/server/rate-limit/rate-limit-store-instance");

const constructed = vi.hoisted(() => ({
  organizationsOfStores: [] as unknown[],
}));

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
  NeonRateLimitStore: vi.fn(function Store(executor: {
    organization: unknown;
  }) {
    constructed.organizationsOfStores.push(executor.organization);
  }),
}));

const { getRateLimitStore } = await import(
  "@/lib/server/rate-limit/rate-limit-store-instance"
);

describe("getRateLimitStore", () => {
  it("makes no store when the module is imported, so a build opens no connection", () => {
    expect(constructed.organizationsOfStores).toEqual([]);
  });

  it("makes an organization's store on first use over an executor bound to it, and the same one for every use after", () => {
    const first = getRateLimitStore(LEMNARIA_ORGANIZATION_ID);
    const second = getRateLimitStore(LEMNARIA_ORGANIZATION_ID);

    expect(second).toBe(first);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
    ]);
  });

  it("makes another store for another organization, each over its own executor", () => {
    const lemnaria = getRateLimitStore(LEMNARIA_ORGANIZATION_ID);
    const acme = getRateLimitStore(ACME.id);

    expect(acme).not.toBe(lemnaria);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
      ACME.id,
    ]);
  });
});

describe("rate-limit-store-instance.ts", () => {
  const source = readSource(
    "lib/server/rate-limit/rate-limit-store-instance.ts",
  );

  it("reads source: begins with the server-only import and makes the store inside its getter alone", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source.match(/new NeonRateLimitStore\(/g)).toHaveLength(1);
    expect(source).toMatch(
      /export function getRateLimitStore\(\s*organization: OrganizationId,?\s*\)[\s\S]*new NeonRateLimitStore\(openScopedExecutor\(organization\)\)/,
    );
  });

  it("reads source: repository.ts, which sixteen route tests mock whole, does not hold it", () => {
    expect(readSource("lib/server/repository.ts")).not.toMatch(
      /RateLimitStore/,
    );
  });
});
