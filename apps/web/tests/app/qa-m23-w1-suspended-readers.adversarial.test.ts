import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createI18nRequestConfig } from "@/i18n/request";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { readProfilePage } from "@/lib/server/account/profile-page";
import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";
import { readSignedInPage } from "@/lib/server/account/signed-in-page";
import {
  readDesignRouteOrganization,
  readPresetRouteOrganization,
} from "@/lib/server/design-route-organization";
import {
  admitPaymentPage,
  admitPaymentRoute,
} from "@/lib/server/payments/payment-surface";
import { absorbStoreFailure } from "@/lib/server/price-dashboard/admitted-failure";
import { readOrganizationOrRefuse } from "@/lib/server/organization/read-organization-or-refuse";
import {
  OrganizationSuspendedError,
  resolveRequestOrganization,
} from "@/lib/server/organization/request-organization";
import {
  requireOrganizationOrOutage,
  resolveRequestOrganizationOrOutage,
} from "@/lib/server/organization/require-organization-or-outage";
import { readStaffPage } from "@/lib/server/staff/staff-page";
import { resumeVisitorRoute } from "@/lib/server/visitor-resume";
import { withActivePriceBook } from "@/lib/server/with-active-price-book";
import { readCatalogPage } from "@/app/[locale]/staff/catalog/_lib/read-catalog-page";
import { renderCatalogPage } from "@/app/[locale]/staff/catalog/_lib/render-catalog-page";

import {
  ACME_HOST,
  SUSPENDED_HOST,
  countingDirectory,
  directoryWithFallback,
  directoryWithoutFallback,
} from "../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";
import { ENTRY_READERS } from "./organization-census-allowlist";

/**
 * M23 W1 S3, adversarial QA (part B): every `driven` entry reader of the census, and the request config that stands for
 * the pages that load messages, called for real on the host of a SUSPENDED organization, in a directory that also holds
 * a fallback. `organization-entry-readers.test.ts` drives them on a mapped host and on an unmapped one and never on a
 * suspended one. The pages are driven whole by `organization-census-text-pages.test.ts` (the text-only pages) and
 * `qa-m23-w1-page-sweep.adversarial.test.ts` (every page); this file is where a page reader that swallows the
 * suspension (an "unavailable" screen, a login redirect, a line) is seen by name.
 *
 * Plan section 4's consumer table is the oracle: a page reader throws `OrganizationSuspendedError`; a route reader
 * returns its own `503` and writes no line; the resume route redirects to the room and keeps the cookie. Nothing writes
 * to the console, and nothing asks about a host other than the suspended one (the fallback is never consulted).
 */

vi.mock("next/root-params", () => ({ locale: vi.fn(() => "ro") }));
const requestCookies = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers()),
  cookies: () =>
    Promise.resolve({
      get: (name: string) => {
        const value = requestCookies.get(name);
        return value === undefined ? undefined : { name, value };
      },
      getAll: () =>
        [...requestCookies].map(([name, value]) => ({ name, value })),
      has: (name: string) => requestCookies.has(name),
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

const LOCALE = "ro";
const unavailable = () => new NextResponse(null, { status: 503 });

/** A page reader's refusal is the throw; a route reader's is the answer it returns. */
const PAGE_READERS: Readonly<Record<string, () => Promise<unknown>>> = {
  resolveRequestOrganization: () => resolveRequestOrganization(),
  requireOrganizationOrOutage: () => requireOrganizationOrOutage(),
  resolveRequestOrganizationOrOutage: () =>
    resolveRequestOrganizationOrOutage(),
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
  admitPaymentPage: () => admitPaymentPage(),
  "createI18nRequestConfig (every page that loads messages)": () =>
    createI18nRequestConfig(LOCALE),
};

const ROUTE_READERS: Readonly<Record<string, () => Promise<unknown>>> = {
  readOrganizationOrRefuse: () =>
    readOrganizationOrRefuse({
      report: () => {
        throw new Error("a suspended organization must not be reported");
      },
      unavailable,
    }),
  readRouteOrganization: () => readRouteOrganization("login"),
  readDesignRouteOrganization: () => readDesignRouteOrganization("load"),
  readPresetRouteOrganization: () =>
    readPresetRouteOrganization("preset-list", unavailable),
  // The payment gate names its refusal `unavailable`.
  admitPaymentRoute: async () => {
    const admission = await admitPaymentRoute();
    return admission.kind === "unavailable"
      ? { ...admission, kind: "refused" }
      : admission;
  },
};

let consoleLines: unknown[][];
let directory: ReturnType<typeof countingDirectory>;

beforeEach(() => {
  requestCookies.clear();
  consoleLines = [];
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      consoleLines.push([method, ...args]);
    });
  }
  directory = countingDirectory(directoryWithFallback());
  useOrganizationDirectory(directory);
  serveRequestsFrom(SUSPENDED_HOST);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the readers of the census name every driven reader, so none escapes this file", () => {
  it("covers each reader the census marks driven, exactly once, except the resume route (own describe below)", () => {
    const driven = ENTRY_READERS.filter((reader) => reader.proof === "driven")
      .map((reader) => reader.name)
      .filter((name) => name !== "resumeVisitorRoute");

    const covered = [
      ...Object.keys(PAGE_READERS),
      ...Object.keys(ROUTE_READERS),
    ].filter((name) => !name.startsWith("createI18nRequestConfig"));

    expect(covered.sort()).toEqual([...driven].sort());
  });
});

