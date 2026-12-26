import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as routeModule from "../../../../../src/app/api/cron/backup-price-dashboard/route";
import {
  ACME,
  BETA,
} from "../../../../lib/server/organization/directory-for-tests";
import { useOrganizationDirectory } from "../../../../support/request-world";

/**
 * Adversarial QA for the S6b route, run against the REAL backup module with only its edges replaced: the Postgres
 * row source factory (and the scoped executor it is handed) and `@vercel/blob`. The route lists two test manufacturers
 * (organizations 3 and 4); organization 2 is never listed. That is what lets a 401 be proved to open no store and make no Blob call, and
 * lets the production wiring (put options, delete of an empty list) be asserted, which the route test that mocks the
 * whole backup module cannot reach.
 */

const edges = vi.hoisted(() => ({
  openExecutor: vi.fn(),
  createRowSource: vi.fn(),
  put: vi.fn(),
  list: vi.fn(),
  del: vi.fn(),
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lemnaria/persistence")>()),
  openJobScopedExecutor: edges.openExecutor,
  createNeonPriceDashboardRowSource: edges.createRowSource,
}));
vi.mock("@vercel/blob", () => ({
  put: edges.put,
  list: edges.list,
  del: edges.del,
}));

const CRON_SECRET = "cron-secret-QA-S6B-sentinel";
const DATABASE_URL =
  "postgresql://qa_user:DB-PASSWORD-SENTINEL@db-host-sentinel.example/neondb";
const BLOB_TOKEN = "vercel_blob_rw_TOKEN-SENTINEL";
const SENTINELS = [
  CRON_SECRET,
  "DB-PASSWORD-SENTINEL",
  "db-host-sentinel",
  BLOB_TOKEN,
];
const ROUTE_URL = "https://example.test/api/cron/backup-price-dashboard";
const ORGANIZATIONS = [ACME.id, BETA.id];
const PREFIXES = ORGANIZATIONS.map(
  (id) => `backups/organizations/${String(id)}/price-dashboard/`,
);
const [ACME_PREFIX = ""] = PREFIXES;
const NOW_MS = Date.now();

function request(
  headers: Record<string, string> = {},
  method = "GET",
): NextRequest {
  return new NextRequest(ROUTE_URL, { headers, method });
}

function authorized(): NextRequest {
  return request({ authorization: `Bearer ${CRON_SECRET}` });
}

function workingRowSource() {
  return {
    fetchVersionPage: vi.fn().mockResolvedValue([]),
    fetchAvailabilityChangePage: vi.fn().mockResolvedValue([]),
    fetchAvailabilityHead: vi.fn().mockResolvedValue({ revision: "1" }),
    fetchKitchenDefaults: vi.fn().mockResolvedValue({
      revision: "1",
      defaults: {},
      saved_at: "2026-11-01T00:00:00.000Z",
      saved_by_account_id: null,
    }),
    fetchTranslationVersionPage: vi.fn().mockResolvedValue([]),
    fetchTranslationDraft: vi.fn().mockResolvedValue({
      revision: "0",
      changes: {},
      base_sequence_number: null,
      updated_at: "2026-11-01T00:00:00.000Z",
      updated_by_account_id: null,
    }),
    fetchOrganizationSettings: vi.fn().mockResolvedValue({
      locales: ["ro"],
      default_locale: "ro",
      display_name: "Acme",
      notification_address: null,
      uses_deployment_notification_address: false,
      uses_deployment_shop_phone: false,
      uses_deployment_origin: false,
    }),
    findUnauditedTranslationVersions: vi.fn().mockResolvedValue([]),
  };
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv("DATABASE_URL", DATABASE_URL);
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", BLOB_TOKEN);
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [ACME, BETA],
      domains: [],
    }),
  );
  edges.openExecutor
    .mockReset()
    .mockImplementation((organization: number) => ({ organization }));
  edges.createRowSource.mockReset().mockImplementation(workingRowSource);
  edges.put
    .mockReset()
    .mockImplementation(
      async (_pathname: string, body: ReadableStream<Uint8Array>) => {
        const reader = body.getReader();
        for (;;) {
          const { done } = await reader.read();
          if (done) return {};
        }
      },
    );
  edges.list.mockReset().mockResolvedValue({ blobs: [] });
  edges.del.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("route 401 variants open no store and make no Blob call", () => {
  it.each([
    ["no header", {}],
    ["a lowercase scheme", { authorization: `bearer ${CRON_SECRET}` }],
    [
      "an inner space in the secret",
      { authorization: `Bearer ${CRON_SECRET.replace("-", " -")}` },
    ],
    ["one character too long", { authorization: `Bearer ${CRON_SECRET}x` }],
    [
      "one character short",
      { authorization: `Bearer ${CRON_SECRET.slice(0, -1)}` },
    ],
    ["the secret with no scheme", { authorization: CRON_SECRET }],
    ["an empty bearer", { authorization: "Bearer " }],
    ["a doubled scheme", { authorization: `Bearer Bearer ${CRON_SECRET}` }],
    ["the secret in a different header", { "x-cron-secret": CRON_SECRET }],
    ["a basic scheme", { authorization: `Basic ${CRON_SECRET}` }],
  ])("answers 401 for %s", async (_label, headers) => {
    const response = await routeModule.GET(request(headers));

    expect(response.status).toBe(401);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: "Unauthorized" });
    for (const sentinel of SENTINELS) expect(text).not.toContain(sentinel);
    expect(edges.createRowSource).not.toHaveBeenCalled();
    expect(edges.put).not.toHaveBeenCalled();
    expect(edges.list).not.toHaveBeenCalled();
    expect(edges.del).not.toHaveBeenCalled();
  });

  it("answers 401 for a correct bearer when CRON_SECRET is unset, so an unconfigured project is closed", async () => {
    vi.stubEnv("CRON_SECRET", "");

    const response = await routeModule.GET(authorized());

    expect(response.status).toBe(401);
    expect(edges.createRowSource).not.toHaveBeenCalled();
    expect(edges.put).not.toHaveBeenCalled();
  });
});

