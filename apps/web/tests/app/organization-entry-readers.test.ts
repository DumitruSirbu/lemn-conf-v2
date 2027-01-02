import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nRequestConfig } from "@/i18n/request";
import { readOrganizationOrRefuse } from "@/lib/server/organization/read-organization-or-refuse";
import {
  requireOrganizationOrOutage,
  resolveRequestOrganizationOrOutage,
} from "@/lib/server/organization/require-organization-or-outage";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import {
  readDesignRouteOrganization,
  readPresetRouteOrganization,
} from "@/lib/server/design-route-organization";
import { readSignedInPage } from "@/lib/server/account/signed-in-page";
import { readProfilePage } from "@/lib/server/account/profile-page";
import { readStaffPage } from "@/lib/server/staff/staff-page";
import {
  admitPaymentPage,
  admitPaymentRoute,
} from "@/lib/server/payments/payment-surface";
import { resumeVisitorRoute } from "@/lib/server/visitor-resume";
import { withActivePriceBook } from "@/lib/server/with-active-price-book";
import { readCatalogPage } from "@/app/[locale]/staff/catalog/_lib/read-catalog-page";
import { renderCatalogPage } from "@/app/[locale]/staff/catalog/_lib/render-catalog-page";

import {
  ACME_HOST,
  countingDirectory,
  directoryWithoutFallback,
} from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import { ENTRY_READERS } from "./organization-census-allowlist";

/**
 * M23 W1 S5: each named entry reader of the census has its own test that it asks for the organization. A grep for the
 * reader's name in the tests proves nothing (many of them mock the reader), so each reader is called for real, under a
 * counting directory, twice:
 * - on a host a directory maps: the directory was asked for that host;
 * - on a host nobody mapped, with no fallback: the framework's 404 comes out, whatever the reader does with other failures.
 * `i18n/request.ts` is driven the same way, because the census counts a file that loads messages as resolving through it.
 * No ask count is asserted, so the proof holds whether or not the resolver keeps an answer between asks.
 */

vi.mock("next/root-params", () => ({ locale: vi.fn(() => "ro") }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () =>
    Promise.resolve({
      get: () => undefined,
      getAll: () => [],
      has: () => false,
    }),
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
vi.mock("@/lib/server/translations/effective-messages", async (original) => ({
  ...(await original<
    typeof import("@/lib/server/translations/effective-messages")
  >()),
  loadEffectiveMessagesForRequest: () => Promise.resolve({}),
}));

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const UNMAPPED_HOST = "nobody-mapped-this.example";
const LOCALE = "ro";

const refused = () => new NextResponse(null, { status: 503 });
const resumeRequest = (host: string) =>
  new NextRequest(`https://${host}/ro`, { headers: { host } });

/** Every `driven` reader of the census, by name, called the way its callers call it. */
const DRIVERS: Readonly<Record<string, () => Promise<unknown>>> = {
  resolveRequestOrganization: () => resolveRequestOrganization(),
  requireOrganizationOrOutage: () => requireOrganizationOrOutage(),
  resolveRequestOrganizationOrOutage: () =>
    resolveRequestOrganizationOrOutage(),
  readOrganizationOrRefuse: () =>
    readOrganizationOrRefuse({ report: () => undefined, unavailable: refused }),
  readRouteOrganization: () => readRouteOrganization("login"),
  readDesignRouteOrganization: () => readDesignRouteOrganization("load"),
  readPresetRouteOrganization: () =>
    readPresetRouteOrganization("preset-list", refused),
  admitPaymentRoute: () => admitPaymentRoute(),
  admitPaymentPage: () => admitPaymentPage(),
  resumeVisitorRoute: () =>
    resumeVisitorRoute(resumeRequest(currentHost()), {
      params: Promise.resolve({ locale: LOCALE }),
    }),
  readSignedInPage: () =>
    readSignedInPage({ locale: LOCALE, capability: "account.manage.own" }),
  readProfilePage: () => readProfilePage(LOCALE),
  readStaffPage: () => readStaffPage({ locale: LOCALE, page: "kitchens" }),
  readCatalogPage: () => readCatalogPage({ locale: LOCALE, page: "cabinets" }),
  renderCatalogPage: () =>
    renderCatalogPage({
      locale: LOCALE,
      page: "cabinets",
      signedIn: () => Promise.resolve(null),
    }),
  withActivePriceBook: () => withActivePriceBook(null),
};

let hostOfThisCase = ACME_HOST;
const currentHost = () => hostOfThisCase;

interface Run {
  readonly askedHosts: readonly string[];
  readonly thrownDigest: string | undefined;
}

async function runUnder(
  host: string,
  call: () => Promise<unknown>,
): Promise<Run> {
  hostOfThisCase = host;
  const directory = countingDirectory(directoryWithoutFallback());
  useOrganizationDirectory(directory);
  serveRequestsFrom(host);
  try {
    await call();
    return { askedHosts: directory.askedHosts, thrownDigest: undefined };
  } catch (thrown) {
    const digest = (thrown as { digest?: unknown } | null)?.digest;
    return {
      askedHosts: directory.askedHosts,
      thrownDigest: typeof digest === "string" ? digest : "other",
    };
  }
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the named entry readers of the census", () => {
  it("has a driver for every reader marked driven, and for no other", () => {
    const driven = ENTRY_READERS.filter((r) => r.proof === "driven").map(
      (r) => r.name,
    );

    expect(Object.keys(DRIVERS).sort()).toEqual(driven.sort());
  });

  it.each(Object.entries(DRIVERS))(
    "%s asks the directory for the request's host",
    async (_name, call) => {
      const run = await runUnder(ACME_HOST, call);

      expect(run.askedHosts).toContain(ACME_HOST);
    },
  );

  it.each(Object.entries(DRIVERS))(
    "%s lets the framework's 404 out for a host nobody mapped",
    async (_name, call) => {
      const run = await runUnder(UNMAPPED_HOST, call);

      expect(run.askedHosts).toContain(UNMAPPED_HOST);
      expect(run.thrownDigest).toBe(NOT_FOUND_DIGEST);
    },
  );
});

describe("i18n/request.ts, through which a page that loads its messages resolves (class 2, O17)", () => {
  it("asks the directory for the request's host", async () => {
    const run = await runUnder(ACME_HOST, () =>
      createI18nRequestConfig(LOCALE),
    );

    expect(run.askedHosts).toContain(ACME_HOST);
    expect(run.thrownDigest).toBeUndefined();
  });

  it("ends in the framework's 404 for a host nobody mapped, with no fallback", async () => {
    const run = await runUnder(UNMAPPED_HOST, () =>
      createI18nRequestConfig(LOCALE),
    );

    expect(run.thrownDigest).toBe(NOT_FOUND_DIGEST);
  });
});
