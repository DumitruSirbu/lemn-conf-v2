import { fc } from "@fast-check/vitest";
import createMiddleware from "next-intl/middleware";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { routing } from "../src/i18n/routing";
import { TRUSTED_HOST_SOURCE_VARIABLE } from "../src/lib/server/organization/host-source";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  countingDirectory,
  directoryWithFallback,
} from "./lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
} from "./support/organization-settings-world";
import {
  comparableHeadersOf,
  ENFORCEABLE_OFFERS,
  followRedirects,
  locationOf,
  offerName,
  offering,
  requestOn,
  theOf,
  untilIdle,
  untilTrue,
} from "./support/qa-m23-w2-s3-proxy-support";

/**
 * M23 W2 S3, adversarial QA (part C): what next-intl does once it is narrowed to an organization's languages; that
 * Lemnaria, with no host source or with its own row, is answered exactly as the platform's own locale middleware
 * answers; the middleware kept for each distinct list; one organization's languages never reaching another's; and two
 * processes that hold different readings. Fakes only.
 */

const world = vi.hoisted(() => ({ directory: undefined as unknown }));
const middlewareMade = vi.hoisted(() => ({
  configs: [] as { locales: readonly string[]; defaultLocale: string }[],
}));

vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => world.directory,
}));
vi.mock("@/lib/server/rate-limit/page-limit-response", () => ({
  refusalOfPageRead: () => Promise.resolve(undefined),
}));
vi.mock("next-intl/middleware", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next-intl/middleware")>();
  return {
    default: (config: {
      locales: readonly string[];
      defaultLocale: string;
    }) => {
      middlewareMade.configs.push({
        locales: config.locales,
        defaultLocale: config.defaultLocale,
      });
      return actual.default(config as never);
    },
  };
});

const SLOT = Symbol.for("lemnaria.organizationSettingsSnapshot");
const RUSSIAN_ONLY = { locales: ["ru"], defaultLocale: "ru" } as const;
const ROMANIAN_ONLY = { locales: ["ro"], defaultLocale: "ro" } as const;

async function freshProxy() {
  middlewareMade.configs.length = 0;
  vi.resetModules();
  return (await import("../src/proxy")).proxy;
}

