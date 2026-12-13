import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { ACME } from "../organization/directory-for-tests";
import { readSource } from "../server-source-support";

// A test of the module itself: it reaches the real getter, not a world's.
vi.unmock("@/lib/server/staff/staff-kitchen-reader-instance");

const constructed = vi.hoisted(() => ({
  organizationsOfReaders: [] as unknown[],
}));

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
  NeonStaffKitchenReader: vi.fn(function Reader(executor: {
    organization: unknown;
  }) {
    constructed.organizationsOfReaders.push(executor.organization);
  }),
}));

const { getStaffKitchenReader } = await import(
  "@/lib/server/staff/staff-kitchen-reader-instance"
);

describe("getStaffKitchenReader", () => {
  it("makes no reader when the module is imported, so a build opens no connection", () => {
    expect(constructed.organizationsOfReaders).toEqual([]);
  });

  it("makes an organization's reader on first use over an executor bound to it, and the same one for every use after", () => {
    const first = getStaffKitchenReader(LEMNARIA_ORGANIZATION_ID);
    const second = getStaffKitchenReader(LEMNARIA_ORGANIZATION_ID);

    expect(second).toBe(first);
    expect(constructed.organizationsOfReaders).toEqual([
      LEMNARIA_ORGANIZATION_ID,
    ]);
  });

  it("makes another reader for another organization, each over its own executor", () => {
    const lemnaria = getStaffKitchenReader(LEMNARIA_ORGANIZATION_ID);
    const acme = getStaffKitchenReader(ACME.id);

    expect(acme).not.toBe(lemnaria);
    expect(constructed.organizationsOfReaders).toEqual([
      LEMNARIA_ORGANIZATION_ID,
      ACME.id,
    ]);
  });

  it("requires an organization: a call without one is a compile error", () => {
    const neverCalled = () => {
      // @ts-expect-error The getter has no default organization.
      getStaffKitchenReader();
    };

    expect(neverCalled).toBeTypeOf("function");
  });
});

describe("staff-kitchen-reader-instance.ts", () => {
  const source = readSource(
    "lib/server/staff/staff-kitchen-reader-instance.ts",
  );

  it("reads source: keeps its readers in a map by organization, never in a `let` binding, and makes one inside its getter", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source).toMatch(/new Map<OrganizationId, StaffKitchenReader>\(\)/);
    expect(source).not.toMatch(/^let /m);
    expect(source.match(/new NeonStaffKitchenReader\(/g)).toHaveLength(1);
    expect(source).toMatch(
      /new NeonStaffKitchenReader\(openScopedExecutor\(organization\)\)/,
    );
  });
});
