import { describe, expect, it, vi } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";
import { ACME } from "./organization/directory-for-tests";
import { readSource, sourceFilesMatching } from "./server-source-support";

/** What each Neon store was made over: the organization its executor was opened for. */
const constructed = vi.hoisted(() => ({
  organizationsOf: [] as { readonly store: string; readonly of: unknown }[],
}));

function recordingStore(store: string) {
  return vi.fn(function Store(executor: { organization: unknown }) {
    constructed.organizationsOf.push({ store, of: executor.organization });
  });
}

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
  NeonConfigurationRepository: recordingStore("configuration"),
  NeonShareLinkRepository: recordingStore("share-link"),
  NeonSentKitchenViewRepository: recordingStore("sent-kitchen-view"),
  NeonPresetRepository: vi.fn(),
}));

const repository = await import("@/lib/server/repository");
const { getDesignClaimRepository } = await import(
  "@/lib/server/account/design-claim-instance"
);

const NO_ARGUMENT_FIXTURES = [
  // @ts-expect-error -- every getter names the organization it serves (F-2); none derives it.
  () => repository.getRepository(),
  // @ts-expect-error -- see above.
  () => repository.getAuthorizedDesignRepository(),
  // @ts-expect-error -- see above.
  () => repository.getEditableDesignRepository(),
  // @ts-expect-error -- see above.
  () => repository.getShareLinkRepository(),
  // @ts-expect-error -- see above.
  () => repository.getSentKitchenViewRepository(),
  // @ts-expect-error -- see above.
  () => getDesignClaimRepository(),
];

const GETTERS_BY_NAME = {
  getRepository: repository.getRepository,
  getAuthorizedDesignRepository: repository.getAuthorizedDesignRepository,
  getEditableDesignRepository: repository.getEditableDesignRepository,
  getShareLinkRepository: repository.getShareLinkRepository,
  getSentKitchenViewRepository: repository.getSentKitchenViewRepository,
  getDesignClaimRepository,
} as const;

describe("the store getters (F-2, A-17)", () => {
  it("compile only with an organization: six fixtures that call one with no argument", () => {
    expect(NO_ARGUMENT_FIXTURES).toHaveLength(6);
  });

  it("makes no store when the modules are imported, so a build opens no connection", () => {
    expect(constructed.organizationsOf).toEqual([]);
  });

  it.each(Object.entries(GETTERS_BY_NAME))(
    "%s answers the same instance for the same organization and another for another",
    (_name, getter) => {
      const lemnaria = getter(LEMNARIA_ORGANIZATION_ID);

      expect(getter(LEMNARIA_ORGANIZATION_ID)).toBe(lemnaria);
      expect(getter(ACME.id)).not.toBe(lemnaria);
    },
  );

  it("shares one configuration repository per organization across its three ports", () => {
    const organization = ACME.id;

    const shared = repository.getRepository(organization);

    expect(repository.getAuthorizedDesignRepository(organization)).toBe(shared);
    expect(repository.getEditableDesignRepository(organization)).toBe(shared);
  });

  it("keeps the claim port apart from the configuration ports, so a test faking repository.ts whole leaves it alone", () => {
    expect(getDesignClaimRepository(ACME.id)).not.toBe(
      repository.getRepository(ACME.id),
    );
  });

  it("makes each store once per organization, over an executor opened for that organization", () => {
    const organizationsOfStore = (store: string) =>
      constructed.organizationsOf
        .filter((made) => made.store === store)
        .map(({ of }) => of);

    const bothOrganizations = [LEMNARIA_ORGANIZATION_ID, ACME.id];
    expect(organizationsOfStore("share-link")).toEqual(bothOrganizations);
    expect(organizationsOfStore("sent-kitchen-view")).toEqual(
      bothOrganizations,
    );
    // The configuration repository is made by two modules, the shared ports' and the claim's, once per organization each.
    expect(organizationsOfStore("configuration")).toEqual([
      ...bothOrganizations,
      ...bothOrganizations,
    ]);
  });
});

describe("the getter modules", () => {
  it("reads source: only the preset repository stays a module-level singleton (W6b)", () => {
    const withoutPreset = readSource("lib/server/repository.ts").replace(
      /let presetRepository[^;]*;/,
      "",
    );

    expect(withoutPreset).not.toMatch(/^let /m);
    expect(
      readSource("lib/server/account/design-claim-instance.ts"),
    ).not.toMatch(/^let /m);
    expect(readSource("lib/server/store-per-organization.ts")).not.toMatch(
      /^let /m,
    );
  });

  it("reads source: the get-or-create helper is defined once, and both getter modules use it", () => {
    const definitions = sourceFilesMatching(/function getOrCreateStoreFor\b/);

    expect(definitions).toEqual(["lib/server/store-per-organization.ts"]);
    for (const getterModule of [
      "lib/server/repository.ts",
      "lib/server/account/design-claim-instance.ts",
    ]) {
      expect(readSource(getterModule)).toMatch(/getOrCreateStoreFor\(/);
    }
  });
});
