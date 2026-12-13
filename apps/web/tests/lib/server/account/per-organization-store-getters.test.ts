import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { ACME } from "../organization/directory-for-tests";
import { readSource } from "../server-source-support";

// W4b-9: each getter takes the organization its caller resolved and keeps one store per organization, over an executor
// bound to it. Nothing here is faked but the persistence package, so what is asserted is the getter's own wiring.

const constructed = vi.hoisted(() => ({
  stores: [] as { store: string; organization: unknown }[],
}));

vi.mock("@lemnaria/persistence", () => {
  const storeClass = (store: string) =>
    vi.fn(function Store(executor: { organization: unknown }) {
      constructed.stores.push({ store, organization: executor.organization });
    });
  return {
    openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
    NeonAccountStore: storeClass("account"),
    NeonSessionStore: storeClass("session"),
    NeonAccountKitchenStore: storeClass("kitchen"),
    NeonSentMarkStore: storeClass("sent-mark"),
  };
});

const { getAccountStore } = await import(
  "@/lib/server/account/account-store-instance"
);
const { getSessionStore } = await import(
  "@/lib/server/account/session-store-instance"
);
const { getAccountKitchenStore } = await import(
  "@/lib/server/account/account-kitchen-store-instance"
);
const { getSentMarkStore } = await import(
  "@/lib/server/contact/sent-mark-store-instance"
);

const GETTERS = [
  { name: "getAccountStore", store: "account", get: getAccountStore },
  { name: "getSessionStore", store: "session", get: getSessionStore },
  {
    name: "getAccountKitchenStore",
    store: "kitchen",
    get: getAccountKitchenStore,
  },
  { name: "getSentMarkStore", store: "sent-mark", get: getSentMarkStore },
] as const;

const SOURCES = [
  {
    path: "lib/server/account/account-store-instance.ts",
    getter: "getAccountStore",
    store: "NeonAccountStore",
  },
  {
    path: "lib/server/account/session-store-instance.ts",
    getter: "getSessionStore",
    store: "NeonSessionStore",
  },
  {
    path: "lib/server/account/account-kitchen-store-instance.ts",
    getter: "getAccountKitchenStore",
    store: "NeonAccountKitchenStore",
  },
  {
    path: "lib/server/contact/sent-mark-store-instance.ts",
    getter: "getSentMarkStore",
    store: "NeonSentMarkStore",
  },
] as const;

function storesMadeFor(store: string, organization: unknown): number {
  return constructed.stores.filter(
    (made) => made.store === store && made.organization === organization,
  ).length;
}

describe("the per-organization store getters", () => {
  it("make no store when the modules are imported, so a build opens no connection", () => {
    expect(constructed.stores).toEqual([]);
  });

  describe.each(GETTERS)("$name", ({ store, get }) => {
    it("makes an organization's store on first use over an executor bound to it, and the same one for every use after", () => {
      const first = get(LEMNARIA_ORGANIZATION_ID);
      const second = get(LEMNARIA_ORGANIZATION_ID);

      expect(second).toBe(first);
      expect(storesMadeFor(store, LEMNARIA_ORGANIZATION_ID)).toBe(1);
    });

    it("makes another store for another organization, each over its own executor", () => {
      const lemnaria = get(LEMNARIA_ORGANIZATION_ID);
      const acme = get(ACME.id);

      expect(acme).not.toBe(lemnaria);
      expect(storesMadeFor(store, ACME.id)).toBe(1);
      expect(storesMadeFor(store, LEMNARIA_ORGANIZATION_ID)).toBe(1);
    });
  });
});

describe("a call to a getter with no organization", () => {
  // Vitest does not typecheck: `tsc` is the evidence, and each directive below fails it as TS2578 (an unused directive)
  // the day the parameter becomes optional. The closures are never called.
  const callsWithoutAnOrganization = [
    // @ts-expect-error the account store's organization is required: no default organization may answer for a request
    () => getAccountStore(),
    // @ts-expect-error the session store's organization is required: no default organization may answer for a request
    () => getSessionStore(),
    // @ts-expect-error the kitchen store's organization is required: no default organization may answer for a request
    () => getAccountKitchenStore(),
    // @ts-expect-error the sent mark's organization is required: no default organization may answer for a request
    () => getSentMarkStore(),
  ];

  it("fails to type-check for each of the four getters, which each declare the organization as their one parameter", () => {
    expect(callsWithoutAnOrganization).toHaveLength(GETTERS.length);
    for (const { get } of GETTERS) {
      expect(get).toHaveLength(1);
    }
  });
});

describe.each(SOURCES)("$path", ({ path, getter, store }) => {
  const source = readSource(path);

  it("reads source: begins with the server-only import and makes the store inside its getter alone, over a scoped executor", () => {
    expect(source.startsWith('import "server-only";\n')).toBe(true);
    expect(source.match(new RegExp(`new ${store}\\(`, "g"))).toHaveLength(1);
    expect(source).toMatch(
      new RegExp(
        `export function ${getter}\\(\\s*organization: OrganizationId,?\\s*\\)[\\s\\S]*new ${store}\\(\\s*openScopedExecutor\\(organization\\),?\\s*\\)`,
      ),
    );
  });

  it("reads source: holds no default organization and reads no variable", () => {
    expect(source).not.toMatch(/LEMNARIA|process\.env|\?\?=/);
  });

  it("reads source: repository.ts, which route tests mock whole, does not hold it", () => {
    expect(readSource("lib/server/repository.ts")).not.toMatch(
      new RegExp(store),
    );
  });
});
