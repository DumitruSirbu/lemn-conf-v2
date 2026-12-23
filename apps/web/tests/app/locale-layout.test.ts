import { existsSync } from "node:fs";

import { OrganizationDirectoryError } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import LocaleLayout, {
  generateMetadata,
  generateStaticParams,
} from "../../src/app/[locale]/layout";
import { OrganizationPresentationProvider } from "../../src/organization/organization-presentation";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import {
  ACME,
  ACME_HOST,
  directoryWithoutFallback,
  SUSPENDED_HOST,
} from "../lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
} from "../support/organization-settings-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";

const getTranslations = vi.hoisted(() => vi.fn());

vi.mock("next-intl/server", () => ({ getTranslations }));

const appDirectory = new URL("../../src/app/", import.meta.url);

describe("localized route tree", () => {
  it("owns only the five customer entrypoints beneath [locale]", () => {
    // The first two are Route Handlers, not pages, since M7 wave 7E3a S3 (D5): resume needs to set
    // and clear a cookie, which a Server Component cannot do (G6). Still exactly five entrypoints,
    // still one per customer route.
    const localizedEntrypoints = [
      "[locale]/route.ts",
      "[locale]/configurator/configure/route.ts",
      "[locale]/configurator/contact/page.tsx",
      "[locale]/configurator/room/page.tsx",
      "[locale]/d/[id]/page.tsx",
    ];
    const legacyEntrypoints = [
      "page.tsx",
      "configurator/configure/page.tsx",
      "configurator/contact/page.tsx",
      "configurator/room/page.tsx",
      "d/[id]/page.tsx",
    ];

    expect(
      localizedEntrypoints.every((path) =>
        existsSync(new URL(path, appDirectory)),
      ),
    ).toBe(true);
    expect(
      legacyEntrypoints.every(
        (path) => !existsSync(new URL(path, appDirectory)),
      ),
    ).toBe(true);
    expect(existsSync(new URL("api/designs/route.ts", appDirectory))).toBe(
      true,
    );
    expect(
      existsSync(new URL("internal/scene-shot/page.tsx", appDirectory)),
    ).toBe(true);
  });
});

describe("localized root layout", () => {
  beforeEach(() => {
    getTranslations.mockImplementation(({ locale }: { locale: "ro" | "ru" }) =>
      Promise.resolve(
        createTranslator({
          locale,
          messages:
            locale === "ro" ? roMessages : (ruMessages as typeof roMessages),
        }),
      ),
    );
  });

  it("prerenders exactly the supported locale roots", () => {
    expect(generateStaticParams()).toEqual([
      { locale: "ro" },
      { locale: "ru" },
    ]);
  });

  it.each(["ro", "ru"] as const)(
    "renders the validated %s locale as the document language",
    async (locale) => {
      const layout = await LocaleLayout({
        children: "child",
        params: Promise.resolve({ locale }),
      });

      expect(layout).toMatchObject({ type: "html", props: { lang: locale } });
    },
  );

  it("refuses an unsupported locale at the layout boundary", async () => {
    await expect(
      LocaleLayout({
        children: "child",
        params: Promise.resolve({ locale: "en" }),
      }),
    ).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  });

  it.each([
    ["ro", roMessages],
    ["ru", ruMessages],
  ] as const)(
    "generates localized %s metadata from message keys",
    async (locale, messages) => {
      const translate = createTranslator({
        locale,
        messages: messages as typeof roMessages,
      });
      const brand = translate("brand");

      await expect(
        generateMetadata({ params: Promise.resolve({ locale }) }),
      ).resolves.toEqual({
        title: translate("meta.title", { brand }),
        description: translate("meta.description"),
      });
    },
  );

  it("refuses unsupported metadata instead of falling back", async () => {
    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "en" }) }),
    ).rejects.toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
  });
});

interface Element {
  readonly type: unknown;
  readonly props: { readonly children?: unknown; readonly value?: unknown };
}

function isElement(node: unknown): node is Element {
  return typeof node === "object" && node !== null && "props" in node;
}

/** The value the layout hands the presentation provider: the one thing it hands a client component from the settings. */
function providedPresentation(tree: unknown): unknown {
  if (Array.isArray(tree)) {
    return tree.map(providedPresentation).find((found) => found !== undefined);
  }
  if (!isElement(tree)) return undefined;
  if (tree.type === OrganizationPresentationProvider) return tree.props.value;
  return providedPresentation(tree.props.children);
}

function layoutFor(locale: string): Promise<ReactNode> {
  return LocaleLayout({
    children: "child",
    params: Promise.resolve({ locale }),
  });
}

const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

