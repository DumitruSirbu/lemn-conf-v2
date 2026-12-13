import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { ACME } from "../organization/directory-for-tests";
import { readSource } from "../server-source-support";

// A test of the module itself: it reaches the real getter, not a world's.
vi.unmock("@/lib/server/staff/staff-audit-store-instance");

const constructed = vi.hoisted(() => ({
  organizationsOfStores: [] as unknown[],
}));

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
  NeonStaffAuditStore: vi.fn(function Store(executor: {
    organization: unknown;
  }) {
    constructed.organizationsOfStores.push(executor.organization);
  }),
}));

const { getStaffAuditStore } = await import(
  "@/lib/server/staff/staff-audit-store-instance"
);

describe("getStaffAuditStore", () => {
  it("makes no store when the module is imported, so a build opens no connection", () => {
    expect(constructed.organizationsOfStores).toEqual([]);
  });

  it("makes an organization's store on first use over an executor bound to it, and the same one for every use after", () => {
    const first = getStaffAuditStore(LEMNARIA_ORGANIZATION_ID);
    const second = getStaffAuditStore(LEMNARIA_ORGANIZATION_ID);

    expect(second).toBe(first);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
    ]);
  });

  it("makes another store for another organization, each over its own executor", () => {
    const lemnaria = getStaffAuditStore(LEMNARIA_ORGANIZATION_ID);
    const acme = getStaffAuditStore(ACME.id);

    expect(acme).not.toBe(lemnaria);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
      ACME.id,
    ]);
  });

  it("requires an organization: a call without one is a compile error", () => {
    const neverCalled = () => {
      // @ts-expect-error The getter has no default organization.
      getStaffAuditStore();
    };

    expect(neverCalled).toBeTypeOf("function");
  });
});

describe("staff-audit-store-instance.ts", () => {
  const source = readSource("lib/server/staff/staff-audit-store-instance.ts");

  it("reads source: keeps its stores in a map by organization, never in a `let` binding, and makes one inside its getter", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source).toMatch(/new Map<OrganizationId, StaffAuditStore>\(\)/);
    expect(source).not.toMatch(/^let /m);
    expect(source.match(/new NeonStaffAuditStore\(/g)).toHaveLength(1);
    expect(source).toMatch(
      /new NeonStaffAuditStore\(openScopedExecutor\(organization\)\)/,
    );
  });
});
