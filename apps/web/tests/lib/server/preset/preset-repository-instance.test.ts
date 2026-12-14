import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { ACME } from "../organization/directory-for-tests";
import { readSource } from "../server-source-support";

const constructed = vi.hoisted(() => ({
  organizationsOfRepositories: [] as unknown[],
}));

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
  NeonPresetRepository: vi.fn(function Repository(executor: {
    organization: unknown;
  }) {
    constructed.organizationsOfRepositories.push(executor.organization);
  }),
}));

const { getPresetRepository } = await import(
  "@/lib/server/preset/preset-repository-instance"
);

describe("getPresetRepository", () => {
  it("makes no repository when the module is imported, so a build opens no connection", () => {
    expect(constructed.organizationsOfRepositories).toEqual([]);
  });

  it("makes an organization's repository on first use over an executor bound to it, and the same one for every use after", () => {
    const first = getPresetRepository(LEMNARIA_ORGANIZATION_ID);
    const second = getPresetRepository(LEMNARIA_ORGANIZATION_ID);

    expect(second).toBe(first);
    expect(constructed.organizationsOfRepositories).toEqual([
      LEMNARIA_ORGANIZATION_ID,
    ]);
  });

  it("makes another repository for another organization, each over its own executor", () => {
    const lemnaria = getPresetRepository(LEMNARIA_ORGANIZATION_ID);
    const acme = getPresetRepository(ACME.id);

    expect(acme).not.toBe(lemnaria);
    expect(constructed.organizationsOfRepositories).toEqual([
      LEMNARIA_ORGANIZATION_ID,
      ACME.id,
    ]);
  });

  it("does not compile a call that names no organization", () => {
    // @ts-expect-error -- the organization is required (W6b-5); a default would read another tenant's presets.
    const call = () => getPresetRepository();

    expect(call).toBeTypeOf("function");
  });
});

describe("preset-repository-instance.ts", () => {
  const source = readSource("lib/server/preset/preset-repository-instance.ts");

  it("reads source: begins with the server-only import and makes the repository inside its getter alone", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source.match(/new NeonPresetRepository\(/g)).toHaveLength(1);
    expect(source).toMatch(
      /export const getPresetRepository = perOrganization<PresetRepository>\(\s*\(organization\) =>\s*new NeonPresetRepository\(openScopedExecutor\(organization\)\)/,
    );
  });

  it("reads source: holds no single module-level instance", () => {
    expect(source).not.toMatch(/\blet\s+\w+[^=;]*\|\s*undefined/);
  });

  it("reads source: repository.ts, which route tests mock whole, no longer holds the preset getter", () => {
    expect(readSource("lib/server/repository.ts")).not.toMatch(
      /PresetRepository|getPresetRepository/,
    );
  });
});
