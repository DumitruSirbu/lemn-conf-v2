import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fc } from "@fast-check/vitest";
import { OrganizationDirectoryError } from "@lemnaria/persistence";
import type {
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";
import { createTranslator, hasLocale, NextIntlClientProvider } from "next-intl";
import { NextRequest } from "next/server";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import LocaleLayout, { generateMetadata } from "../../src/app/[locale]/layout";
import { routing } from "../../src/i18n/routing";
import { presentationOfOrganization } from "../../src/lib/server/organization/organization-presentation-of-request";
import { OrganizationPresentationProvider } from "../../src/organization/organization-presentation";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
  SUSPENDED,
  SUSPENDED_HOST,
} from "../lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  SETTINGS_SLOT,
} from "../support/organization-settings-world";
import { LEMNARIA_ORGANIZATION_ID } from "../support/lemnaria-organization";
import {
  ENFORCEABLE_OFFERS,
  offerName,
  theOf,
} from "../support/qa-m23-w2-s3-proxy-support";
import type { Offer } from "../support/qa-m23-w2-s3-proxy-support";
import {
  serveRequestsFrom,
  setRequestHeaders,
  useOrganizationDirectory,
} from "../support/request-world";

/**
 * M23 W2 S4, adversarial QA (part A): the locale layout and the handlers beside it. What reaches the browser, what a
 * refused locale meets at each entry, every settings and directory failure, the order against the suspended and the
 * misconfigured host, the backstop against a proxy that holds another reading, and what one render costs. Fakes only.
 */

const getTranslations = vi.hoisted(() => vi.fn());
vi.mock("next-intl/server", () => ({ getTranslations }));

const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
const RUSSIAN_ONLY = { locales: ["ru"], defaultLocale: "ru" } as const;
const ROMANIAN_ONLY = { locales: ["ro"], defaultLocale: "ro" } as const;
const SOURCE_ROOT = join(import.meta.dirname, "../../src");

const SECRET_NAME = "SECRET-NAME-5521";
const SECRET_ADDRESS = "secret-5521@secret.example";
const SECRET_EXTRA = "SECRET-EXTRA-5521";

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

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function layoutFor(locale: string): Promise<ReactNode> {
  return LocaleLayout({
    children: "child",
    params: Promise.resolve({ locale }),
  });
}

function rowOf(
  offer: Offer,
  overrides: Partial<OrganizationSettings> = {},
): OrganizationSettings {
  return { ...LEMNARIA_SETTINGS, ...offer, ...overrides };
}

function offering(
  organization: OrganizationId,
  offer: Offer,
  overrides: Partial<OrganizationSettings> = {},
) {
  return probeSettingsStore(organization, () =>
    Promise.resolve(rowOf(offer, overrides)),
  );
}

interface Element {
  readonly type: unknown;
  readonly props: { readonly children?: unknown };
}

function isElement(node: unknown): node is Element {
  return typeof node === "object" && node !== null && "props" in node;
}

/** Everything a client component would be handed by the tree: each element's props, its children apart, depth first. */
function propsOfTree(tree: unknown): unknown[] {
  if (Array.isArray(tree)) return tree.flatMap(propsOfTree);
  if (!isElement(tree)) return typeof tree === "string" ? [tree] : [];
  const { children, ...own } = tree.props;
  return [own, ...propsOfTree(children)];
}

function providedPresentation(tree: unknown): unknown {
  if (Array.isArray(tree)) {
    return tree.map(providedPresentation).find((found) => found !== undefined);
  }
  if (!isElement(tree)) return undefined;
  if (tree.type === OrganizationPresentationProvider) {
    return (tree.props as { value?: unknown }).value;
  }
  return providedPresentation(tree.props.children);
}

