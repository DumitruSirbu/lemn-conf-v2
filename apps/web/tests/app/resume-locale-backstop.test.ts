import { OrganizationDirectoryError } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACME,
  ACME_HOST,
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

/**
 * M23 W2 S4 (D4, D6): `/{locale}` and `/{locale}/configurator/configure` are route handlers, which skip layouts, so the
 * layout's backstop is repeated in the handler they share: a locale the organization does not offer, with its settings
 * read, is the framework's `404` and never a redirect. Next turns the thrown `notFound()` into an empty 404
 * (`app-route/module.js`, `isHTTPAccessFallbackError`). Settings that cannot be read enforce nothing.
 */
const VISITOR_COOKIE_NAME = "__Host-lemnaria_visitor";
const WELL_FORMED_VALUE = "Ab0_-".repeat(8) + "xyz";
const REDIRECT_STATUS = 307;
const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };

const repository = vi.hoisted(() => ({ resumeCalls: 0 }));
vi.mock("@/lib/server/repository", () => ({
  getRepository: () => ({
    resume: () => {
      repository.resumeCalls += 1;
      return Promise.resolve({ kind: "found", id: "abc" });
    },
  }),
}));

const ROUTES = {
  "/{l}": await import("../../src/app/[locale]/route"),
  "/{l}/configurator/configure": await import(
    "../../src/app/[locale]/configurator/configure/route"
  ),
} as const;

afterEach(() => {
  vi.restoreAllMocks();
  repository.resumeCalls = 0;
});

function requestCarryingACookie(locale: string): NextRequest {
  return new NextRequest(`https://lemnaria.test/${locale}`, {
    headers: { cookie: `${VISITOR_COOKIE_NAME}=${WELL_FORMED_VALUE}` },
  });
}

function paramsOf(locale: string) {
  return { params: Promise.resolve({ locale }) };
}

function offering(locales: readonly string[], defaultLocale: string): void {
  seedSettings(ACME.id, { ...LEMNARIA_SETTINGS, locales, defaultLocale });
  serveRequestsFrom(ACME_HOST);
}

describe.each(Object.entries(ROUTES))("%s", (_name, { GET }) => {
  it("answers the framework's 404 for a locale the organization does not offer, and asks no repository and sets no cookie", async () => {
    offering(["ru"], "ru");

    await expect(
      GET(requestCarryingACookie("ro"), paramsOf("ro")),
    ).rejects.toMatchObject(NOT_FOUND);

    expect(repository.resumeCalls).toBe(0);
  });

  it("resumes in the locale the organization does offer, with a redirect (the control)", async () => {
    offering(["ru"], "ru");

    const answer = await GET(requestCarryingACookie("ru"), paramsOf("ru"));

    expect(answer.status).toBe(REDIRECT_STATUS);
    expect(answer.headers.get("location")).toBe("/ru/d/abc");
  });

  it("serves every locale of an organization that offers both", async () => {
    offering(["ro", "ru"], "ro");

    for (const locale of ["ro", "ru"]) {
      const answer = await GET(
        requestCarryingACookie(locale),
        paramsOf(locale),
      );

      expect(answer.headers.get("location"), locale).toBe(`/${locale}/d/abc`);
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
      () => {
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new Error("the database is down")),
        );
      },
    ],
    [
      "a reader that throws before it returns",
      () => {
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
      },
    ],
  ])(
    "enforces nothing when settings cannot be read, and resumes as before: %s",
    async (_case, arrange) => {
      arrange();
      serveRequestsFrom(ACME_HOST);

      const answer = await GET(requestCarryingACookie("ro"), paramsOf("ro"));

      expect(answer.status).toBe(REDIRECT_STATUS);
      expect(answer.headers.get("location")).toBe("/ro/d/abc");
    },
  );

  it("keeps W1's answers as they are: a suspended organization and a directory that cannot answer redirect to the room, unasked", async () => {
    serveRequestsFrom(SUSPENDED_HOST);
    const suspended = await GET(requestCarryingACookie("ro"), paramsOf("ro"));
    useOrganizationDirectory({
      resolveHost: () =>
        Promise.reject(new OrganizationDirectoryError("unavailable")),
      listOrganizations: () => Promise.resolve([]),
    });
    const unreachable = await GET(requestCarryingACookie("ro"), paramsOf("ro"));

    for (const answer of [suspended, unreachable]) {
      expect(answer.status).toBe(REDIRECT_STATUS);
      expect(answer.headers.get("location")).toBe("/ro/configurator/room");
    }
    expect(repository.resumeCalls).toBe(0);
  });

  it("refuses an unsupported locale before it asks anything, as it did", async () => {
    offering(["ru"], "ru");

    const answer = await GET(requestCarryingACookie("en"), paramsOf("en"));

    expect(answer.status).toBe(404);
  });
});
