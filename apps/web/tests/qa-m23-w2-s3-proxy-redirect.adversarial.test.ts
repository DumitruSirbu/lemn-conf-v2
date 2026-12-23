import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
} from "../src/lib/security-headers";
import { TRUSTED_HOST_SOURCE_VARIABLE } from "../src/lib/server/organization/host-source";
import {
  ACME,
  ACME_HOST,
  BETA,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
  LEMNARIA,
  SUSPENDED,
  SUSPENDED_HOST,
} from "./lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "./lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
} from "./support/organization-settings-world";
import {
  ENFORCEABLE_OFFERS,
  followRedirects,
  locationOf,
  offerName,
  offering,
  ORIGIN,
  requestOn,
} from "./support/qa-m23-w2-s3-proxy-support";

/**
 * M23 W2 S3, adversarial QA (part A): the proxy's language rule on the paths, spellings, methods and addresses a client
 * can choose. A redirect must reach a page in one hop, stay on the visitor's host, keep every query parameter, keep the
 * method, and leave alone every path that is not a page of a language the organization does not offer. Fakes only.
 */

const world = vi.hoisted(() => ({ directory: undefined as unknown }));
const pageLimiter = vi.hoisted(() => ({
  refusalOfPageRead: vi.fn(() => Promise.resolve(undefined)),
}));

vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => world.directory,
}));
vi.mock("@/lib/server/rate-limit/page-limit-response", () => pageLimiter);

async function freshProxy() {
  vi.resetModules();
  return (await import("../src/proxy")).proxy;
}

function useDirectory(directory: CountingDirectory): CountingDirectory {
  world.directory = directory;
  return directory;
}