describe("what the layout hands the browser", () => {
  it("hands the client three fields and no member of the settings row, whatever the row and the row's extra members hold", async () => {
    serveRequestsFrom(ACME_HOST);
    probeSettingsStore(ACME.id, () =>
      Promise.resolve({
        ...rowOf({ locales: ["ro", "ru"], defaultLocale: "ru" }),
        displayName: SECRET_NAME,
        notificationAddress: SECRET_ADDRESS,
        usesDeploymentShopPhone: true,
        internalNote: SECRET_EXTRA,
      } as OrganizationSettings),
    );

    const tree = await layoutFor("ru");

    const handed = JSON.stringify(propsOfTree(tree));
    expect(handed).not.toContain(SECRET_NAME);
    expect(handed).not.toContain(SECRET_ADDRESS);
    expect(handed).not.toContain(SECRET_EXTRA);
    expect(handed).not.toMatch(
      /displayName|notificationAddress|usesDeployment|internalNote/,
    );
    const presentation = providedPresentation(tree) as Record<string, unknown>;
    expect(Object.keys(presentation).sort()).toEqual([
      "defaultLocale",
      "isShopPhoneShown",
      "offeredLocales",
    ]);
    expect(Object.keys(tree as object).sort()).toEqual(
      Object.keys((await layoutFor("ru")) as object).sort(),
    );
  });

  it.each([
    [
      "a store error with the driver's text",
      new Error(`${SECRET_EXTRA} postgres://u:pw@${SECRET_NAME}`),
    ],
    ["a string", `${SECRET_EXTRA} ${SECRET_NAME}` as unknown as Error],
    ["a directory outage", new OrganizationDirectoryError("database")],
  ])(
    "puts no text of %s in what it hands the browser",
    async (_name, failure) => {
      serveRequestsFrom(ACME_HOST);
      probeSettingsStore(ACME.id, () => Promise.reject(failure));

      const tree = await layoutFor("ro");

      expect(JSON.stringify(propsOfTree(tree))).not.toMatch(/SECRET|postgres/);
      expect(providedPresentation(tree)).toEqual({
        offeredLocales: ["ro", "ru"],
        defaultLocale: "ro",
        isShopPhoneShown: false,
      });
    },
  );

  it("hands every client the same three fields whichever of the four offers the row makes, and the phone only when the flag says so", async () => {
    serveRequestsFrom(ACME_HOST);

    for (const offer of ENFORCEABLE_OFFERS) {
      for (const flag of [true, false]) {
        Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
        offering(ACME.id, offer, { usesDeploymentShopPhone: flag });
        const current = theOf(offer.locales[0]);

        const presentation = providedPresentation(await layoutFor(current));

        expect(presentation, offerName(offer)).toEqual({
          offeredLocales: routing.locales.filter((locale) =>
            offer.locales.includes(locale),
          ),
          defaultLocale: offer.defaultLocale,
          isShopPhoneShown: flag,
        });
      }
    }
  });
});

describe("a locale the organization does not offer, at every entry the layout covers", () => {
  it.each(
    ENFORCEABLE_OFFERS.flatMap((offer) =>
      routing.locales
        .filter((locale) => !offer.locales.includes(locale))
        .map((locale) => [offerName(offer), offer, locale] as const),
    ),
  )(
    "answers the layout's 404 under %s for %s, never a redirect and never a page",
    async (_name, offer, locale) => {
      serveRequestsFrom(ACME_HOST);
      offering(ACME.id, offer);

      await expect(layoutFor(locale)).rejects.toMatchObject(NOT_FOUND);
    },
  );

  it("refuses the layout's metadata for a locale the organization does not offer, as the layout refuses the page: Next collects the layout's metadata for a not-found render", async () => {
    serveRequestsFrom(ACME_HOST);
    offering(ACME.id, RUSSIAN_ONLY);

    await expect(
      generateMetadata({ params: Promise.resolve({ locale: "ro" }) }),
    ).rejects.toMatchObject(NOT_FOUND);
  });

  it("serves the layout's metadata in an offered language, and in any language when the settings cannot be read", async () => {
    serveRequestsFrom(ACME_HOST);
    offering(ACME.id, RUSSIAN_ONLY);
    const offered = await generateMetadata({
      params: Promise.resolve({ locale: "ru" }),
    });
    probeSettingsStore(BETA.id, () => Promise.reject(new Error("down")));
    serveRequestsFrom(BETA_HOST);

    const unreadable = await generateMetadata({
      params: Promise.resolve({ locale: "ro" }),
    });

    expect(offered.title).toEqual(expect.any(String));
    expect(unreadable.title).toEqual(expect.any(String));
  });

  it("owns exactly two route handlers under [locale], both the resume route that carries the backstop", () => {
    const handlers = routeFilesUnder(join(SOURCE_ROOT, "app/[locale]"));

    expect(handlers.sort()).toEqual([
      "configurator/configure/route.ts",
      "route.ts",
    ]);
    for (const handler of handlers) {
      expect(
        readFileSync(join(SOURCE_ROOT, "app/[locale]", handler), "utf8"),
        handler,
      ).toMatch(/export \{ resumeVisitorRoute as GET \} from/);
    }
  });

  it("has no other layout under [locale] that could stand in for the one that holds the backstop", () => {
    const layouts = filesUnder(join(SOURCE_ROOT, "app/[locale]")).filter(
      (file) => /(^|\/)layout\.tsx$/.test(file),
    );

    expect(layouts).toEqual(["layout.tsx"]);
  });
});

