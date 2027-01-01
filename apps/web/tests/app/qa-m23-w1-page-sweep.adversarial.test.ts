import { OrganizationDirectoryError } from "@lemnaria/persistence";
import type { OrganizationDirectory } from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nRequestConfig } from "@/i18n/request";
import type { AppLocale } from "@/i18n/routing";
import { OrganizationSuspendedError } from "@/lib/server/organization/request-organization";
import roMessages from "@/messages/ro.json";

import {
  ACME_HOST,
  SUSPENDED_HOST,
  directoryWithFallback,
  directoryWithoutFallback,
} from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import { ALLOWLIST } from "./organization-census-allowlist";

/**
 * M23 W1 QA round 4. Every `page.tsx` under `src/app`, its default export called directly the way Next calls it, on the
 * host of a suspended organization, on a host nobody mapped (no fallback), and on a directory that answers a row it
 * cannot read. No layout is in play (a layout protects no page), so a page whose function RETURNS on one of these hosts
 * is a page whose body would be sent: the oracle is that the function itself rejects, with the exact refusal.
 *
 * A page that cannot be driven here (it needs something this file does not stand in for) is named in `UNDRIVEN` with
 * the reason, never skipped silently, and the mapped-host control proves the harness is not what refuses the others.
 * `getTranslations` is played by the request config, which is what next-intl's own `getTranslations` awaits
 * (`getConfig(locale)`, read in next-intl 4.14.2, react-server/getTranslations.js).
 */

vi.mock("next/root-params", () => ({ locale: vi.fn(() => "ro") }));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () =>
    Promise.resolve({
      get: () => undefined,
      getAll: () => [],
      has: () => false,
    }),
}));
vi.mock("@/account/profile/email-change-enabled", () => ({
  EMAIL_CHANGE_ENABLED: true,
}));
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("next-intl/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next-intl/server")>()),
  getTranslations: async (options: { locale?: AppLocale } | string) => {
    const locale =
      typeof options === "string" ? "ro" : (options.locale ?? "ro");
    await createI18nRequestConfig(locale);
    return createTranslator({ locale, messages: roMessages });
  },
}));
vi.mock("@/lib/server/translations/effective-messages", async (original) => ({
  ...(await original<
    typeof import("@/lib/server/translations/effective-messages")
  >()),
  loadEffectiveMessagesForRequest: () => Promise.resolve(roMessages),
}));

interface PageModule {
  readonly default: (props: unknown) => unknown;
}

const PAGE_LOADERS = import.meta.glob<PageModule>("../../src/app/**/page.tsx");

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const UNMAPPED_HOST = "nobody-mapped-this.example";

const PARAMS = {
  locale: "ro",
  id: "1",
  token: "AbCdEfGh1234",
  accessoryId: "1",
  ruleId: "1",
  tierId: "1",
  versionId: "1",
  unmatched: [],
};
const PAGE_PROPS = {
  params: Promise.resolve(PARAMS),
  searchParams: Promise.resolve({}),
};

/** `src/app`-relative path of each page, as the allowlist spells it. */
function pathOf(globKey: string): string {
  return globKey.replace("../../src/app/", "");
}

const ALLOWLISTED_PATHS = new Set(ALLOWLIST.map((entry) => entry.path));

const PAGES = Object.entries(PAGE_LOADERS)
  .map(([key, load]) => ({ path: pathOf(key), load }))
  .filter(({ path }) => !ALLOWLISTED_PATHS.has(path))
  .sort((left, right) => left.path.localeCompare(right.path));

/** Pages this file cannot drive, with why. Empty means every page that is not allowlisted was driven. */
const UNDRIVEN: Readonly<Record<string, string>> = {};

/**
 * The pages whose gate (`readSignedInPage`, `readStaffPage`) returns its own `unavailable` notice for a failure of the
 * organization that is neither a suspension nor a `404` (a row the directory cannot read, a host source that names no
 * source). Ruled acceptable: the notice is a refusal, a fixed screen that takes the locale and holds nothing of any
 * organization. They end for a suspended or an unmapped host like every other page. The sweep allows that notice and only
 * that, so any other page that returns is red.
 */
const NOTICE_PAGE =
  /^\[locale\]\/(staff\/|account\/(credits|export|kitchens|password|profile|test-payment)\/page\.tsx$)/;

