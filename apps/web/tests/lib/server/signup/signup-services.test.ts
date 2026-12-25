import { beforeEach, describe, expect, it, vi } from "vitest";

import { readSource } from "../server-source-support";

// The setup puts a fake in place of this module for every other file; this file is about the module itself.
vi.unmock("@/lib/server/signup/signup-services");

const constructed = vi.hoisted(() => ({
  stores: [] as unknown[],
  failures: 0,
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  NeonPublicSignUpStore: vi.fn(function Store(this: unknown) {
    if (constructed.failures > 0) {
      constructed.failures -= 1;
      throw new Error("the store cannot be made");
    }
    constructed.stores.push(this);
  }),
}));

type SignUpServicesModule =
  typeof import("@/lib/server/signup/signup-services");

describe("getSignUpServices", () => {
  let getSignUpServices: SignUpServicesModule["getSignUpServices"];

  beforeEach(async () => {
    vi.resetModules();
    constructed.stores.length = 0;
    constructed.failures = 0;
    ({ getSignUpServices } = await import(
      "@/lib/server/signup/signup-services"
    ));
  });

  it("makes no store when the module is imported, so a build opens no connection", () => {
    expect(constructed.stores).toEqual([]);
  });

  it("does not cache a construction that failed: the throw is the caller's and the next call builds again", () => {
    constructed.failures = 1;

    expect(() => getSignUpServices()).toThrow("the store cannot be made");
    expect(constructed.stores).toEqual([]);

    const services = getSignUpServices();

    expect(constructed.stores).toHaveLength(1);
    expect(services.signUps).toBe(constructed.stores[0]);
  });

  it("makes the one store on first use and the same one for every use after", () => {
    const first = getSignUpServices();
    const second = getSignUpServices();

    expect(second).toBe(first);
    expect(constructed.stores).toHaveLength(1);
  });
});

describe("signup-services.ts", () => {
  const source = readSource("lib/server/signup/signup-services.ts");

  it("reads source: begins with the server-only import and makes the store inside its getter alone", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source.match(/new NeonPublicSignUpStore\(/g)).toHaveLength(1);
    expect(source).toMatch(
      /export function getSignUpServices\(\): SignUpServices \{\s*services \?\?= \{ signUps: new NeonPublicSignUpStore\(\) \};/,
    );
  });

  it("reads source: catches nothing, so a construction failure surfaces to the caller's step", () => {
    const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");

    expect(code).not.toMatch(/\bcatch\b/);
  });
});
