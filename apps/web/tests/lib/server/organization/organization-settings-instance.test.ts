import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { readSource } from "../server-source-support";
import { ACME, BETA } from "./directory-for-tests";

// The setup puts a fake in place of this module for every other file; this file is about the module itself.
vi.unmock("@/lib/server/organization/organization-settings-instance");

const world = vi.hoisted(() => ({
  organizationsOfStores: [] as unknown[],
  openingFails: false,
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openScopedExecutor: vi.fn((organization: unknown) => {
    if (world.openingFails) throw new Error("DATABASE_URL is missing");
    return { organization };
  }),
  NeonOrganizationSettingsStore: vi.fn(function Store(executor: {
    organization: unknown;
  }) {
    world.organizationsOfStores.push(executor.organization);
  }),
}));

const { getOrganizationSettingsStore } = await import(
  "@/lib/server/organization/organization-settings-instance"
);

describe("getOrganizationSettingsStore", () => {
  it("makes no store when the module is imported, so a build opens no connection", () => {
    expect(world.organizationsOfStores).toEqual([]);
  });

  it("makes an organization's store on first use over an executor bound to it, and the same one for every use after", () => {
    const first = getOrganizationSettingsStore(LEMNARIA_ORGANIZATION_ID);
    const second = getOrganizationSettingsStore(LEMNARIA_ORGANIZATION_ID);

    expect(second).toBe(first);
    expect(world.organizationsOfStores).toEqual([LEMNARIA_ORGANIZATION_ID]);
  });

  it("makes another store for another organization, each over its own executor", () => {
    const lemnaria = getOrganizationSettingsStore(LEMNARIA_ORGANIZATION_ID);
    const acme = getOrganizationSettingsStore(ACME.id);

    expect(acme).not.toBe(lemnaria);
    expect(world.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
      ACME.id,
    ]);
  });

  it("keeps nothing of a store that could not be opened, so the next use tries again", () => {
    world.openingFails = true;
    expect(() => getOrganizationSettingsStore(BETA.id)).toThrow(
      "DATABASE_URL is missing",
    );
    world.openingFails = false;

    expect(getOrganizationSettingsStore(BETA.id)).toBeDefined();
  });

  it("does not compile a call that names no organization", () => {
    // @ts-expect-error -- the organization is required; a default would read another tenant's settings.
    const call = () => getOrganizationSettingsStore();

    expect(call).toBeTypeOf("function");
  });
});

describe("organization-settings-instance.ts", () => {
  const source = readSource(
    "lib/server/organization/organization-settings-instance.ts",
  );

  it("reads source: begins with the server-only import and makes the store inside its getter alone", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source.match(/new NeonOrganizationSettingsStore\(/g)).toHaveLength(
      1,
    );
    expect(source).toMatch(
      /export const getOrganizationSettingsStore =\s*perOrganization<OrganizationSettingsStore>\(\s*\(organization\) =>\s*new NeonOrganizationSettingsStore\(openScopedExecutor\(organization\)\)/,
    );
  });

  it("reads source: holds no single module-level instance", () => {
    expect(source).not.toMatch(/\blet\s+\w+[^=;]*\|\s*undefined/);
  });

  it("reads source: repository.ts, which route tests mock whole, does not hold the settings getter", () => {
    expect(readSource("lib/server/repository.ts")).not.toMatch(
      /OrganizationSettings/,
    );
  });
});