/** A manufacturer has no payment page, and nobody has one while payments are off: on a mapped host these are a `404`. */
const PAYMENT_PAGE = /^\[locale\]\/account\/(credits|test-payment)\/page\.tsx$/;

function directoryFailingWith(failure: OrganizationDirectoryError) {
  return {
    resolveHost: () => Promise.reject(failure),
    listOrganizations: () => Promise.reject(failure),
  } as unknown as OrganizationDirectory;
}

async function outcomeOf(
  { load }: (typeof PAGES)[number],
  props = PAGE_PROPS,
): Promise<{ returned: unknown } | { thrown: unknown }> {
  const module = await load();
  try {
    return { returned: await module.default(props) };
  } catch (thrown) {
    return { thrown };
  }
}

beforeEach(() => {
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the pages the sweep enumerates", () => {
  it("finds the pages on disk, so an empty glob cannot make the sweep pass", () => {
    expect(PAGES.length).toBeGreaterThanOrEqual(35);
    expect(Object.keys(PAGE_LOADERS)).toContain(
      "../../src/app/[locale]/account/login/page.tsx",
    );
  });

  it("names every undriven page that really is a page, none that is gone", () => {
    const known = new Set(PAGES.map(({ path }) => path));
    expect(Object.keys(UNDRIVEN).filter((path) => !known.has(path))).toEqual(
      [],
    );
  });
});

describe.each(PAGES.filter(({ path }) => !(path in UNDRIVEN)))(
  "$path",
  (page) => {
    it("returns or fails on a mapped host, and not with a refusal of the organization (the control)", async () => {
      useOrganizationDirectory(directoryWithFallback());
      serveRequestsFrom(ACME_HOST);

      const outcome = await outcomeOf(page);

      if (PAYMENT_PAGE.test(page.path)) {
        expect(outcome).toMatchObject({ thrown: { digest: NOT_FOUND_DIGEST } });
      } else if ("thrown" in outcome) {
        expect(outcome.thrown).not.toBeInstanceOf(OrganizationSuspendedError);
        expect(outcome.thrown).not.toMatchObject({ digest: NOT_FOUND_DIGEST });
        expect(outcome.thrown).not.toBeInstanceOf(OrganizationDirectoryError);
      }
    });

    it("rejects with OrganizationSuspendedError on a suspended organization's host", async () => {
      useOrganizationDirectory(directoryWithFallback());
      serveRequestsFrom(SUSPENDED_HOST);

      const outcome = await outcomeOf(page);

      expect(outcome).toEqual({
        thrown: expect.any(OrganizationSuspendedError) as unknown,
      });
    });

    it("rejects with the framework's 404 on a host nobody mapped, with no fallback", async () => {
      useOrganizationDirectory(directoryWithoutFallback());
      serveRequestsFrom(UNMAPPED_HOST);

      const outcome = await outcomeOf(page);

      expect(outcome).toEqual({
        thrown: expect.objectContaining({
          digest: NOT_FOUND_DIGEST,
        }) as unknown,
      });
    });

    it("rejects with the directory's own error for a row it cannot read, or draws its unavailable notice and nothing else", async () => {
      const failure = new OrganizationDirectoryError("unexpected-answer");
      useOrganizationDirectory(directoryFailingWith(failure));
      serveRequestsFrom(ACME_HOST);

      const outcome = await outcomeOf(page);

      expectRefusalOrNotice(page.path, outcome, failure);
    });

    it("rejects with the host source's own error when it names no source, or draws its unavailable notice and nothing else", async () => {
      useOrganizationDirectory(directoryWithFallback());
      serveRequestsFrom(ACME_HOST);
      vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-source");

      const outcome = await outcomeOf(page);

      expectRefusalOrNotice(page.path, outcome, {
        name: "HostSourceMisconfiguredError",
      });
    });
  },
);

