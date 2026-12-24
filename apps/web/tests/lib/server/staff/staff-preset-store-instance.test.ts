import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { ACME } from "../organization/directory-for-tests";
import { readSource } from "../server-source-support";

// The setup puts a store the test's world registers in place of this module; this file is about the module itself.
vi.unmock("@/lib/server/staff/staff-preset-store-instance");

const constructed = vi.hoisted(() => ({
  organizationsOfStores: [] as unknown[],
}));

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
  NeonStaffPresetStore: vi.fn(function Store(executor: {
    organization: unknown;
  }) {
    constructed.organizationsOfStores.push(executor.organization);
  }),
}));

const { getStaffPresetStore } = await import(
  "@/lib/server/staff/staff-preset-store-instance"
);

describe("getStaffPresetStore", () => {
  it("makes no store when the module is imported, so a build opens no connection", () => {
    expect(constructed.organizationsOfStores).toEqual([]);
  });

  it("makes an organization's store on first use over an executor bound to it, and the same one for every use after", () => {
    const first = getStaffPresetStore(LEMNARIA_ORGANIZATION_ID);
    const second = getStaffPresetStore(LEMNARIA_ORGANIZATION_ID);

    expect(second).toBe(first);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
    ]);
  });

  it("makes another store for another organization, each over its own executor", () => {
    const lemnaria = getStaffPresetStore(LEMNARIA_ORGANIZATION_ID);
    const acme = getStaffPresetStore(ACME.id);

    expect(acme).not.toBe(lemnaria);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
      ACME.id,
    ]);
  });

  it("does not compile a call that names no organization", () => {
    // @ts-expect-error -- the organization is required (W6b-5); a default would write another tenant's presets.
    const call = () => getStaffPresetStore();

    expect(call).toBeTypeOf("function");
  });
});

describe("staff-preset-store-instance.ts", () => {
  const source = readSource("lib/server/staff/staff-preset-store-instance.ts");

  it("reads source: begins with the server-only import and makes the store inside its getter alone", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source.match(/new NeonStaffPresetStore\(/g)).toHaveLength(1);
    expect(source).toMatch(
      /export const getStaffPresetStore = perOrganization<StaffPresetStore>\(\s*\(organization\) =>\s*new NeonStaffPresetStore\(openScopedExecutor\(organization\)\)/,
    );
  });

  it("reads source: holds no single module-level instance", () => {
    expect(source).not.toMatch(/\blet\s+\w+[^=;]*\|\s*undefined/);
  });
});