describe("route exposure", () => {
  it("exports only GET and the nodejs, force-dynamic settings", () => {
    const exported = Object.keys(routeModule).sort();

    expect(exported).toEqual(["GET", "dynamic", "runtime"]);
    expect(routeModule.runtime).toBe("nodejs");
    expect(routeModule.dynamic).toBe("force-dynamic");
  });
});

interface RunBody {
  status: string;
  errorCode?: string;
  organizations: {
    organizationId: number;
    status: string;
    rowCount?: number;
    backupPathname?: string;
    deletedPathnames: string[];
    errorCode?: string;
  }[];
}

const CONSOLE_SILENCED = () =>
  vi.spyOn(console, "error").mockImplementation(() => undefined);

describe("authorized run through the production wiring", () => {
  it("writes one private, non-suffixed, multipart ndjson blob per manufacturer under its own prefix and names no token", async () => {
    const response = await routeModule.GET(authorized());

    expect(response.status).toBe(200);
    expect(edges.put).toHaveBeenCalledTimes(ORGANIZATIONS.length);
    for (const [index, prefix] of PREFIXES.entries()) {
      const [pathname, body, options] = edges.put.mock.calls[index] as [
        string,
        unknown,
        Record<string, unknown>,
      ];
      expect(pathname.startsWith(prefix)).toBe(true);
      expect(pathname.slice(prefix.length)).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z-[0-9a-f]{8}\.ndjson$/,
      );
      expect(body).toBeInstanceOf(ReadableStream);
      expect(options).toEqual({
        access: "private",
        addRandomSuffix: false,
        contentType: "application/x-ndjson",
        multipart: true,
      });
      expect(edges.list).toHaveBeenCalledWith({ prefix });
    }
  });

  it("opens each organization's executor and no other, and never organization 2", async () => {
    await routeModule.GET(authorized());

    expect(edges.openExecutor.mock.calls).toEqual(
      ORGANIZATIONS.map((id) => [id]),
    );
    expect(edges.createRowSource.mock.calls).toEqual(
      ORGANIZATIONS.map((organization) => [{ organization }]),
    );
  });

  it("never calls Blob delete with an empty list, and deletes only the organization's own expired pathnames", async () => {
    await routeModule.GET(authorized());
    expect(edges.del).not.toHaveBeenCalled();

    edges.list.mockResolvedValue({
      blobs: [
        {
          pathname: `${ACME_PREFIX}old.ndjson`,
          uploadedAt: new Date(NOW_MS - 20 * 24 * 60 * 60 * 1000),
        },
        { pathname: "backups/designs/old.ndjson", uploadedAt: new Date(0) },
        {
          pathname: "backups/price-dashboard/old.ndjson",
          uploadedAt: new Date(0),
        },
        {
          pathname: "backups/organizations/30/price-dashboard/old.ndjson",
          uploadedAt: new Date(0),
        },
      ],
    });
    const response = await routeModule.GET(authorized());

    expect(edges.del).toHaveBeenCalledTimes(1);
    expect(edges.del).toHaveBeenCalledWith([`${ACME_PREFIX}old.ndjson`]);
    const body = (await response.json()) as RunBody;
    expect(
      body.organizations.map(({ deletedPathnames }) => deletedPathnames),
    ).toEqual([[`${ACME_PREFIX}old.ndjson`], []]);
  });

  it("answers 503 with only the stable codes when every row source rejects with the connection string, and logs only the class", async () => {
    const consoleError = CONSOLE_SILENCED();
    const rowSource = workingRowSource();
    rowSource.fetchAvailabilityHead.mockRejectedValue(
      Object.assign(
        new Error(`connect ECONNREFUSED ${DATABASE_URL} with ${BLOB_TOKEN}`),
        {
          name: "NeonDbError",
          cause: DATABASE_URL,
        },
      ),
    );
    edges.createRowSource.mockReturnValue(rowSource);

    const response = await routeModule.GET(authorized());

    expect(response.status).toBe(503);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({
      status: "export-failed",
      errorCode: "BACKUP_EXPORT_FAILED",
      organizations: ORGANIZATIONS.map((organizationId) => ({
        organizationId,
        status: "export-failed",
        deletedPathnames: [],
        errorCode: "BACKUP_EXPORT_FAILED",
      })),
    });
    const everything = `${text}${JSON.stringify(consoleError.mock.calls)}`;
    for (const sentinel of SENTINELS)
      expect(everything).not.toContain(sentinel);
    expect(edges.list).not.toHaveBeenCalled();
    expect(edges.del).not.toHaveBeenCalled();
  });

  it("answers 503, yet still backs up the second organization, when only the first one's executor cannot be opened", async () => {
    CONSOLE_SILENCED();
    edges.openExecutor.mockImplementationOnce(() => {
      throw new Error(`no connection ${DATABASE_URL}`);
    });

    const response = await routeModule.GET(authorized());

    expect(response.status).toBe(503);
    const body = (await response.json()) as RunBody;
    expect(body.organizations.map(({ status }) => status)).toEqual([
      "export-failed",
      "ok",
    ]);
    expect(edges.put).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["lists no manufacturer", { listOrganizations: () => Promise.resolve([]) }],
    [
      "fails to list",
      { listOrganizations: () => Promise.reject(new Error(DATABASE_URL)) },
    ],
  ])(
    "answers 503 and writes nothing when the directory %s",
    async (_label, directory) => {
      const consoleError = CONSOLE_SILENCED();
      useOrganizationDirectory({
        ...directory,
        resolveHost: () => Promise.reject(new Error("never asked")),
      });

      const response = await routeModule.GET(authorized());

      expect(response.status).toBe(503);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({
        status: "export-failed",
        errorCode: "BACKUP_EXPORT_FAILED",
        organizations: [],
      });
      expect(`${text}${JSON.stringify(consoleError.mock.calls)}`).not.toContain(
        "db-host-sentinel",
      );
      expect(edges.openExecutor).not.toHaveBeenCalled();
      expect(edges.put).not.toHaveBeenCalled();
      expect(edges.list).not.toHaveBeenCalled();
    },
  );

  it("answers 503 and runs no rotation when the Blob put rejects with the token in its message", async () => {
    const consoleError = CONSOLE_SILENCED();
    edges.put.mockRejectedValue(new Error(`401 invalid token ${BLOB_TOKEN}`));

    const response = await routeModule.GET(authorized());

    expect(response.status).toBe(503);
    const text = await response.text();
    for (const sentinel of SENTINELS) {
      expect(`${text}${JSON.stringify(consoleError.mock.calls)}`).not.toContain(
        sentinel,
      );
    }
    expect(edges.list).not.toHaveBeenCalled();
    expect(edges.del).not.toHaveBeenCalled();
  });

  it("answers 200 with the rotation-failed status, and no token, when the listing rejects after a good export", async () => {
    const consoleError = CONSOLE_SILENCED();
    edges.list.mockRejectedValue(new Error(`list refused ${BLOB_TOKEN}`));

    const response = await routeModule.GET(authorized());

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({
      status: "rotation-failed",
      errorCode: "BACKUP_ROTATION_FAILED",
      organizations: ORGANIZATIONS.map((organizationId) => ({
        organizationId,
        status: "rotation-failed",
        rowCount: 4,
      })),
    });
    for (const sentinel of SENTINELS) {
      expect(`${text}${JSON.stringify(consoleError.mock.calls)}`).not.toContain(
        sentinel,
      );
    }
  });

  it("counts the four singleton records as each organization's rowCount of an empty database", async () => {
    const response = await routeModule.GET(authorized());

    expect(await response.json()).toMatchObject({
      status: "ok",
      organizations: ORGANIZATIONS.map((organizationId) => ({
        organizationId,
        status: "ok",
        rowCount: 4,
      })),
    });
  });
});

describe("vercel.json cron declaration", () => {
  const config = JSON.parse(
    readFileSync(
      resolve(import.meta.dirname, "../../../../../vercel.json"),
      "utf8",
    ),
  ) as { crons: { path: string; schedule: string }[] };

  it("schedules the backup daily at 03:45 UTC", () => {
    expect(config.crons).toContainEqual({
      path: "/api/cron/backup-price-dashboard",
      schedule: "45 3 * * *",
    });
  });

  it("gives every cron its own path and its own slot, so no two exports start together", () => {
    const paths = config.crons.map((cron) => cron.path);
    const schedules = config.crons.map((cron) => cron.schedule);

    expect(new Set(paths).size).toBe(paths.length);
    expect(new Set(schedules).size).toBe(schedules.length);
  });

  it("leaves the designs and presets backup cron entries as they were", () => {
    expect(config.crons).toContainEqual({
      path: "/api/cron/backup-designs",
      schedule: "0 3 * * *",
    });
    expect(config.crons).toContainEqual({
      path: "/api/cron/backup-presets",
      schedule: "15 3 * * *",
    });
  });
});