function filesUnder(directory: string, prefix = ""): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? filesUnder(join(directory, entry.name), `${prefix}${entry.name}/`)
      : [`${prefix}${entry.name}`],
  );
}

function routeFilesUnder(directory: string): string[] {
  return filesUnder(directory).filter((file) => /(^|\/)route\.ts$/.test(file));
}

describe("every settings and directory failure leaves a page, never a 404 or a redirect", () => {
  const SETTINGS_FAILURES: readonly (readonly [
    string,
    () => Promise<OrganizationSettings>,
  ])[] = [
    ["a store that fails", () => Promise.reject(new Error("down"))],
    [
      "a store that fails with a value that is no error",
      () => Promise.reject("down" as unknown as Error),
    ],
    [
      "no row",
      () => Promise.resolve(undefined as unknown as OrganizationSettings),
    ],
    [
      "a row of null",
      () => Promise.resolve(null as unknown as OrganizationSettings),
    ],
    [
      "no language the platform serves",
      () => Promise.resolve(rowOf({ locales: ["en"], defaultLocale: "en" })),
    ],
    [
      "a default the row does not offer",
      () => Promise.resolve(rowOf({ locales: ["ru"], defaultLocale: "ro" })),
    ],
    [
      "an empty list",
      () => Promise.resolve(rowOf({ locales: [], defaultLocale: "ro" })),
    ],
    [
      "a row that throws when read",
      () =>
        Promise.resolve(
          new Proxy({} as OrganizationSettings, {
            get() {
              throw new Error("boom");
            },
          }),
        ),
    ],
  ];

  it.each(SETTINGS_FAILURES)(
    "renders /ro and /ru as pages with every platform language and no phone for %s",
    async (_name, answer) => {
      serveRequestsFrom(ACME_HOST);
      probeSettingsStore(ACME.id, answer);

      for (const locale of routing.locales) {
        const tree = await layoutFor(locale);

        expect(providedPresentation(tree), locale).toEqual({
          offeredLocales: ["ro", "ru"],
          defaultLocale: "ro",
          isShopPhoneShown: false,
        });
      }
    },
  );

  it("renders the page when a store throws before it returns a promise", async () => {
    serveRequestsFrom(ACME_HOST);
    probeSettingsStore(ACME.id, () => {
      throw new Error("down at once");
    });

    const tree = await layoutFor("ro");

    expect(providedPresentation(tree)).toMatchObject({
      isShopPhoneShown: false,
    });
  });

  it("renders the page when a slot holds an entry whose fields throw when read", async () => {
    serveRequestsFrom(ACME_HOST);
    (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = {
      [String(ACME.id)]: {
        askedAtMs: Date.now(),
        get settings() {
          throw new Error("boom");
        },
      },
    };

    const tree = await layoutFor("ro");

    expect(providedPresentation(tree)).toMatchObject({
      isShopPhoneShown: false,
    });
  });

  it.each(["unavailable", "database", "misconfigured"] as const)(
    "renders both languages as pages when the directory fails with %s, and refuses neither",
    async (failure) => {
      useOrganizationDirectory({
        resolveHost: () =>
          Promise.reject(new OrganizationDirectoryError(failure)),
        listOrganizations: () => Promise.resolve([]),
      });
      serveRequestsFrom(ACME_HOST);

      for (const locale of routing.locales) {
        expect(
          providedPresentation(await layoutFor(locale)),
          locale,
        ).toMatchObject({
          offeredLocales: ["ro", "ru"],
          isShopPhoneShown: false,
        });
      }
    },
  );

  it("does not turn a directory that answered wrongly, or a plain error, into a 404 or a redirect: it ends the request as it did", async () => {
    serveRequestsFrom(ACME_HOST);
    for (const failure of [
      new OrganizationDirectoryError("unexpected-answer"),
      new TypeError("the directory could not be made"),
    ]) {
      useOrganizationDirectory({
        resolveHost: () => Promise.reject(failure),
        listOrganizations: () => Promise.resolve([]),
      });

      const outcome = await layoutFor("ro").then(
        () => "page",
        (error: unknown) => error,
      );

      expect(outcome).toBe(failure);
    }
  });

  it("waits for a settings store that never answers exactly the reader's 1,000 ms, then renders the page with nothing enforced", async () => {
    serveRequestsFrom(ACME_HOST);
    probeSettingsStore(ACME.id, () => new Promise(() => undefined));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let rendered: ReactNode | undefined;
    void layoutFor("ro").then((tree) => {
      rendered = tree;
    });

    await vi.advanceTimersByTimeAsync(999);
    expect(rendered).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(providedPresentation(rendered)).toMatchObject({
      offeredLocales: ["ro", "ru"],
      isShopPhoneShown: false,
    });
  });
});

describe("the suspended organization and the misconfigured host end the request as they did", () => {
  it.each(["ro", "ru"])(
    "throws the suspension for /%s, before any 404 of a language the row does not offer",
    async (locale) => {
      const store = probeSettingsStore(SUSPENDED.id, () =>
        Promise.resolve(rowOf(RUSSIAN_ONLY)),
      );
      serveRequestsFrom(SUSPENDED_HOST);

      await expect(layoutFor(locale)).rejects.toMatchObject({
        name: "OrganizationSuspendedError",
      });
      expect(store.reads()).toBe(0);
    },
  );

  it.each(["ro", "ru"])(
    "throws the misconfiguration for /%s whatever the settings say, and reads none",
    async (locale) => {
      const store = offering(ACME.id, RUSSIAN_ONLY);
      setRequestHeaders({ host: ACME_HOST });
      vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-source");

      await expect(layoutFor(locale)).rejects.toMatchObject({
        name: "HostSourceMisconfiguredError",
      });
      expect(store.reads()).toBe(0);
    },
  );

  it("answers 404 for an unmapped host with no fallback, in either language, and reads no settings", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    const store = offering(ACME.id, RUSSIAN_ONLY);
    serveRequestsFrom("unmapped.example");

    for (const locale of routing.locales) {
      await expect(layoutFor(locale)).rejects.toMatchObject(NOT_FOUND);
    }
    expect(store.reads()).toBe(0);
  });
});