beforeEach(() => {
  vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  world.directory = countingDirectory(directoryWithFallback());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Lemnaria is answered as the platform's own locale middleware answers", () => {
  const PATHS = [
    "/",
    "/ro",
    "/ru",
    "/ro/",
    "/ro/configurator/room",
    "/ru/configurator/configure",
    "/ro/configurator/nope",
    "/ro/d/V1StGXR8Z5jdHi6BmyT_a",
    "/ru/d/V1StGXR8Z5jdHi6BmyT_a/review",
    "/d/V1StGXR8Z5jdHi6BmyT_a",
    "/s/abcdefghijkl",
    "/ro/s/abcdefghijkl",
    "/configurator/room",
    "/ro/account/login",
    "/ru/staff/kitchens",
    "/ro/privacy-notice",
    "/api/presets",
    "/RO",
    "/ro/plain",
    "/xx",
  ];
  const COOKIES = [
    undefined,
    "NEXT_LOCALE=ro",
    "NEXT_LOCALE=ru",
    "NEXT_LOCALE=xx",
  ];
  const ACCEPT_LANGUAGES = [
    undefined,
    "ro",
    "ru",
    "en-US,en;q=0.9",
    "ru;q=0.9,ro;q=0.8",
  ];

  const ROWS_THAT_ARE_THE_PLATFORM = [
    { locales: ["ro", "ru"], defaultLocale: "ro" },
    { locales: ["ru", "ro"], defaultLocale: "ro" },
    { locales: ["ro", "ru", "xx"], defaultLocale: "ro" },
    { locales: ["xx", "ru", "ro", "en"], defaultLocale: "ro" },
    { locales: ["ro", "ru", "ro"], defaultLocale: "ro" },
  ];

  function headersOf(
    cookie: string | undefined,
    acceptLanguage: string | undefined,
  ): Record<string, string> {
    return {
      host: "unmapped.example",
      ...(cookie === undefined ? {} : { cookie }),
      ...(acceptLanguage === undefined
        ? {}
        : { "accept-language": acceptLanguage }),
    };
  }

  it("gives the same answer, header for header, with no host source and with Lemnaria's row, over a sweep of paths, cookies and languages", async () => {
    const proxy = await freshProxy();
    const answersWithoutSource: Response[] = [];
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, undefined);
    for (const path of PATHS) {
      for (const cookie of COOKIES) {
        for (const acceptLanguage of ACCEPT_LANGUAGES) {
          answersWithoutSource.push(
            await proxy(requestOn(path, headersOf(cookie, acceptLanguage))),
          );
        }
      }
    }
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
    let index = 0;

    for (const path of PATHS) {
      for (const cookie of COOKIES) {
        for (const acceptLanguage of ACCEPT_LANGUAGES) {
          const withRow = await proxy(
            requestOn(path, headersOf(cookie, acceptLanguage)),
          );
          const without = theOf(answersWithoutSource[index]);
          index += 1;

          const context = `${path} cookie=${String(cookie)} accept-language=${String(acceptLanguage)}`;
          expect(withRow.status, context).toBe(without.status);
          expect(comparableHeadersOf(withRow), context).toEqual(
            comparableHeadersOf(without),
          );
        }
      }
    }
  });

  const CUSTOMER_PATHS = [
    "/",
    "/ro",
    "/ru",
    "/ro/",
    "/ro/configurator/room",
    "/ru/configurator/configure",
    "/ro/d/V1StGXR8Z5jdHi6BmyT_a",
    "/ru/d/V1StGXR8Z5jdHi6BmyT_a/review",
    "/d/V1StGXR8Z5jdHi6BmyT_a",
    "/s/abcdefghijkl",
    "/ro/s/abcdefghijkl",
    "/configurator/room",
  ];

  it("answers a customer path as `createMiddleware(routing)` itself does: status, Location, cookie and Link alternates", async () => {
    const proxy = await freshProxy();
    const platform = createMiddleware(routing);

    for (const path of CUSTOMER_PATHS) {
      for (const cookie of COOKIES) {
        for (const acceptLanguage of ACCEPT_LANGUAGES) {
          const headers = headersOf(cookie, acceptLanguage);

          const ours = await proxy(requestOn(path, headers));
          const theirs = platform(requestOn(path, headers) as never);

          const context = `${path} cookie=${String(cookie)} accept-language=${String(acceptLanguage)}`;
          for (const name of ["location", "set-cookie", "link"]) {
            expect(ours.headers.get(name), `${context} ${name}`).toBe(
              theirs.headers.get(name),
            );
          }
          expect(ours.status, context).toBe(theirs.status);
        }
      }
    }
  });

  it.each(ROWS_THAT_ARE_THE_PLATFORM)(
    "answers a row that names the platform's languages (%j) as the platform's own, and keeps no middleware of its own for it",
    async (row) => {
      offering("acme", row);
      const proxy = await freshProxy();
      const platformOnly = middlewareMade.configs.length;

      const answers: [number, string | null][] = [];
      for (const path of [
        "/",
        "/ro",
        "/ru",
        "/ro/account/login",
        "/ru/d/abc",
      ]) {
        const answer = await proxy(requestOn(path, { host: ACME_HOST }));
        answers.push([answer.status, answer.headers.get("location")]);
      }

      expect(answers.map(([status]) => status)).toEqual([
        307, 200, 200, 200, 200,
      ]);
      expect(new URL(answers[0]?.[1] ?? "").pathname).toBe("/ro");
      expect(middlewareMade.configs).toHaveLength(platformOnly);
    },
  );
});

