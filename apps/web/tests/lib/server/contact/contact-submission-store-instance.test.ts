import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { ACME } from "../organization/directory-for-tests";
import { readSource } from "../server-source-support";

const constructed = vi.hoisted(() => ({
  organizationsOfStores: [] as unknown[],
}));

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
  NeonContactSubmissionStore: vi.fn(function ContactSubmissionStore(executor: {
    organization: unknown;
  }) {
    constructed.organizationsOfStores.push(executor.organization);
  }),
}));

const { getContactSubmissionStore } = await import(
  "@/lib/server/contact/contact-submission-store-instance"
);

describe("getContactSubmissionStore", () => {
  it("makes no store when the module is imported, so a build opens no connection", () => {
    expect(constructed.organizationsOfStores).toEqual([]);
  });

  it("makes an organization's store on first use over an executor bound to it, and the same one for every use after", () => {
    const first = getContactSubmissionStore(LEMNARIA_ORGANIZATION_ID);
    const second = getContactSubmissionStore(LEMNARIA_ORGANIZATION_ID);

    expect(second).toBe(first);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
    ]);
  });

  it("makes another store for another organization, each over its own executor", () => {
    const lemnaria = getContactSubmissionStore(LEMNARIA_ORGANIZATION_ID);
    const acme = getContactSubmissionStore(ACME.id);

    expect(acme).not.toBe(lemnaria);
    expect(constructed.organizationsOfStores).toEqual([
      LEMNARIA_ORGANIZATION_ID,
      ACME.id,
    ]);
  });

  it("requires an organization: a call without one is a compile error", () => {
    const neverCalled = () => {
      // @ts-expect-error The getter has no default organization.
      getContactSubmissionStore();
    };

    expect(neverCalled).toBeTypeOf("function");
  });
});

describe("contact-submission-store-instance.ts", () => {
  const source = readSource(
    "lib/server/contact/contact-submission-store-instance.ts",
  );

  it("reads source: begins with the server-only import, keeps its stores in a map by organization and never in a `let` binding, and makes one inside its getter alone", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source).toMatch(
      /new Map<\s*OrganizationId,\s*ContactSubmissionDatabase\s*>\(\)/,
    );
    expect(source).not.toMatch(/^let /m);
    expect(source.match(/new NeonContactSubmissionStore\(/g)).toHaveLength(1);
    expect(source).toMatch(
      /new NeonContactSubmissionStore\(\s*openScopedExecutor\(organization\),?\s*\)/,
    );
  });

  it("reads source: holds no secret and reads no variable", () => {
    expect(source).not.toMatch(/process\.env|DIGEST_SECRET/);
  });

  it("reads source: repository.ts, which route tests mock whole, does not hold it", () => {
    expect(readSource("lib/server/repository.ts")).not.toMatch(
      /ContactSubmissionStore/,
    );
  });
});