beforeEach(() => {
  vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  pageLimiter.refusalOfPageRead.mockClear();
  useDirectory(countingDirectory(directoryWithFallback()));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const RUSSIAN_ONLY = { locales: ["ru"], defaultLocale: "ru" } as const;
const ROMANIAN_ONLY = { locales: ["ro"], defaultLocale: "ro" } as const;

describe("proxy language rule: no path, header or cookie makes a visitor take a second hop", () => {
  const PATHS = [
    "/",
    "//",
    "/ro",
    "/ru",
    "/ro/",
    "/ru/",
    "//ro",
    "//ru",
    "//ro/plain",
    "///ru//plain",
    "/ro//ru",
    "/ro/ro",
    "/ru/ro",
    "/ro/ru/ro",
    "/ro/plain",
    "/ru/plain",
    "/ro/account/login",
    "/ru/account/login",
    "/ro/staff/kitchens",
    "/ro/d/V1StGXR8Z5jdHi6BmyT_a",
    "/ru/d/V1StGXR8Z5jdHi6BmyT_a/review",
    "/ro/s/abcdefghijkl",
    "/ro/configurator/room",
    "/ru/configurator/room",
    "/ro/./ru",
    "/ro/%2e%2e/ru",
    "/ro/%2Fru",
    "/ro/%252e",
    "/ro/a%2Fb",
    "/ro/caf%C3%A9",
    "/ro/..%2Fru",
    "/%2e%2e/ro",
  ];
  const COOKIES = [
    undefined,
    "NEXT_LOCALE=ro",
    "NEXT_LOCALE=ru",
    "NEXT_LOCALE=en",
    "NEXT_LOCALE=",
    "NEXT_LOCALE=ro; NEXT_LOCALE=ru",
  ];
  const ACCEPT_LANGUAGES = [
    undefined,
    "ro",
    "ru",
    "ro-RO,ro;q=0.9,ru;q=0.8",
    "ru-RU;q=0.9, ro;q=0.8",
    "en-US,en;q=0.9",
    "*",
    "ro;q=abc",
    "",
  ];

  it.each(
    ENFORCEABLE_OFFERS.map((offer) => [offerName(offer), offer] as const),
  )(
    "ends on a served page after at most one redirect, every Location an offered language on the visitor's own address: %s",
    async (_name, offer) => {
      const { host } = offering("acme", offer);
      const proxy = await freshProxy();
      const offered = new Set(offer.locales);

      for (const path of PATHS) {
        for (const cookie of COOKIES) {
          for (const acceptLanguage of ACCEPT_LANGUAGES) {
            const headers: Record<string, string> = { host };
            if (cookie !== undefined) headers.cookie = cookie;
            if (acceptLanguage !== undefined) {
              headers["accept-language"] = acceptLanguage;
            }
            const context = `${path} cookie=${String(cookie)} accept-language=${String(acceptLanguage)}`;

            const chain = await followRedirects(proxy, path, headers);

            expect(chain.locations.length, context).toBeLessThanOrEqual(1);
            expect(chain.final.status, context).toBe(200);
            for (const location of chain.locations) {
              const [firstSegment] = location.pathname
                .split("/")
                .filter(Boolean);
              expect(location.origin, context).toBe(ORIGIN);
              expect(offered.has(firstSegment ?? ""), context).toBe(true);
            }
          }
        }
      }
    },
  );

  it("never sets a cookie that names a language the organization does not offer, on any answer", async () => {
    const { host } = offering("acme", RUSSIAN_ONLY);
    const proxy = await freshProxy();

    for (const path of PATHS) {
      for (const cookie of COOKIES) {
        const answer = await proxy(
          requestOn(path, {
            host,
            ...(cookie === undefined ? {} : { cookie }),
            "accept-language": "ro",
          }),
        );

        expect(
          answer.headers.get("set-cookie") ?? "",
          `${path} ${cookie ?? ""}`,
        ).not.toMatch(/NEXT_LOCALE=ro/);
      }
    }
  });
});

describe("proxy language rule: the query string and the address are kept as asked", () => {
  const FRAGMENTS = [
    "a",
    "b",
    "a[]",
    "",
    "%20",
    "%2B",
    "+",
    "%",
    "%E0%A4%A",
    "127.0.0.1",
    "::1",
    "localhost",
    "é",
    "%C3%A9",
    "ro",
    "ru",
    "/ro/x",
    "https://evil.example/",
    ";",
    "'",
    '"',
    "\\",
    "?",
  ];

  const queryArbitrary = fc
    .array(
      fc.tuple(
        fc.constantFrom(...FRAGMENTS),
        fc.constantFrom("=", "", "=="),
        fc.constantFrom(...FRAGMENTS),
      ),
      { maxLength: 8 },
    )
    .map((pairs) =>
      pairs.map(([name, sign, value]) => `${name}${sign}${value}`),
    )
    .map((parts) => parts.join("&"));

  it("keeps every parameter, repeated and empty ones included, in order and byte for byte, over random queries", async () => {
    const { host } = offering("acme", RUSSIAN_ONLY);
    const proxy = await freshProxy();

    await fc.assert(
      fc.asyncProperty(queryArbitrary, async (query) => {
        const request = requestOn(`/ro/plain?${query}`, { host });

        const answer = await proxy(request);

        const location = locationOf(answer);
        expect(answer.status).toBe(307);
        expect(location?.search).toBe(request.nextUrl.search);
        expect([...(location?.searchParams ?? [])]).toEqual([
          ...request.nextUrl.searchParams,
        ]);
        expect(location?.hash).toBe("");
      }),
      { numRuns: 300 },
    );
  });

  it("never sends the visitor off the site, whatever follows the language: the Location is on the request's own origin and begins with the default language, over random nasty segments", async () => {
    const { host } = offering("acme", RUSSIAN_ONLY);
    const proxy = await freshProxy();
    const segment = fc.constantFrom(
      "",
      ".",
      "..",
      "%2e",
      "%2E%2e",
      "%2F",
      "%5C",
      "\\",
      "@",
      ":",
      "evil.example",
      "//evil.example",
      "https:",
      "ro",
      "ru",
      "%00",
      "é",
      "%3F",
      "%23",
      "a b",
      "%E0%A4%A",
    );

    await fc.assert(
      fc.asyncProperty(
        fc.array(segment, { maxLength: 6 }),
        fc.constantFrom("/ro", "//ro", "///ro", "/ro/"),
        async (segments, start) => {
          const path = `${start}/${segments.join("/")}`;
          let request;
          try {
            request = requestOn(path, { host });
          } catch {
            return;
          }

          const answer = await proxy(request);

          const location = locationOf(answer);
          if (request.nextUrl.pathname.split("/").find(Boolean) !== "ro") {
            return;
          }
          expect(answer.status, path).toBe(307);
          expect(location?.origin, path).toBe(ORIGIN);
          expect(location?.username, path).toBe("");
          expect(location?.pathname.startsWith("/ru"), path).toBe(true);
          expect(location?.pathname.startsWith("//"), path).toBe(false);
        },
      ),
      { numRuns: 400 },
    );
  });

  it.each([
    ["/ro", "/ru"],
    ["/ro/", "/ru/"],
    ["//ro", "/ru"],
    ["/ro//plain", "/ru/plain"],
    ["//ro//plain//", "/ru/plain/"],
    ["/ro/ru", "/ru/ru"],
    ["/ro/ro", "/ru/ro"],
    ["/ro/%2F", "/ru/%2F"],
    ["/ro/%252e", "/ru/%252e"],
    ["/ro/caf%C3%A9", "/ru/caf%C3%A9"],
    ["/%2e%2e/ro", "/ru"],
    ["/ro/../ro/x", "/ru/x"],
  ])(
    "sends %s to exactly %s: the path is rebuilt from its segments, so it begins with the default language and keeps the request's own trailing slash",
    async (path, expected) => {
      const { host } = offering("acme", RUSSIAN_ONLY);
      const proxy = await freshProxy();

      const answer = await proxy(requestOn(path, { host }));

      expect(answer.status).toBe(307);
      expect(locationOf(answer)?.href).toBe(`${ORIGIN}${expected}`);
    },
  );

  it("stays on the visitor's own origin whatever the request says about another host, protocol or port", async () => {
    const { host } = offering("acme", RUSSIAN_ONLY);
    const proxy = await freshProxy();

    const answer = await proxy(
      requestOn("/ro/plain?a=1", {
        host,
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "http",
        "x-forwarded-port": "8080",
        forwarded: "host=evil.example;proto=http",
        "x-original-host": "evil.example",
        "x-lemnaria-organization": "4",
      }),
    );

    expect(answer.status).toBe(307);
    expect(locationOf(answer)?.origin).toBe(ORIGIN);
    expect(answer.headers.get("location")).not.toMatch(/evil|8080|http:/);
  });

  it("keeps a port and the protocol the request came on", async () => {
    const { host } = offering("acme", RUSSIAN_ONLY);
    const proxy = await freshProxy();

    const answer = await proxy(
      new (await import("next/server")).NextRequest(
        "http://lemnaria.test:8443/ro/plain?a=1",
        { headers: { host } },
      ),
    );

    expect(locationOf(answer)?.href).toBe(
      "http://lemnaria.test:8443/ru/plain?a=1",
    );
  });

  it.each(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "answers %s with a 307 and no body, so the method and body are sent again to the new address",
    async (method) => {
      const { host } = offering("acme", RUSSIAN_ONLY);
      const proxy = await freshProxy();
      const hasBody = method !== "GET" && method !== "HEAD";
      const request = new (await import("next/server")).NextRequest(
        `${ORIGIN}/ro/account/login?next=%2Fro`,
        { method, headers: { host }, ...(hasBody ? { body: "a=1" } : {}) },
      );

      const answer = await proxy(request);

      expect(answer.status).toBe(307);
      expect(locationOf(answer)?.pathname).toBe("/ru/account/login");
      expect(await answer.text()).toBe("");
    },
  );
});

describe("proxy language rule: what it leaves alone", () => {
  const NOT_A_LOCALE_PAGE = [
    "/rome",
    "/ro-RO",
    "/ro_RO",
    "/robots.txt",
    "/ro.json",
    "/rox/plain",
    "/r",
    "/o",
    "/ro%2Fplain",
    "/ro%00",
    "/ro;x",
    "/ro,ru",
    "/rus",
    "/ru-RU",
    "/api/ro",
    "/api/ro/x",
    "/api/presets",
    "/internal/ro",
    "/internal/scene-shot",
    "/api/cron/prune-rate-limits",
    "/.well-known/ro",
    "/a/ro",
    "/constructor",
    "/__proto__",
    "/toString",
  ];

  it.each([
    ["{ru}", RUSSIAN_ONLY],
    ["{ro}", ROMANIAN_ONLY],
  ] as const)(
    "never redirects a name that only begins with a locale, or a path of another family, under %s",
    async (_name, offer) => {
      const { host } = offering("acme", offer);
      const proxy = await freshProxy();

      for (const path of NOT_A_LOCALE_PAGE) {
        const answer = await proxy(requestOn(path, { host }));

        expect(answer.status, path).toBe(200);
        expect(answer.headers.get("location"), path).toBeNull();
      }
    },
  );

  it("redirects every path whose first segment is a language the organization does not offer, whatever family follows it", async () => {
    const { host } = offering("acme", RUSSIAN_ONLY);
    const proxy = await freshProxy();
    const paths = [
      "/ro",
      "/ro/api/presets",
      "/ro/internal/x",
      "/ro/api/cron/prune-rate-limits",
      "/ro/d/abc.png",
      "/ro/robots.txt",
    ];

    const statuses: number[] = [];
    for (const path of paths) {
      statuses.push((await proxy(requestOn(path, { host }))).status);
    }

    expect(statuses).toEqual(paths.map(() => 307));
  });
});

describe("proxy language rule: its place in the order of answers", () => {
  const SPELLINGS_OF_A_LOCALE = [
    "RO",
    "Ro",
    "rO",
    "%72o",
    "r%6F",
    "%52O",
    "%52%4F",
    "RU",
    "Ru",
    "%72u",
    "r%75",
    "%52U",
  ];

  it.each(
    ENFORCEABLE_OFFERS.map((offer) => [offerName(offer), offer] as const),
  )(
    "answers a misspelled locale 404, never a redirect and never a page, on every path under it: %s",
    async (_name, offer) => {
      const { host } = offering("acme", offer);
      const proxy = await freshProxy();

      for (const spelling of SPELLINGS_OF_A_LOCALE) {
        for (const rest of ["", "/plain", "/d/abc", "/account/login"]) {
          const answer = await proxy(
            requestOn(`/${spelling}${rest}`, { host }),
          );

          expect(answer.status, spelling + rest).toBe(404);
          expect(answer.headers.get("location"), spelling + rest).toBeNull();
          expect(
            answer.headers.has(
              cspResponseHeaderName(CONTENT_SECURITY_POLICY_MODE),
            ),
            spelling + rest,
          ).toBe(true);
        }
      }
    },
  );

  it("lets a suspended host's 503 and noindex come before the 404 and the redirect, and reads no settings for it", async () => {
    seedSettings(SUSPENDED.id, { ...LEMNARIA_SETTINGS, ...RUSSIAN_ONLY });
    const suspended = probeSettingsStore(SUSPENDED.id, () =>
      Promise.resolve({ ...LEMNARIA_SETTINGS, ...RUSSIAN_ONLY }),
    );
    const proxy = await freshProxy();

    for (const path of ["/ro", "/RO/x", "/", "/ro/account/login", "/ru"]) {
      const answer = await proxy(requestOn(path, { host: SUSPENDED_HOST }));

      expect(answer.status, path).toBe(503);
      expect(answer.headers.get("x-robots-tag"), path).toBe("noindex");
      expect(answer.headers.get("location"), path).toBeNull();
    }
    expect(suspended.reads()).toBe(0);
  });

  it("asks no organization's settings and redirects nothing for a host nobody maps when there is no fallback", async () => {
    useDirectory(countingDirectory(directoryWithoutFallback()));
    const stores = [LEMNARIA, ACME, BETA, SUSPENDED].map(({ id }) =>
      probeSettingsStore(id, () =>
        Promise.resolve({ ...LEMNARIA_SETTINGS, ...RUSSIAN_ONLY }),
      ),
    );
    const proxy = await freshProxy();

    for (const path of ["/ro", "/ru", "/", "/RO"]) {
      const answer = await proxy(requestOn(path, { host: "unmapped.example" }));

      expect(answer.status, path).toBe(404);
      expect(answer.headers.get("location"), path).toBeNull();
    }
    expect(stores.map((store) => store.reads())).toEqual([0, 0, 0, 0]);
  });

  it("serves the page as asked, with no redirect and no settings read, when the directory cannot be reached", async () => {
    world.directory = {
      resolveHost: () => Promise.reject(new Error("the directory is down")),
      listOrganizations: () => Promise.resolve([]),
    };
    const stores = [LEMNARIA, ACME].map(({ id }) =>
      probeSettingsStore(id, () =>
        Promise.resolve({ ...LEMNARIA_SETTINGS, ...RUSSIAN_ONLY }),
      ),
    );
    const proxy = await freshProxy();

    for (const path of ["/ro", "/ru", "/ro/account/login"]) {
      const answer = await proxy(requestOn(path, { host: ACME_HOST }));

      expect(answer.status, path).toBe(200);
      expect(answer.headers.get("location"), path).toBeNull();
    }
    const negotiated = await proxy(requestOn("/", { host: ACME_HOST }));
    expect(locationOf(negotiated)?.pathname).toBe("/ro");
    expect(stores.map((store) => store.reads())).toEqual([0, 0]);
  });

  it("counts the page a redirect leads to once, and no page it redirects, refuses or finds misspelled", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const { host } = offering("acme", RUSSIAN_ONLY);
    const proxy = await freshProxy();
    const counted = () => pageLimiter.refusalOfPageRead.mock.calls.length;

    await followRedirects(proxy, "/ro", { host });
    expect(counted()).toBe(1);
    await followRedirects(proxy, "/ro/d/V1StGXR8Z5jdHi6BmyT_a", { host });
    expect(counted()).toBe(2);
    await followRedirects(proxy, "/", { host });
    expect(counted()).toBe(3);
    await proxy(requestOn("/RO", { host }));
    await proxy(requestOn("/ro/account/login", { host }));
    await proxy(requestOn("/ru/ro/plain", { host }));
    expect(counted()).toBe(3);
  });
});

describe("proxy language rule: a reading another copy of the reader wrote to the shared slot", () => {
  const SLOT = Symbol.for("lemnaria.organizationSettingsSnapshot");

  function holding(locales: unknown, defaultLocale: unknown, ageMs = 0) {
    (globalThis as Record<symbol, unknown>)[SLOT] = {
      [String(ACME.id)]: {
        settings: { ...LEMNARIA_SETTINGS, locales, defaultLocale },
        askedAtMs: Date.now() - ageMs,
      },
    };
  }

  it.each([
    [
      "languages the platform does not serve, with one it does",
      ["ru", "en", "xx"],
      "ru",
      307,
    ],
    ["languages in any order", ["ru", "ro"], "ru", 200],
    ["a language twice", ["ru", "ru"], "ru", 307],
    ["only languages the platform does not serve", ["en", "xx"], "en", 200],
    ["a default the platform does not serve", ["ru", "xx"], "xx", 200],
    ["a default outside its languages", ["ru"], "ro", 200],
  ])(
    "reads the held entry for /ro as the proxy's own rule would: %s",
    async (_name, locales, defaultLocale, expectedStatus) => {
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve({ ...LEMNARIA_SETTINGS }),
      );
      const proxy = await freshProxy();
      holding(locales, defaultLocale);

      const answer = await proxy(requestOn("/ro", { host: ACME_HOST }));

      expect(answer.status).toBe(expectedStatus);
      expect(store.reads()).toBe(0);
      expect(locationOf(answer)?.pathname).toBe(
        expectedStatus === 307 ? "/ru" : undefined,
      );
    },
  );

  it("asks the store, and does not enforce what an entry held too long said, once the entry is older than 30 s", async () => {
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve({ ...LEMNARIA_SETTINGS }),
    );
    const proxy = await freshProxy();
    holding(["ru"], "ru", 30_001);

    const answer = await proxy(requestOn("/ro", { host: ACME_HOST }));

    expect(answer.status).toBe(200);
    expect(store.reads()).toBe(1);
  });
});
