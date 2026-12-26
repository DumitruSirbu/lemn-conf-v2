// M23 W5-S4b, adversarial QA: what reaches the browser from the form page, and which words each host is given (plan D3,
// D4, D15, A1, A4, SU-11). Three things are read here: the client modules' whole import closure (no server-only module,
// no secret), the props the server page hands the client form, and the request configuration over every mode it has
// (files only or published words, pseudo-locale, a directory that is down), on the sign-up host and on a shop's.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { OrganizationDirectoryError } from "@lemnaria/persistence";
import type { OrganizationDirectory } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nRequestConfig } from "../../src/i18n/request";
import { NONCE_HEADER } from "../../src/lib/security-headers";
import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import { SIGN_UP_NAMESPACE } from "../../src/translations/text-admission";
import {
  ACME_HOST,
  countingDirectory,
  directoryWithFallback,
} from "../lib/server/organization/directory-for-tests";
import type { CountingDirectory } from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import {
  APPLICATION_DATABASE_PLACEHOLDER,
  PROVISIONING_DATABASE_PLACEHOLDER,
  SIGNUP_HOST_VALUE,
  TENANT_APEX_VALUE,
} from "../support/signup-surface-baseline";

const requestHeaders = vi.hoisted(() => ({ current: new Headers(), reads: 0 }));
const overlay = vi.hoisted(() => ({ requests: 0, fallbacks: 0 }));

vi.mock("next/root-params", () => ({ locale: vi.fn() }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("next/headers", () => ({
  headers: () => {
    requestHeaders.reads += 1;
    return Promise.resolve(requestHeaders.current);
  },
}));
vi.mock(
  "@/lib/server/translations/effective-messages",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/lib/server/translations/effective-messages")
      >();
    return {
      ...original,
      loadEffectiveMessagesForRequest: (
        ...args: Parameters<typeof original.loadEffectiveMessagesForRequest>
      ) => {
        overlay.requests += 1;
        return original.loadEffectiveMessagesForRequest(...args);
      },
      loadDeployedMessagesAfterDirectoryFailure: (
        ...args: Parameters<
          typeof original.loadDeployedMessagesAfterDirectoryFailure
        >
      ) => {
        overlay.fallbacks += 1;
        return original.loadDeployedMessagesAfterDirectoryFailure(...args);
      },
    };
  },
);
vi.mock(
  "@/lib/server/organization/organization-of-request",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("@/lib/server/organization/organization-of-request")
      >();
    return {
      ...original,
      resolveOrganizationOfRequest: (
        ...args: Parameters<typeof original.resolveOrganizationOfRequest>
      ) => {
        resolverCalls.count += 1;
        return original.resolveOrganizationOfRequest(...args);
      },
    };
  },
);
const resolverCalls = vi.hoisted(() => ({ count: 0 }));

let directory: CountingDirectory;

const OUTAGE: OrganizationDirectory = {
  resolveHost: () =>
    Promise.reject(new OrganizationDirectoryError("unavailable")),
  listOrganizations: () =>
    Promise.reject(new OrganizationDirectoryError("unavailable")),
};