describe("next-intl narrowed to an organization's languages", () => {
  const NEGOTIATIONS = [
    ["{ru}, nothing said", RUSSIAN_ONLY, {}, "/ru"],
    [
      "{ru}, Romanian said by the browser",
      RUSSIAN_ONLY,
      { "accept-language": "ro" },
      "/ru",
    ],
    [
      "{ru}, Romanian said by the cookie",
      RUSSIAN_ONLY,
      { cookie: "NEXT_LOCALE=ro" },
      "/ru",
    ],
    [
      "{ru}, both Romanian",
      RUSSIAN_ONLY,
      { cookie: "NEXT_LOCALE=ro", "accept-language": "ro-RO,ro;q=0.9" },
      "/ru",
    ],
    [
      "{ro}, Russian said by the browser",
      ROMANIAN_ONLY,
      { "accept-language": "ru" },
      "/ro",
    ],
    [
      "{ro}, Russian said by the cookie",
      ROMANIAN_ONLY,
      { cookie: "NEXT_LOCALE=ru" },
      "/ro",
    ],
  ] as const;

  it.each(NEGOTIATIONS)(
    "sends / on one hop to the offered language: %s",
    async (_name, offer, said, expected) => {
      const { host } = offering("acme", offer);
      const proxy = await freshProxy();

      const chain = await followRedirects(proxy, "/", { host, ...said });

      expect(chain.locations.map((location) => location.pathname)).toEqual([
        expected,
      ]);
      expect(chain.final.status).toBe(200);
    },
  );

  it("honours a visitor's choice among the languages offered: {ro,ru} default ru, browser says Romanian, cookie says Russian", async () => {
    const { host } = offering("acme", {
      locales: ["ro", "ru"],
      defaultLocale: "ru",
    });
    const proxy = await freshProxy();

    const none = await followRedirects(proxy, "/", { host });
    const browser = await followRedirects(proxy, "/", {
      host,
      "accept-language": "ro",
    });
    const cookie = await followRedirects(proxy, "/", {
      host,
      "accept-language": "ro",
      cookie: "NEXT_LOCALE=ru",
    });

    expect(none.locations.map(({ pathname }) => pathname)).toEqual(["/ru"]);
    expect(browser.locations.map(({ pathname }) => pathname)).toEqual(["/ro"]);
    expect(cookie.locations.map(({ pathname }) => pathname)).toEqual(["/ru"]);
  });

  it("advertises, in its Link header and its cookie and the locale it tells the page, only languages the organization offers, whatever the request asks", async () => {
    const proxy = await freshProxy();
    const asked = [
      {},
      { "accept-language": "ro" },
      { "accept-language": "ru" },
      { cookie: "NEXT_LOCALE=ro" },
      { cookie: "NEXT_LOCALE=ru" },
      { "x-forwarded-host": "evil.example", "accept-language": "ro" },
    ];

    for (const offer of ENFORCEABLE_OFFERS) {
      offering("acme", offer);
      for (const path of [
        "/",
        "/ro",
        "/ru",
        "/ro/configurator/room",
        "/ru/configurator/room",
        "/ru/d/abc",
      ]) {
        for (const headers of asked) {
          const answer = await proxy(
            requestOn(path, { host: ACME_HOST, ...headers }),
          );
          const context = `${offerName(offer)} ${path} ${JSON.stringify(headers)}`;
          const unoffered = ["ro", "ru"].filter(
            (locale) => !offer.locales.includes(locale),
          );

          for (const locale of unoffered) {
            expect(answer.headers.get("link") ?? "", context).not.toMatch(
              new RegExp(`hreflang="${locale}"|/${locale}[/>"]`),
            );
            expect(
              answer.headers.get("set-cookie") ?? "",
              context,
            ).not.toContain(`NEXT_LOCALE=${locale}`);
            expect(
              answer.headers.get("x-middleware-request-x-next-intl-locale"),
              context,
            ).not.toBe(locale);
          }
          expect(answer.headers.get("link") ?? "", context).not.toContain(
            "evil.example",
          );
          expect(answer.headers.get("location") ?? "", context).not.toContain(
            "evil.example",
          );
        }
      }
    }
  });

  it("advertises both languages as alternates when both are offered, on the visitor's own address", async () => {
    const { host } = offering("acme", {
      locales: ["ro", "ru"],
      defaultLocale: "ru",
    });
    const proxy = await freshProxy();

    const answer = await proxy(requestOn("/ru/configurator/room", { host }));

    const link = answer.headers.get("link") ?? "";
    expect(link).toContain(
      `<https://${host}/ro/configurator/room>; rel="alternate"; hreflang="ro"`,
    );
    expect(link).toContain(
      `<https://${host}/ru/configurator/room>; rel="alternate"; hreflang="ru"`,
    );
  });
});

