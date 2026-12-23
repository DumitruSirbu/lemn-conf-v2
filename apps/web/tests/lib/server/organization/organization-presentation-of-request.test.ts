import type { OrganizationSettings } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
  SETTINGS_SLOT,
} from "../../../support/organization-settings-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { readSource } from "../server-source-support";
import {
  ACME,
  ACME_HOST,
  directoryWithFallback,
  directoryWithoutFallback,
  SUSPENDED_HOST,
} from "./directory-for-tests";

// M23 W2 S4 (D4, D6, D7): what a layout and a handler learn of their organization's settings. The reader is the real
// one over the fake store the setup puts in place; the directory is the world's, with Lemnaria the fallback.

const UNREADABLE_PRESENTATION = {
  offeredLocales: ["ro", "ru"],
  defaultLocale: "ro",
  isShopPhoneShown: false,
};

function settingsOf(overrides: Partial<OrganizationSettings>) {
  return { ...LEMNARIA_SETTINGS, ...overrides };
}

async function freshModule() {
  vi.resetModules();
  return import(
    "@/lib/server/organization/organization-presentation-of-request"
  );
}

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("presentationOfOrganization: what the settings say, and nothing else", () => {
  it("is exactly the offered languages, the default and the phone flag, for Lemnaria's row", async () => {
    const { presentationOfOrganization } = await freshModule();

    const reading = await presentationOfOrganization(LEMNARIA_ORGANIZATION_ID);

    expect(reading).toEqual({
      areSettingsRead: true,
      presentation: {
        offeredLocales: ["ro", "ru"],
        defaultLocale: "ro",
        isShopPhoneShown: true,
      },
    });
  });

  it("shows no phone where the flag is false, and offers only what the row offers", async () => {
    seedSettings(
      ACME.id,
      settingsOf({
        locales: ["ru"],
        defaultLocale: "ru",
        usesDeploymentShopPhone: false,
      }),
    );
    const { presentationOfOrganization } = await freshModule();

    const reading = await presentationOfOrganization(ACME.id);

    expect(reading.presentation).toEqual({
      offeredLocales: ["ru"],
      defaultLocale: "ru",
      isShopPhoneShown: false,
    });
  });

  it("holds no field of the row beyond those three, whatever the row holds", async () => {
    seedSettings(
      ACME.id,
      settingsOf({
        displayName: "SECRET-NAME-3321",
        notificationAddress: "owner-3321@secret.example",
      }),
    );
    const { presentationOfOrganization } = await freshModule();

    const reading = await presentationOfOrganization(ACME.id);

    expect(Object.keys(reading.presentation).sort()).toEqual([
      "defaultLocale",
      "isShopPhoneShown",
      "offeredLocales",
    ]);
    expect(JSON.stringify(reading)).not.toMatch(/SECRET|secret\.example/);
  });

  it.each([
    ["no row", () => undefined],
    [
      "a store that fails",
      () =>
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new Error("the database is down")),
        ),
    ],
    [
      "a row that offers no language the platform serves",
      () => {
        seedSettings(
          ACME.id,
          settingsOf({ locales: ["en"], defaultLocale: "en" }),
        );
      },
    ],
  ])(
    "reads as every platform language and no phone, and enforces nothing, for %s",
    async (_name, arrange) => {
      arrange();
      const { presentationOfOrganization, isLocaleRefused } =
        await freshModule();

      const reading = await presentationOfOrganization(ACME.id);

      expect(reading).toEqual({
        areSettingsRead: false,
        presentation: UNREADABLE_PRESENTATION,
      });
      expect(isLocaleRefused(reading, "ro")).toBe(false);
      expect(isLocaleRefused(reading, "ru")).toBe(false);
    },
  );

  it("does not fail when the reader's first lines throw, as a slot holding what it did not write makes them", async () => {
    const hostile = new Proxy(
      {},
      {
        getOwnPropertyDescriptor: () => {
          throw new Error("a slot that is not plain data");
        },
      },
    );
    (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = hostile;
    const { presentationOfOrganization } = await freshModule();

    const reading = await presentationOfOrganization(ACME.id);

    expect(reading.areSettingsRead).toBe(false);
    expect(reading.presentation).toEqual(UNREADABLE_PRESENTATION);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "[organization]",
      expect.objectContaining({ cause: "store-unavailable" }),
    );
  });

  it("is no presentation when a shared slot holds a default the organization does not offer", async () => {
    (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = {
      [String(ACME.id)]: {
        settings: settingsOf({ locales: ["ru"], defaultLocale: "ro" }),
        askedAtMs: Date.now(),
      },
    };
    const { presentationOfOrganization } = await freshModule();

    const reading = await presentationOfOrganization(ACME.id);

    expect(reading.areSettingsRead).toBe(false);
  });
});

