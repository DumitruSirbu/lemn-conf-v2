import { OrganizationDirectoryError } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HOST_DIRECTORY_SNAPSHOT_KEY } from "@/lib/server/organization/snapshot-organization-directory";
import roMessages from "@/messages/ro.json";
import { PLATFORM_NAME } from "@/signup/platform-name";

import { shopCatalogueOf } from "../../../support/catalogues";

// The real instance, not the test world's fake directory: the persistence package's own `NeonOrganizationDirectory`
// refuses a missing or malformed DATABASE_URL, and every caller of the directory must meet that as the directory's
// `misconfigured` failure and fail closed. Each caller kind is shown below: the proxy, the request config, the request's
// organization (what every route calls), and every cron that lists organizations.
vi.unmock("@/lib/server/organization/organization-directory-instance");
vi.unmock("@/lib/server/organization/request-organization");

const world = vi.hoisted(() => ({
  executorsOpened: [] as unknown[],
  blobWrites: [] as string[],
}));

vi.mock("next/root-params", () => ({ locale: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: () => Promise.resolve(new Headers({ host: "lemnaria.test" })),
}));
vi.mock("@vercel/blob", () => ({
  put: (pathname: string) => {
    world.blobWrites.push(pathname);
    return Promise.resolve({});
  },
  list: () => Promise.resolve({ blobs: [] }),
  del: () => Promise.resolve(),
}));
vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lemnaria/persistence")>()),
  openScopedExecutor: (organization: unknown) => {
    world.executorsOpened.push(organization);
    throw new Error("no organization may be run for");
  },
  openJobScopedExecutor: (organization: unknown) => {
    world.executorsOpened.push(organization);
    throw new Error("no organization may be run for");
  },
}));

const SECRET_PASSWORD = "SECRET-PASSWORD-5f3a";
const CRON_SECRET = "cron-secret-for-the-misconfigured-directory-9c1d";
const MALFORMED_VALUE = `postgres://someone:${SECRET_PASSWORD}@%ZZ-host/lemn`;

const MISCONFIGURATIONS: readonly [string, string | undefined][] = [
  ["missing", undefined],
  ["empty", ""],
  ["malformed", MALFORMED_VALUE],
];

function everythingWritten(...spies: { mock: { calls: unknown[] } }[]): string {
  return JSON.stringify(spies.map((spy) => spy.mock.calls));
}