describe("what one render costs", () => {
  it("asks the directory once and the store once for a cold render, and the store not at all for the next one", async () => {
    const directory = countingDirectory(directoryWithFallback());
    useOrganizationDirectory(directory);
    const store = offering(ACME.id, ROMANIAN_ONLY);
    serveRequestsFrom(ACME_HOST);

    await layoutFor("ro");
    expect([directory.askedHosts.length, store.reads()]).toEqual([1, 1]);
    await layoutFor("ro");

    expect([directory.askedHosts.length, store.reads()]).toEqual([2, 1]);
  });

  it("asks nothing of the settings for the layout's metadata, so a render and its metadata read the store once together", async () => {
    const store = offering(ACME.id, ROMANIAN_ONLY);
    serveRequestsFrom(ACME_HOST);

    await Promise.all([
      layoutFor("ro"),
      generateMetadata({ params: Promise.resolve({ locale: "ro" }) }),
    ]);

    expect(store.reads()).toBe(1);
  });

  it("waits on no timer for a warm render", async () => {
    offering(ACME.id, ROMANIAN_ONLY);
    serveRequestsFrom(ACME_HOST);
    await layoutFor("ro");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    await layoutFor("ro");

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("the layout with no host source is what it was, and the provider is all it adds", () => {
  it("is html with the language, then body, then the intl provider, then the presentation provider, then the children", async () => {
    const tree = (await layoutFor("ru")) as Element;

    expect(tree.type).toBe("html");
    expect(tree.props).toMatchObject({ lang: "ru" });
    const body = tree.props.children as Element;
    expect(body.type).toBe("body");
    const intl = body.props.children as Element;
    expect(intl.type).toBe(NextIntlClientProvider);
    const provider = intl.props.children as Element;
    expect(provider.type).toBe(OrganizationPresentationProvider);
    expect(provider.props.children).toBe("child");
    expect(Object.keys(tree.props).sort()).toEqual(["children", "lang"]);
    expect(Object.keys(intl.props)).toEqual(["children"]);
  });

  it("gives Lemnaria's own row both languages, Romanian first, and the phone", async () => {
    expect(providedPresentation(await layoutFor("ro"))).toEqual({
      offeredLocales: ["ro", "ru"],
      defaultLocale: "ro",
      isShopPhoneShown: true,
    });
  });

  it("gives Lemnaria both languages and no phone while its settings cannot be read", async () => {
    probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
      Promise.reject(new Error("the settings are down")),
    );

    expect(providedPresentation(await layoutFor("ro"))).toEqual({
      offeredLocales: ["ro", "ru"],
      defaultLocale: "ro",
      isShopPhoneShown: false,
    });
  });
});

describe("two organizations rendered in turn and at once", () => {
  const MODEL = {
    [ACME_HOST]: RUSSIAN_ONLY,
    [BETA_HOST]: ROMANIAN_ONLY,
    "unmapped.example": { locales: ["ro", "ru"], defaultLocale: "ro" },
  } as const;

  it("answers every render by the languages of its own host, over random orders of three hosts and both languages", async () => {
    offering(ACME.id, RUSSIAN_ONLY);
    offering(BETA.id, ROMANIAN_ONLY);

    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.tuple(
            fc.constantFrom(...Object.keys(MODEL)),
            fc.constantFrom(...routing.locales),
          ),
          { minLength: 1, maxLength: 20 },
        ),
        async (steps) => {
          for (const [host, locale] of steps) {
            serveRequestsFrom(host);
            const { locales } = MODEL[host as keyof typeof MODEL];

            const outcome = await layoutFor(locale).then(
              (tree) =>
                providedPresentation(tree) as { offeredLocales: string[] },
              (error: unknown) => error,
            );

            if (locales.some((offered) => offered === locale)) {
              expect(outcome, `${host} ${locale}`).toMatchObject({
                offeredLocales: [...locales],
              });
            } else {
              expect(outcome, `${host} ${locale}`).toMatchObject(NOT_FOUND);
            }
          }
        },
      ),
      { numRuns: 60 },
    );
  });

  it("keeps A's presentation from B while both are under way and B's store answers first", async () => {
    let answerA: (row: OrganizationSettings) => void = () => undefined;
    let answerB: (row: OrganizationSettings) => void = () => undefined;
    const storeA = probeSettingsStore(
      ACME.id,
      () =>
        new Promise((resolve) => {
          answerA = resolve;
        }),
    );
    const storeB = probeSettingsStore(
      BETA.id,
      () =>
        new Promise((resolve) => {
          answerB = resolve;
        }),
    );

    const asking = Promise.all([
      presentationOfOrganization(ACME.id),
      presentationOfOrganization(BETA.id),
      presentationOfOrganization(ACME.id),
    ]);
    for (
      let turn = 0;
      turn < 20 && (storeA.reads() < 1 || storeB.reads() < 1);
      turn += 1
    ) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    answerB(rowOf(ROMANIAN_ONLY));
    answerA(rowOf(RUSSIAN_ONLY));
    const [first, second, third] = await asking;

    expect(first.presentation.offeredLocales).toEqual(["ru"]);
    expect(second.presentation.offeredLocales).toEqual(["ro"]);
    expect(third).toEqual(first);
    expect([storeA.reads(), storeB.reads()]).toEqual([1, 1]);
  });
});