describe("one middleware for each distinct list, made on first use and kept", () => {
  it("makes the platform's at import, none for the platform's own offer, and at most one for each of the other three offers, however many requests", async () => {
    const proxy = await freshProxy();
    expect(middlewareMade.configs).toHaveLength(1);
    expect(middlewareMade.configs[0]?.locales).toEqual(routing.locales);

    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.tuple(
            fc.constantFrom(...ENFORCEABLE_OFFERS),
            fc.constantFrom(
              "/",
              "/ro",
              "/ru",
              "/ro/configurator/room",
              "/ru/d/abc",
            ),
          ),
          { minLength: 1, maxLength: 12 },
        ),
        async (steps) => {
          for (const [offer, path] of steps) {
            const { host } = offering("acme", offer);
            Reflect.deleteProperty(globalThis, SLOT);
            await proxy(requestOn(path, { host }));
          }
        },
      ),
      { numRuns: 60 },
    );

    const kept = middlewareMade.configs.slice(1);
    const keys = kept.map(
      ({ locales, defaultLocale }) => `${defaultLocale}:${locales.join(",")}`,
    );
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBeLessThanOrEqual(3);
    for (const { locales, defaultLocale } of kept) {
      expect(locales.length).toBeGreaterThan(0);
      expect(
        locales.every((locale) => routing.locales.includes(locale as never)),
      ).toBe(true);
      expect(locales).toContain(defaultLocale);
    }
  });

  it("makes none when no settings were read, whatever the failure", async () => {
    const proxy = await freshProxy();
    probeSettingsStore(ACME.id, () => Promise.reject(new Error("down")));

    for (const path of ["/", "/ro", "/ru", "/ro/configurator/room"]) {
      await proxy(requestOn(path, { host: ACME_HOST }));
    }

    expect(middlewareMade.configs).toHaveLength(1);
  });
});

describe("one organization's languages never reach another's", () => {
  const MODEL = {
    [ACME_HOST]: RUSSIAN_ONLY,
    [BETA_HOST]: ROMANIAN_ONLY,
    "unmapped.example": { locales: ["ro", "ru"], defaultLocale: "ro" },
  } as const;
  const HOSTS = Object.keys(MODEL);

  function expectedStatus(host: string, path: string): number {
    const { locales } = MODEL[host as keyof typeof MODEL];
    const [first] = path.split("/").filter(Boolean);
    return locales.some((locale) => locale === first) ||
      !["ro", "ru"].includes(first ?? "")
      ? 200
      : 307;
  }

  it("answers every request by the languages of its own host, over random interleavings of three organizations, each read once", async () => {
    const stores = [ACME, BETA].map(({ id }) =>
      probeSettingsStore(id, () =>
        Promise.resolve(
          id === ACME.id
            ? { ...LEMNARIA_SETTINGS, ...RUSSIAN_ONLY }
            : { ...LEMNARIA_SETTINGS, ...ROMANIAN_ONLY },
        ),
      ),
    );
    const proxy = await freshProxy();

    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.tuple(
            fc.constantFrom(...HOSTS),
            fc.constantFrom(
              "/ro",
              "/ru",
              "/ro/plain",
              "/ru/plain",
              "/ro/d/abc",
              "/ru/account/login",
              "/api/presets",
            ),
          ),
          { minLength: 1, maxLength: 25 },
        ),
        async (steps) => {
          for (const [host, path] of steps) {
            const answer = await proxy(requestOn(path, { host }));
            expect(answer.status, `${host} ${path}`).toBe(
              expectedStatus(host, path),
            );
          }
        },
      ),
      { numRuns: 80 },
    );

    expect(stores.map((store) => store.reads())).toEqual([1, 1]);
  });

  it("keeps A's reading from B while both reads are under way and B's answer comes first", async () => {
    let answerA: (settings: typeof LEMNARIA_SETTINGS) => void = () => undefined;
    let answerB: (settings: typeof LEMNARIA_SETTINGS) => void = () => undefined;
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
    const proxy = await freshProxy();

    const asking = [
      proxy(requestOn("/ro", { host: ACME_HOST })),
      proxy(requestOn("/ro", { host: BETA_HOST })),
      proxy(requestOn("/ru", { host: ACME_HOST })),
      proxy(requestOn("/ru", { host: BETA_HOST })),
    ];
    await untilTrue(() => storeA.reads() === 1 && storeB.reads() === 1);
    answerB({
      ...LEMNARIA_SETTINGS,
      locales: ["ro", "ru"],
      defaultLocale: "ro",
    });
    await untilIdle();
    answerA({ ...LEMNARIA_SETTINGS, ...RUSSIAN_ONLY });
    const answers = await Promise.all(asking);

    expect(answers.map(({ status }) => status)).toEqual([307, 200, 200, 200]);
    const slot = (globalThis as Record<symbol, unknown>)[SLOT] as Record<
      string,
      { settings: { locales: string[] } }
    >;
    expect(Object.keys(slot).sort()).toEqual(
      [String(ACME.id), String(BETA.id)].sort(),
    );
    expect(slot[String(ACME.id)]?.settings.locales).toEqual(["ru"]);
    expect(slot[String(BETA.id)]?.settings.locales).toEqual(["ro", "ru"]);
  });
});