let errorLines: ReturnType<typeof vi.spyOn>;
let warnLines: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.resetModules();
  // The real instance reads and fills the process-wide snapshot slot; no earlier file's snapshot may answer for it.
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  world.executorsOpened.length = 0;
  world.blobWrites.length = 0;
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  errorLines = vi.spyOn(console, "error").mockImplementation(() => undefined);
  warnLines = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(MISCONFIGURATIONS)(
  "with DATABASE_URL %s",
  (_state, databaseUrl) => {
    beforeEach(() => {
      vi.stubEnv("DATABASE_URL", databaseUrl);
    });

    it("hands every caller the directory's misconfigured failure, which names the variable and never its value", async () => {
      const { getOrganizationDirectory } = await import(
        "@/lib/server/organization/organization-directory-instance"
      );

      const failure = (() => {
        try {
          getOrganizationDirectory();
        } catch (thrown) {
          return thrown;
        }
        return undefined;
      })();

      expect(failure).toBeInstanceOf(OrganizationDirectoryError);
      expect((failure as OrganizationDirectoryError).failure).toBe(
        "misconfigured",
      );
      expect((failure as OrganizationDirectoryError).message).toContain(
        "DATABASE_URL",
      );
      expect(JSON.stringify(failure)).not.toContain(SECRET_PASSWORD);
      expect(String((failure as Error).stack)).not.toContain(SECRET_PASSWORD);
    });

    describe("the request config (i18n/request.ts), the one caller that falls back", () => {
      it("serves the deploy's files under the platform's name and writes one line whose cause is the misconfiguration, under the unresolved organization", async () => {
        const { createI18nRequestConfig } = await import("@/i18n/request");

        const config = await createI18nRequestConfig("ro");

        expect(config.messages).toEqual({
          ...shopCatalogueOf(roMessages),
          brand: PLATFORM_NAME,
        });
        expect(errorLines.mock.calls).toEqual([
          [
            "[translations]",
            {
              event: "translations-fell-back-to-files",
              cause: "misconfigured",
              organizationId: "unresolved",
            },
          ],
        ]);
        expect(everythingWritten(errorLines, warnLines)).not.toContain(
          SECRET_PASSWORD,
        );
      });
    });

    describe("the request's organization (what a route or a page asks), which fails closed", () => {
      it("throws the failure: it is no organization, no 404 and no fallback organization", async () => {
        const { organizationOfHeaders } = await import(
          "@/lib/server/organization/request-organization"
        );

        const failure = await organizationOfHeaders(
          new Headers({ host: "lemnaria.test" }),
        ).then(
          () => undefined,
          (thrown: unknown) => thrown,
        );

        expect(failure).toBeInstanceOf(OrganizationDirectoryError);
        expect((failure as OrganizationDirectoryError).failure).toBe(
          "misconfigured",
        );
      });
    });

    describe("the proxy, which names no organization when the directory cannot answer", () => {
      it("passes the request on with no organization forwarded, announces one line by the failure's name, and leaves the route to fail", async () => {
        vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
        const { proxy } = await import("@/proxy");
        const request = new NextRequest(
          new URL("/api/anything", "https://lemnaria.test"),
          {
            headers: {
              host: "lemnaria.test",
              "x-lemnaria-organization": "4",
            },
          },
        );

        const answer = await proxy(request);

        expect(answer.status).toBe(200);
        expect(
          (answer.headers.get("x-middleware-override-headers") ?? "")
            .split(",")
            .filter((name) => name.startsWith("x-lemnaria-organization")),
        ).toEqual([]);
        expect(warnLines.mock.calls).toEqual([
          [
            "[organization]",
            expect.objectContaining({
              errorName: "OrganizationDirectoryMisconfiguredError",
            }),
          ],
        ]);
        expect(everythingWritten(errorLines, warnLines)).not.toContain(
          SECRET_PASSWORD,
        );
      });
    });

    describe("every cron that lists the organizations, which runs for none of them", () => {
      interface CronRoute {
        readonly GET: (request: NextRequest) => Promise<Response>;
      }
      type LineObject = Record<string, unknown>;
      /** What each cron writes when it cannot list its organizations: the line that says so, as an object. */
      const CRONS: readonly [
        string,
        () => Promise<CronRoute>,
        (line: LineObject) => boolean,
      ][] = [
        [
          "backup-designs",
          () => import("@/app/api/cron/backup-designs/route"),
          (line) => line.event === "designs-backup-organizations-unavailable",
        ],
        [
          "backup-presets",
          () => import("@/app/api/cron/backup-presets/route"),
          (line) => line.stage === "directory",
        ],
        [
          "backup-price-dashboard",
          () => import("@/app/api/cron/backup-price-dashboard/route"),
          (line) => line.stage === "organizations",
        ],
        [
          "prune-daily-allowance",
          () => import("@/app/api/cron/prune-daily-allowance/route"),
          (line) =>
            line.event === "daily-allowance-prune-organizations-unavailable",
        ],
        [
          "prune-rate-limits",
          () => import("@/app/api/cron/prune-rate-limits/route"),
          (line) => line.event === "rate-limit-prune-organizations-unavailable",
        ],
        [
          "staff-change-digest",
          () => import("@/app/api/cron/staff-change-digest/route"),
          (line) => line.errorCode === "DIGEST_ORGANIZATIONS_UNAVAILABLE",
        ],
      ];

      function linesWritten(): LineObject[] {
        return errorLines.mock.calls.flatMap((call: unknown[]) =>
          call.flatMap((argument) => {
            const value: unknown =
              typeof argument === "string"
                ? parsedOrUndefined(argument)
                : argument;
            return typeof value === "object" && value !== null
              ? [value as LineObject]
              : [];
          }),
        );
      }

      function parsedOrUndefined(text: string): unknown {
        try {
          return JSON.parse(text);
        } catch {
          return undefined;
        }
      }

      it.each(CRONS)(
        "%s answers 503, opens no organization's executor, writes no backup and names no value",
        async (name, importRoute) => {
          const { GET } = await importRoute();
          const request = new NextRequest(
            `https://deployment.example/api/cron/${name}`,
            { headers: { authorization: `Bearer ${CRON_SECRET}` } },
          );

          const answer = await GET(request);
          const body = await answer.text();

          expect(answer.status).toBe(503);
          expect(world.executorsOpened).toEqual([]);
          expect(world.blobWrites).toEqual([]);
          expect(body).not.toContain(SECRET_PASSWORD);
          expect(everythingWritten(errorLines, warnLines)).not.toContain(
            SECRET_PASSWORD,
          );
        },
      );

      it.each(CRONS)(
        "%s writes its listing line with the misconfigured kind and DATABASE_URL, and the line holds no value",
        async (name, importRoute, isListingLine) => {
          const { GET } = await importRoute();

          await GET(
            new NextRequest(`https://deployment.example/api/cron/${name}`, {
              headers: { authorization: `Bearer ${CRON_SECRET}` },
            }),
          );

          const listingLines = linesWritten().filter(isListingLine);
          expect(listingLines).toHaveLength(1);
          expect(listingLines[0]).toMatchObject({
            directoryFailure: "misconfigured",
            variable: "DATABASE_URL",
          });
          expect(JSON.stringify(listingLines)).not.toContain(SECRET_PASSWORD);
        },
      );
    });
  },
);