describe("the backstop against a proxy that holds another reading", () => {
  const READINGS: readonly (Offer | undefined)[] = [
    ...ENFORCEABLE_OFFERS,
    undefined,
  ];

  function slotHolding(offer: Offer | undefined): unknown {
    return offer === undefined
      ? {}
      : {
          [String(ACME.id)]: {
            settings: rowOf(offer),
            askedAtMs: Date.now(),
          },
        };
  }

  function nameOf(offer: Offer | undefined): string {
    return offer === undefined ? "unreadable" : offerName(offer);
  }

  it("never loops, and never redirects from the layout, for any two readings, either language and either path", async () => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
    serveRequestsFrom(ACME_HOST);
    vi.resetModules();
    const { proxy } = await import("../../src/proxy");
    const outcomes = new Set<string>();

    for (const proxyReading of READINGS) {
      for (const layoutReading of READINGS) {
        for (const start of ["/ro", "/ru", "/ro/plain", "/ru/plain"]) {
          let path = start;
          let redirects = 0;
          for (;;) {
            (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] =
              slotHolding(proxyReading);
            const answer = await proxy(
              new NextRequest(`https://lemnaria.test${path}`, {
                headers: { host: ACME_HOST },
              }),
            );
            const next = answer.headers.get("location");
            if (answer.status !== 307 || next === null) break;
            redirects += 1;
            path = new URL(next).pathname;
            expect(
              redirects,
              `${nameOf(proxyReading)} ${start}`,
            ).toBeLessThanOrEqual(1);
          }
          const [first] = path.split("/").filter(Boolean);
          expect(hasLocale(routing.locales, first)).toBe(true);
          (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] =
            slotHolding(layoutReading);

          const outcome = await layoutFor(first ?? "").then(
            () => "served",
            (error: unknown) =>
              (error as { digest?: string }).digest === NOT_FOUND.digest
                ? "not found"
                : "other",
          );

          expect(
            outcome,
            `${nameOf(proxyReading)} / ${nameOf(layoutReading)} ${start}`,
          ).not.toBe("other");
          outcomes.add(outcome);
        }
      }
    }
    expect([...outcomes].sort()).toEqual(["not found", "served"]);
  });
});