describe("a share link whose token is malformed", () => {
  const SHARE_PAGE = PAGES.find(
    ({ path }) => path === "[locale]/s/[token]/page.tsx",
  );

  function sharePage(): (typeof PAGES)[number] {
    if (SHARE_PAGE === undefined) throw new Error("the share page is gone");
    return SHARE_PAGE;
  }
  const MALFORMED = {
    params: Promise.resolve({ ...PARAMS, token: "abc" }),
    searchParams: Promise.resolve({}),
  };

  it("is a page the sweep found", () => {
    expect(SHARE_PAGE).toBeDefined();
  });

  it("rejects with OrganizationSuspendedError on a suspended organization's host, as every other page does", async () => {
    useOrganizationDirectory(directoryWithFallback());
    serveRequestsFrom(SUSPENDED_HOST);

    const outcome = await outcomeOf(sharePage(), MALFORMED);

    expect(outcome).toEqual({
      thrown: expect.any(OrganizationSuspendedError) as unknown,
    });
  });

  it("rejects with the framework's 404 on a host nobody mapped, with no fallback", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom(UNMAPPED_HOST);

    const outcome = await outcomeOf(sharePage(), MALFORMED);

    expect(outcome).toEqual({
      thrown: expect.objectContaining({ digest: NOT_FOUND_DIGEST }) as unknown,
    });
  });

  it("rejects with the directory's own error for a row it cannot read", async () => {
    const failure = new OrganizationDirectoryError("unexpected-answer");
    useOrganizationDirectory(directoryFailingWith(failure));
    serveRequestsFrom(ACME_HOST);

    const outcome = await outcomeOf(sharePage(), MALFORMED);

    expect(outcome).toEqual({ thrown: failure });
  });
});

describe("the notice pages", () => {
  it("are exactly the pages that return a notice for a row the directory cannot read, none more", async () => {
    const failure = new OrganizationDirectoryError("unexpected-answer");
    useOrganizationDirectory(directoryFailingWith(failure));
    serveRequestsFrom(ACME_HOST);

    const returning: string[] = [];
    for (const page of PAGES) {
      const outcome = await outcomeOf(page);
      if ("returned" in outcome) returning.push(page.path);
    }

    expect(returning).toEqual(
      PAGES.map(({ path }) => path).filter((path) => NOTICE_PAGE.test(path)),
    );
  });
});

function expectRefusalOrNotice(
  path: string,
  outcome: { returned: unknown } | { thrown: unknown },
  refusal: unknown,
): void {
  if ("thrown" in outcome) {
    if (refusal instanceof Error) expect(outcome.thrown).toBe(refusal);
    else expect(outcome.thrown).toMatchObject(refusal as object);
    return;
  }
  expect(NOTICE_PAGE.test(path), `${path} returned instead of ending`).toBe(
    true,
  );
  const element = outcome.returned as {
    type: { name: string };
    props: Record<string, unknown>;
  };
  expect(element.type.name).toMatch(/UnavailableScreen$/);
  expect(Object.keys(element.props)).toEqual(["locale"]);
}

describe("the allowlisted pages that are pages of the locale area", () => {
  const ALWAYS_NOT_FOUND = Object.entries(PAGE_LOADERS)
    .map(([key, load]) => ({ path: pathOf(key), load }))
    .filter(({ path }) => ALLOWLISTED_PATHS.has(path))
    .filter(({ path }) => path.startsWith("[locale]/"));

  it("are the two catch-all pages, and no other", () => {
    expect(ALWAYS_NOT_FOUND.map(({ path }) => path).sort()).toEqual([
      "[locale]/[...unmatched]/page.tsx",
      "[locale]/account/[[...unmatched]]/page.tsx",
    ]);
  });

  it.each([
    ["a mapped host", () => directoryWithFallback(), ACME_HOST],
    ["a suspended host", () => directoryWithFallback(), SUSPENDED_HOST],
    ["a host nobody mapped", () => directoryWithoutFallback(), UNMAPPED_HOST],
    [
      "a directory that cannot read a row",
      () =>
        directoryFailingWith(
          new OrganizationDirectoryError("unexpected-answer"),
        ),
      ACME_HOST,
    ],
  ])(
    "answer the framework's 404 and render nothing on %s",
    async (_what, directory, host) => {
      useOrganizationDirectory(directory());
      serveRequestsFrom(host);

      for (const page of ALWAYS_NOT_FOUND) {
        const outcome = await outcomeOf(page);

        expect(outcome, page.path).toEqual({
          thrown: expect.objectContaining({
            digest: NOT_FOUND_DIGEST,
          }) as unknown,
        });
      }
    },
  );
});