describe("a page reader on a suspended host", () => {
  it.each(Object.entries(PAGE_READERS))(
    "%s throws OrganizationSuspendedError, writes no line, and never asks about the fallback's host",
    async (_name, call) => {
      const outcome: unknown = await call().then(
        (value) => ({ returned: value }),
        (thrown: unknown) => thrown,
      );

      expect(outcome).toBeInstanceOf(OrganizationSuspendedError);
      expect(consoleLines).toEqual([]);
      expect(
        directory.askedHosts.filter((host) => host !== SUSPENDED_HOST),
      ).toEqual([]);
    },
  );

  it.each(Object.entries(PAGE_READERS))(
    "%s is not suspended on a mapped active host (the control)",
    async (_name, call) => {
      serveRequestsFrom(ACME_HOST);

      const outcome: unknown = await call().then(
        (value) => ({ returned: value }),
        (thrown: unknown) => thrown,
      );

      expect(outcome).not.toBeInstanceOf(OrganizationSuspendedError);
    },
  );

  it("is not turned into an unavailable screen by a stale session cookie either: the error holds no host, slug or id", async () => {
    requestCookies.set(SESSION_COOKIE_NAME, "a-session-nobody-holds");

    const thrown: unknown = await readSignedInPage({
      locale: LOCALE,
      capability: "account.manage.own",
    }).catch((failure: unknown) => failure);

    expect(thrown).toBeInstanceOf(OrganizationSuspendedError);
    const text = JSON.stringify({
      name: (thrown as Error).name,
      message: (thrown as Error).message,
      own: Object.entries(thrown as object),
    });
    expect(text).not.toMatch(/suspended\.example|"id"|slug|organization 5/i);
  });
});

describe("a page reader on a host nobody mapped, with no fallback", () => {
  it.each(Object.entries(PAGE_READERS))(
    "%s ends in the framework's 404, writes no line",
    async (_name, call) => {
      useOrganizationDirectory(countingDirectory(directoryWithoutFallback()));
      serveRequestsFrom("nobody-mapped-this.example");

      const outcome: unknown = await call().then(
        (value) => ({ returned: value }),
        (thrown: unknown) => thrown,
      );

      expect(outcome).toMatchObject({ digest: "NEXT_HTTP_ERROR_FALLBACK;404" });
      expect(consoleLines).toEqual([]);
    },
  );
});

describe("a route reader on a suspended host", () => {
  it.each(Object.entries(ROUTE_READERS))(
    "%s refuses with the route's own 503, writes no line, and never asks about the fallback's host",
    async (_name, call) => {
      const outcome = (await call()) as {
        kind: string;
        response?: NextResponse;
      };

      expect(outcome.kind).toBe("refused");
      expect(outcome.response?.status).toBe(503);
      expect(consoleLines).toEqual([]);
      expect(
        directory.askedHosts.filter((host) => host !== SUSPENDED_HOST),
      ).toEqual([]);
    },
  );
});

describe("only the real suspension is told from an outage", () => {
  it("reports a directory failure that merely carries the suspended error's name, and answers the route's 503", async () => {
    const lookalike = Object.assign(new Error("the directory is down"), {
      name: "OrganizationSuspendedError",
    });
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(lookalike),
      listOrganizations: () => Promise.reject(lookalike),
    });
    const report = vi.fn();

    const outcome = await readOrganizationOrRefuse({ report, unavailable });

    expect(outcome.kind).toBe("refused");
    expect(report).toHaveBeenCalledTimes(1);
  });
});

describe("the visitor resume route on a suspended host (the documented redirect)", () => {
  it("redirects to the room, answers no 503, writes no line, and does not touch the visitor cookie", async () => {
    const request = new NextRequest(`https://${SUSPENDED_HOST}/ro`, {
      headers: {
        host: SUSPENDED_HOST,
        cookie: "lemnaria_visitor=abcdefghijklmnopqrstuv",
      },
    });

    const response = await resumeVisitorRoute(request, {
      params: Promise.resolve({ locale: LOCALE }),
    });

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/ro/configurator/room");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(consoleLines).toEqual([]);
  });
});

describe("the suspension is not swallowed by the absorbing helpers", () => {
  it("rethrows the suspended error out of absorbStoreFailure instead of absorbing it as a store failure", async () => {
    await expect(
      absorbStoreFailure(new OrganizationSuspendedError()),
    ).rejects.toBeInstanceOf(OrganizationSuspendedError);
    expect(consoleLines).toEqual([]);
  });
});