beforeEach(() => {
  requestHeaders.reads = 0;
  overlay.requests = 0;
  overlay.fallbacks = 0;
  resolverCalls.count = 0;
  directory = countingDirectory(directoryWithFallback());
  useOrganizationDirectory(directory);
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.stubEnv("PLATFORM_SIGNUP_HOST", SIGNUP_HOST_VALUE);
  vi.stubEnv("TENANT_APEX", TENANT_APEX_VALUE);
  for (const method of ["warn", "error", "info", "log"] as const) {
    vi.spyOn(console, method).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function arriveOn(host: string): void {
  requestHeaders.current = new Headers({ host });
  serveRequestsFrom(host);
}

async function catalogueOf(
  locale: "ro" | "ru",
): Promise<Record<string, unknown>> {
  const config = await createI18nRequestConfig(locale);
  return config.messages as Record<string, unknown>;
}

interface Mode {
  readonly name: string;
  readonly filesOnly: boolean;
  readonly isPseudoLocale: boolean;
  readonly isDirectoryDown: boolean;
}

const MODES: readonly Mode[] = [false, true].flatMap((filesOnly) =>
  [false, true].flatMap((isPseudoLocale) =>
    [false, true].map((isDirectoryDown) => ({
      name: `${filesOnly ? "files only" : "published words"}, ${isPseudoLocale ? "pseudo-locale" : "plain"}, ${isDirectoryDown ? "directory down" : "directory up"}`,
      filesOnly,
      isPseudoLocale,
      isDirectoryDown,
    })),
  ),
);

function useMode({ filesOnly, isPseudoLocale, isDirectoryDown }: Mode): void {
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", filesOnly ? "1" : undefined);
  vi.stubEnv("NODE_ENV", isPseudoLocale ? "development" : "test");
  vi.stubEnv("LEMNARIA_ENABLE_PSEUDO_LOCALE", isPseudoLocale ? "1" : undefined);
  useOrganizationDirectory(isDirectoryDown ? OUTAGE : directory);
}

describe.each(MODES)("in mode: $name", (mode) => {
  beforeEach(() => {
    useMode(mode);
  });

  it.each(["ro", "ru"] as const)(
    "gives the sign-up host the whole %s file catalogue and asks no resolver, no overlay, no fallback and no directory",
    async (locale) => {
      arriveOn(SIGNUP_HOST_VALUE);

      const messages = await catalogueOf(locale);

      expect(Object.keys(messages)).toContain(SIGN_UP_NAMESPACE);
      expect(Object.keys(messages)).toEqual(
        Object.keys(locale === "ro" ? roMessages : ruMessages),
      );
      const files = locale === "ro" ? roMessages : ruMessages;
      expect(
        (messages as { signUp: { title: string } }).signUp.title ===
          files.signUp.title,
      ).toBe(!mode.isPseudoLocale);
      expect(resolverCalls.count).toBe(0);
      expect(overlay).toEqual({ requests: 0, fallbacks: 0 });
      expect(directory.askedHosts).toEqual([]);
      expect(requestHeaders.reads).toBe(1);
    },
  );

  it.each(["ro", "ru"] as const)(
    "never gives a shop's host a sign-up word, in %s, even when its directory is down and the deploy's files stand in",
    async (locale) => {
      arriveOn(ACME_HOST);

      const messages = await catalogueOf(locale).catch(() => ({}));

      expect(resolverCalls.count).toBe(1);
      expect(Object.keys(messages)).not.toContain(SIGN_UP_NAMESPACE);
      expect(JSON.stringify(messages)).not.toContain(
        (locale === "ro" ? roMessages : ruMessages).signUp.title,
      );
    },
  );
});

describe("a request that no environment can call the sign-up host's", () => {
  it.each([
    ["no host source is named", { TRUSTED_HOST_SOURCE: undefined }],
    ["the host source is misconfigured", { TRUSTED_HOST_SOURCE: "forwarded" }],
    ["no sign-up host is configured", { PLATFORM_SIGNUP_HOST: undefined }],
    [
      "the sign-up host is malformed",
      { PLATFORM_SIGNUP_HOST: "Signup.Tenants!" },
    ],
  ])(
    "reads no header and gives no sign-up word, in every mode, when %s",
    async (_label, settings) => {
      for (const mode of MODES) {
        useMode(mode);
        for (const [name, value] of Object.entries(settings))
          vi.stubEnv(name, value);
        requestHeaders.reads = 0;
        arriveOn(SIGNUP_HOST_VALUE);
        for (const [name, value] of Object.entries(settings))
          vi.stubEnv(name, value);

        const messages = await catalogueOf("ro").catch(() => ({}));

        expect(Object.keys(messages), mode.name).not.toContain(
          SIGN_UP_NAMESPACE,
        );
      }
    },
  );

  it("reads no header at all before it knows the environment can name the sign-up host", async () => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", undefined);
    arriveOn(SIGNUP_HOST_VALUE);
    vi.stubEnv("TRUSTED_HOST_SOURCE", undefined);
    requestHeaders.reads = 0;

    await catalogueOf("ro").catch(() => undefined);

    expect(requestHeaders.reads).toBe(0);
  });
});

describe("the sign-up host's catalogue", () => {
  it("is built for the host the proxy recognises and no other, in every spelling the proxy accepts", async () => {
    for (const host of [
      SIGNUP_HOST_VALUE,
      SIGNUP_HOST_VALUE.toUpperCase(),
      `${SIGNUP_HOST_VALUE}:4330`,
      `${SIGNUP_HOST_VALUE}.`,
    ]) {
      arriveOn(host);
      expect(Object.keys(await catalogueOf("ro")), host).toContain(
        SIGN_UP_NAMESPACE,
      );
    }
    expect(resolverCalls.count).toBe(0);
  });

  it.each([
    ["a name under it", `x.${SIGNUP_HOST_VALUE}`],
    ["a name that begins with it", `${SIGNUP_HOST_VALUE}.evil.example`],
    ["the apex", TENANT_APEX_VALUE],
  ])(
    "is not given to %s, which is answered as a shop's request is",
    async (_label, host) => {
      arriveOn(host);

      const messages = await catalogueOf("ro").catch(() => ({}));

      expect(Object.keys(messages)).not.toContain(SIGN_UP_NAMESPACE);
    },
  );

  it("holds every sign-up word as a string in both languages, so the translator never meets a missing key", async () => {
    arriveOn(SIGNUP_HOST_VALUE);
    for (const locale of ["ro", "ru"] as const) {
      const messages = await catalogueOf(locale);
      const translate = createTranslator({
        locale,
        messages: messages as typeof roMessages,
      });
      expect(translate("signUp.title")).not.toContain("signUp.");
      expect(translate("signUp.title")).not.toBe("");
    }
  });
});

describe("the sign-up page's props", () => {
  const SECRETS = {
    TURNSTILE_SECRET_KEY: "turnstile-secret-VALUE-9f3a",
    DIGEST_SECRET: "digest-secret-VALUE-77aa",
    DATABASE_URL: APPLICATION_DATABASE_PLACEHOLDER,
    PROVISIONING_DATABASE_URL: PROVISIONING_DATABASE_PLACEHOLDER,
  };

  function useSurface(siteKey: string | undefined): void {
    vi.stubEnv("TURNSTILE_SITE_KEY", siteKey);
    for (const [name, value] of Object.entries(SECRETS))
      vi.stubEnv(name, value);
  }

  async function pageProps(nonce: string | undefined) {
    requestHeaders.current = new Headers({
      host: SIGNUP_HOST_VALUE,
      ...(nonce === undefined ? {} : { [NONCE_HEADER]: nonce }),
    });
    vi.doMock("next-intl/server", async (importOriginal) => ({
      ...(await importOriginal<typeof import("next-intl/server")>()),
      getTranslations: ({ locale }: { locale: "ro" | "ru" }) =>
        Promise.resolve(createTranslator({ locale, messages: roMessages })),
    }));
    vi.resetModules();
    const { default: Page } = await import(
      "../../src/app/(platform)/[locale]/signup/page"
    );
    const element = await Page({ params: Promise.resolve({ locale: "ro" }) });
    return (element as { props: Record<string, unknown> }).props;
  }

  it("is the site key, the nonce and the apex, and no secret, however the request is made", async () => {
    useSurface("0xSITE-KEY");

    const props = await pageProps("nonce-aaaaaaaaaaaa");

    expect(Object.keys(props).sort()).toEqual([
      "nonce",
      "siteKey",
      "tenantApex",
    ]);
    expect(props).toEqual({
      siteKey: "0xSITE-KEY",
      nonce: "nonce-aaaaaaaaaaaa",
      tenantApex: TENANT_APEX_VALUE,
    });
    for (const value of Object.values(SECRETS)) {
      expect(JSON.stringify(props)).not.toContain(value);
    }
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["blank", "   "],
  ])(
    "still serves the page when the site key is %s, handing the form no usable key",
    async (_label, siteKey) => {
      useSurface(siteKey);

      const props = await pageProps("nonce-bbbbbbbbbbbb");

      expect(
        typeof props.siteKey === "string" ? props.siteKey.trim() : undefined,
      ).toSatisfy((key: string | undefined) => key === undefined || key === "");
    },
  );

  it("hands the form no nonce, and so no script, when the request has none, and never one from an earlier request", async () => {
    useSurface("0xSITE-KEY");

    const first = await pageProps("nonce-first-aaaaaaaa");
    const second = await pageProps(undefined);
    const third = await pageProps("nonce-third-cccccccc");

    expect(first.nonce).toBe("nonce-first-aaaaaaaa");
    expect(second.nonce).toBeUndefined();
    expect(third.nonce).toBe("nonce-third-cccccccc");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// The client graph

const SOURCE_ROOT = resolve(import.meta.dirname, "../../src");
const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
const SPECIFIER =
  /(?:\bfrom\s*|^\s*import\s*|\bimport\s*\(\s*)["'`]([^"'`$]+)["'`]/gm;

function filesBelow(folder: string): string[] {
  return readdirSync(folder).flatMap((entry) => {
    const path = join(folder, entry);
    return statSync(path).isDirectory() ? filesBelow(path) : [path];
  });
}

function resolveSource(from: string, specifier: string): string | undefined {
  const base = specifier.startsWith("@/")
    ? join(SOURCE_ROOT, specifier.slice(2))
    : specifier.startsWith(".")
      ? join(dirname(from), specifier)
      : undefined;
  if (base === undefined) return undefined;
  return EXTENSIONS.map((extension) => `${base}${extension}`).find(
    (candidate) => {
      try {
        return statSync(candidate).isFile();
      } catch {
        return false;
      }
    },
  );
}

interface Closure {
  readonly files: Set<string>;
  readonly packages: Set<string>;
}

function closureOf(entries: readonly string[]): Closure {
  const files = new Set<string>();
  const packages = new Set<string>();
  const pending = [...entries];
  while (pending.length > 0) {
    const file = pending.pop() ?? "";
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(ts|tsx)$/.test(file)) continue;
    for (const match of readFileSync(file, "utf8").matchAll(SPECIFIER)) {
      const specifier = match[1] ?? "";
      const local = resolveSource(file, specifier);
      if (local !== undefined) pending.push(local);
      else if (!specifier.startsWith(".") && !specifier.startsWith("@/"))
        packages.add(specifier);
    }
  }
  return { files, packages };
}

describe("the client graph of the sign-up form and its not-found page", () => {
  const clientEntries = [
    ...filesBelow(join(SOURCE_ROOT, "signup")),
    join(SOURCE_ROOT, "app/(platform)/[locale]/signup/not-found.tsx"),
  ].filter(
    (file) =>
      /\.tsx?$/.test(file) &&
      readFileSync(file, "utf8").trimStart().startsWith('"use client"'),
  );
  const { files, packages } = closureOf(clientEntries);

  it("has entries to read (the form, its hooks, its fields and the not-found page)", () => {
    expect(clientEntries.length).toBeGreaterThanOrEqual(10);
    expect(files.size).toBeGreaterThan(clientEntries.length);
  });

  it("reaches no module under lib/server and no module that says it is server-only", () => {
    const offenders = [...files].filter(
      (file) =>
        file.includes("/lib/server/") ||
        /import\s+["']server-only["']/.test(readFileSync(file, "utf8")),
    );

    expect(offenders.map((file) => file.replace(SOURCE_ROOT, ""))).toEqual([]);
  });

  it("reaches no database driver, no persistence package, no file system and no process module", () => {
    const forbidden = [...packages].filter(
      (name) =>
        name === "server-only" ||
        name.startsWith("@lemnaria/persistence") ||
        name.startsWith("node:") ||
        ["fs", "path", "pg", "child_process", "crypto", "postgres"].includes(
          name,
        ) ||
        name.startsWith("@neondatabase"),
    );

    expect(forbidden).toEqual([]);
  });

  it("reads no environment variable but the build's mode, in any module it reaches", () => {
    const readers = [...files]
      .filter((file) => /\.tsx?$/.test(file))
      .flatMap((file) =>
        [
          ...readFileSync(file, "utf8").matchAll(
            /process\.env(?:\.([A-Z0-9_]+)|\[)/g,
          ),
        ].map(
          (match) => `${file.replace(SOURCE_ROOT, "")}: ${match[1] ?? "[...]"}`,
        ),
      )
      .filter((reader) => !/: (NODE_ENV|NEXT_PUBLIC_[A-Z0-9_]+)$/.test(reader));

    expect(readers).toEqual([]);
  });

  it("names the secret nowhere in the files it reaches", () => {
    for (const file of files) {
      if (!/\.tsx?$/.test(file)) continue;
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(
        /TURNSTILE_SECRET_KEY|DIGEST_SECRET|DATABASE_URL|PROVISIONING_DATABASE/,
      );
    }
  });
});
