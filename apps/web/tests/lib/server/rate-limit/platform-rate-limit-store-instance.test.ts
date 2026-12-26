import { describe, expect, it, vi } from "vitest";

import { readSource } from "../server-source-support";

// The setup puts a fake in place of this module for every other file; this file is about the module itself.
vi.unmock("@/lib/server/rate-limit/platform-rate-limit-store-instance");

const constructed = vi.hoisted(() => ({ stores: [] as unknown[] }));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  NeonPlatformRateLimitStore: vi.fn(function Store(this: unknown) {
    constructed.stores.push(this);
  }),
}));

const { getPlatformRateLimitStore } = await import(
  "@/lib/server/rate-limit/platform-rate-limit-store-instance"
);

describe("getPlatformRateLimitStore", () => {
  it("makes no store when the module is imported, so a build opens no connection", () => {
    expect(constructed.stores).toEqual([]);
  });

  it("makes the one store on first use and the same one for every use after, over no organization", () => {
    const first = getPlatformRateLimitStore();
    const second = getPlatformRateLimitStore();

    expect(second).toBe(first);
    expect(constructed.stores).toHaveLength(1);
  });
});

describe("platform-rate-limit-store-instance.ts", () => {
  const source = readSource(
    "lib/server/rate-limit/platform-rate-limit-store-instance.ts",
  );

  it("reads source: begins with the server-only import and makes the store inside its getter alone", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source.match(/new NeonPlatformRateLimitStore\(/g)).toHaveLength(1);
    expect(source).toMatch(
      /export function getPlatformRateLimitStore\(\): RateLimitStore \{\s*platformStore \?\?= new NeonPlatformRateLimitStore\(\);/,
    );
  });

  it("reads source: names no organization in its code and takes no argument", () => {
    const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

    expect(code).not.toMatch(/organization/i);
  });

  it("reads source: repository.ts, which route tests mock whole, does not hold it", () => {
    expect(readSource("lib/server/repository.ts")).not.toMatch(
      /PlatformRateLimitStore/,
    );
  });
});