describe("two processes that hold different readings", () => {
  const LIFETIME_MS = 30_000;
  const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);

  function holding(
    settings: typeof RUSSIAN_ONLY | typeof ROMANIAN_ONLY,
    askedAtMs: number,
  ) {
    return {
      [String(ACME.id)]: {
        settings: { ...LEMNARIA_SETTINGS, ...settings },
        askedAtMs,
      },
    };
  }

  /** Runs `ask` as the process that holds `slot`, and returns what that process holds afterwards. */
  async function asProcess<Result>(
    slot: unknown,
    ask: () => Promise<Result>,
  ): Promise<{ result: Result; slot: unknown }> {
    (globalThis as Record<symbol, unknown>)[SLOT] = slot;
    const result = await ask();
    return { result, slot: (globalThis as Record<symbol, unknown>)[SLOT] };
  }

  it("bounces a visitor between two of them while both readings are fresh, and ends once both are older than 30 s", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    offering("acme", RUSSIAN_ONLY);
    const proxy = await freshProxy();
    let processes = [
      holding(RUSSIAN_ONLY, NOW),
      holding(ROMANIAN_ONLY, NOW - 10_000),
    ];
    const hop = async (path: string, turn: number) => {
      const index = turn % 2;
      const run = await asProcess(processes[index], () =>
        Promise.resolve(proxy(requestOn(path, { host: ACME_HOST }))),
      );
      processes = processes.map((slot, i) =>
        i === index ? run.slot : slot,
      ) as typeof processes;
      return locationOf(run.result)?.pathname;
    };

    const whileDisagreeing: (string | undefined)[] = [];
    let path = "/ro";
    for (let turn = 0; turn < 6; turn += 1) {
      const next = await hop(path, turn);
      whileDisagreeing.push(next);
      path = next ?? path;
    }
    vi.setSystemTime(NOW + LIFETIME_MS + 1);
    const afterwards: (string | undefined)[] = [];
    path = "/ro";
    for (let turn = 0; turn < 4; turn += 1) {
      const next = await hop(path, turn);
      afterwards.push(next);
      if (next === undefined) break;
      path = next;
    }

    expect(whileDisagreeing).toEqual([
      "/ru",
      "/ro",
      "/ru",
      "/ro",
      "/ru",
      "/ro",
    ]);
    expect(afterwards).toEqual(["/ru", undefined]);
  });
});