describe("isLocaleRefused: only a locale the organization does not offer, and only when its settings were read", () => {
  it("refuses ro under {ru} and serves ru, and refuses nothing where the settings were not read", async () => {
    const { isLocaleRefused } = await freshModule();
    const read = {
      areSettingsRead: true,
      presentation: {
        offeredLocales: ["ru"],
        defaultLocale: "ru",
        isShopPhoneShown: false,
      },
    } as const;

    expect(isLocaleRefused(read, "ro")).toBe(true);
    expect(isLocaleRefused(read, "ru")).toBe(false);
    expect(isLocaleRefused({ ...read, areSettingsRead: false }, "ro")).toBe(
      false,
    );
  });
});

describe("presentationOfRequest: the request's own organization", () => {
  it("reads Lemnaria's row with no host source: both languages and the phone, exactly as the pages show today", async () => {
    const { presentationOfRequest } = await freshModule();

    const reading = await presentationOfRequest();

    expect(reading.presentation).toEqual({
      offeredLocales: ["ro", "ru"],
      defaultLocale: "ro",
      isShopPhoneShown: true,
    });
  });

  it("reads the organization the host names, not the fallback's", async () => {
    seedSettings(ACME.id, settingsOf({ locales: ["ru"], defaultLocale: "ru" }));
    serveRequestsFrom(ACME_HOST);
    const { presentationOfRequest } = await freshModule();

    const reading = await presentationOfRequest();

    expect(reading.presentation.offeredLocales).toEqual(["ru"]);
  });

  it.each([
    ["unavailable", true],
    ["misconfigured", true],
    ["unexpected-answer", false],
  ] as const)(
    "reads a directory failure of kind %s as %s: an outage leaves the page its files, a row it cannot read ends the request",
    async (failure, isOutage) => {
      const { presentationOfRequest } = await freshModule();
      // The class of the module copy under test: `instanceof` does not cross a module reset.
      const { OrganizationDirectoryError } = await import(
        "@lemnaria/persistence"
      );
      useOrganizationDirectory({
        resolveHost: () =>
          Promise.reject(new OrganizationDirectoryError(failure)),
        listOrganizations: () => Promise.resolve([]),
      });

      const outcome = presentationOfRequest();

      if (isOutage) {
        await expect(outcome).resolves.toEqual({
          areSettingsRead: false,
          presentation: UNREADABLE_PRESENTATION,
        });
      } else {
        await expect(outcome).rejects.toBeInstanceOf(
          OrganizationDirectoryError,
        );
      }
    },
  );

  it("rethrows a suspended organization, and the not-found of an unmapped host", async () => {
    serveRequestsFrom(SUSPENDED_HOST);
    const { presentationOfRequest } = await freshModule();
    await expect(presentationOfRequest()).rejects.toMatchObject({
      name: "OrganizationSuspendedError",
    });

    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("unmapped.example");
    await expect(presentationOfRequest()).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });

  it("asks the settings of the organization the directory named, and no other", async () => {
    useOrganizationDirectory(directoryWithFallback());
    const aStore = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf({})),
    );
    const lemnariaStore = probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
      Promise.resolve(settingsOf({})),
    );
    serveRequestsFrom(ACME_HOST);
    const { presentationOfRequest } = await freshModule();

    await presentationOfRequest();

    expect([aStore.reads(), lemnariaStore.reads()]).toEqual([1, 0]);
  });
});

describe("organization-presentation-of-request.ts and the client context", () => {
  const server = readSource(
    "lib/server/organization/organization-presentation-of-request.ts",
  );
  const client = readSource("organization/organization-presentation.tsx");

  it("reads source: names the three fields one by one and never spreads the settings row", () => {
    expect(server).not.toMatch(/\.\.\.\s*settings\b/);
    expect(server).toContain(
      "isShopPhoneShown: settings.usesDeploymentShopPhone",
    );
  });

  it("reads source: the client context is a client module that reaches no server code and no persistence value", () => {
    expect(client.startsWith('"use client";\n')).toBe(true);
    const code = client.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(code).not.toMatch(/server-only|@lemnaria\/persistence/);
    expect(code).not.toMatch(/notification|displayName|display_name/i);
  });
});