describe("localized root layout: the organization's languages (M23 W2 S4, D4, D6, D7)", () => {
  beforeEach(() => {
    getTranslations.mockImplementation(({ locale }: { locale: "ro" | "ru" }) =>
      Promise.resolve(
        createTranslator({
          locale,
          messages:
            locale === "ro" ? roMessages : (ruMessages as typeof roMessages),
        }),
      ),
    );
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("provides what Lemnaria's row says with no host source: both languages, Romanian first, and the phone", async () => {
    const tree = await layoutFor("ro");

    expect(providedPresentation(tree)).toEqual({
      offeredLocales: ["ro", "ru"],
      defaultLocale: "ro",
      isShopPhoneShown: true,
    });
  });

  it("answers the framework's 404 for a locale the organization does not offer, when its settings were read, and never a redirect", async () => {
    seedSettings(ACME.id, {
      ...LEMNARIA_SETTINGS,
      locales: ["ru"],
      defaultLocale: "ru",
    });
    serveRequestsFrom(ACME_HOST);

    // A redirect's digest begins with NEXT_REDIRECT; this one is the 404's.
    await expect(layoutFor("ro")).rejects.toMatchObject(NOT_FOUND);
    expect(providedPresentation(await layoutFor("ru"))).toMatchObject({
      offeredLocales: ["ru"],
      defaultLocale: "ru",
    });
  });

  it("serves both locales of an organization that offers both", async () => {
    seedSettings(ACME.id, {
      ...LEMNARIA_SETTINGS,
      usesDeploymentShopPhone: false,
    });
    serveRequestsFrom(ACME_HOST);

    for (const locale of ["ro", "ru"]) {
      expect(providedPresentation(await layoutFor(locale))).toEqual({
        offeredLocales: ["ro", "ru"],
        defaultLocale: "ro",
        isShopPhoneShown: false,
      });
    }
  });

  it.each([
    ["no row", () => undefined],
    [
      "a row naming no language the platform serves",
      () => {
        seedSettings(ACME.id, {
          ...LEMNARIA_SETTINGS,
          locales: ["en"],
          defaultLocale: "en",
        });
      },
    ],
    [
      "a store that fails",
      () =>
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new Error("the database is down")),
        ),
    ],
  ])(
    "serves both locales, with every platform language offered and no phone, when settings cannot be read: %s",
    async (_name, arrange) => {
      arrange();
      serveRequestsFrom(ACME_HOST);

      for (const locale of ["ro", "ru"]) {
        expect(providedPresentation(await layoutFor(locale))).toEqual({
          offeredLocales: ["ro", "ru"],
          defaultLocale: "ro",
          isShopPhoneShown: false,
        });
      }
    },
  );

  it("still renders when the directory cannot answer: the page keeps its files' words and enforces nothing", async () => {
    useOrganizationDirectory({
      resolveHost: () =>
        Promise.reject(new OrganizationDirectoryError("unavailable")),
      listOrganizations: () => Promise.resolve([]),
    });

    for (const locale of ["ro", "ru"]) {
      expect(providedPresentation(await layoutFor(locale))).toEqual({
        offeredLocales: ["ro", "ru"],
        defaultLocale: "ro",
        isShopPhoneShown: false,
      });
    }
  });

  it("still renders when the reader throws before it returns a promise", async () => {
    (globalThis as Record<symbol, unknown>)[
      Symbol.for("lemnaria.organizationSettingsSnapshot")
    ] = new Proxy(
      {},
      {
        getOwnPropertyDescriptor: () => {
          throw new Error("a slot that is not plain data");
        },
      },
    );

    expect(providedPresentation(await layoutFor("ru"))).toMatchObject({
      isShopPhoneShown: false,
    });
  });

  it("ends the request, as it did, for a suspended organization, an unmapped host and a row the directory cannot read", async () => {
    serveRequestsFrom(SUSPENDED_HOST);
    await expect(layoutFor("ro")).rejects.toMatchObject({
      name: "OrganizationSuspendedError",
    });

    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("unmapped.example");
    await expect(layoutFor("ro")).rejects.toMatchObject(NOT_FOUND);

    useOrganizationDirectory({
      resolveHost: () =>
        Promise.reject(new OrganizationDirectoryError("unexpected-answer")),
      listOrganizations: () => Promise.resolve([]),
    });
    await expect(layoutFor("ro")).rejects.toMatchObject({
      failure: "unexpected-answer",
    });
  });

  it("hands a client component exactly three fields, and no notification address, name or row, in anything the layout returns", async () => {
    seedSettings(ACME.id, {
      ...LEMNARIA_SETTINGS,
      displayName: "SECRET-NAME-8812",
      notificationAddress: "owner-8812@secret.example",
    });
    serveRequestsFrom(ACME_HOST);

    const tree = await layoutFor("ro");

    const value = providedPresentation(tree) as Record<string, unknown>;
    expect(Object.keys(value).sort()).toEqual([
      "defaultLocale",
      "isShopPhoneShown",
      "offeredLocales",
    ]);
    expect(JSON.stringify(tree)).not.toMatch(
      /SECRET-NAME|secret\.example|notificationAddress|displayName|usesDeployment/,
    );
  });
});
