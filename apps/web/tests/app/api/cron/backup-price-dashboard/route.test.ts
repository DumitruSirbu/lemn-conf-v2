import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "../../../../../src/app/api/cron/backup-price-dashboard/route";
import type { PriceDashboardBackupRun } from "../../../../../src/lib/server/backup-price-dashboard";
import {
  ACME,
  BETA,
} from "../../../../lib/server/organization/directory-for-tests";
import { EVERY, FakeOrganizationDirectory } from "@lemnaria/persistence";
import { useOrganizationDirectory } from "../../../../support/request-world";

/** The route's only collaborator, replaced so these tests are about authentication, status codes and response shape. */
const backupModule = vi.hoisted(() => ({
  result: undefined as PriceDashboardBackupRun | undefined,
  runs: 0,
  directories: [] as {
    listOrganizations: (filter: never) => Promise<unknown>;
  }[],
}));

vi.mock("@/lib/server/backup-price-dashboard", () => ({
  runPriceDashboardBackup: (
    directory: (typeof backupModule.directories)[number],
  ) => {
    backupModule.runs += 1;
    backupModule.directories.push(directory);
    return Promise.resolve(backupModule.result);
  },
}));

const CRON_SECRET = "cron-secret-for-the-price-dashboard-tests";
const ROUTE_URL = "https://example.test/api/cron/backup-price-dashboard";

function requestWith(headers: Record<string, string>): NextRequest {
  return new NextRequest(ROUTE_URL, { headers });
}

describe("GET /api/cron/backup-price-dashboard", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", CRON_SECRET);
    backupModule.result = { status: "ok", organizations: [] };
    backupModule.runs = 0;
    backupModule.directories = [];
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["no authorization header", {}],
    ["a wrong token", { authorization: "Bearer not-the-secret" }],
    ["the secret without its scheme", { authorization: CRON_SECRET }],
    [
      "a token one character short",
      { authorization: `Bearer ${CRON_SECRET.slice(1)}` },
    ],
  ])("answers 401 for %s and runs no backup", async (_label, headers) => {
    const response = await GET(requestWith(headers));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Unauthorized" });
    expect(backupModule.runs).toBe(0);
  });

  it("answers 401 to every caller when no secret is configured, even one sending an empty bearer", async () => {
    vi.stubEnv("CRON_SECRET", "");

    const response = await GET(requestWith({ authorization: "Bearer " }));

    expect(response.status).toBe(401);
    expect(backupModule.runs).toBe(0);
  });

  it("answers 200 with each organization's result when every snapshot was written and rotation ran", async () => {
    backupModule.result = {
      status: "ok",
      organizations: [
        {
          organizationId: ACME.id,
          status: "ok",
          backupPathname: `backups/organizations/${String(ACME.id)}/price-dashboard/2026-11-11T03:45:00.000Z-abcd1234.ndjson`,
          rowCount: 6,
          deletedPathnames: [],
        },
      ],
    };

    const response = await GET(
      requestWith({ authorization: `Bearer ${CRON_SECRET}` }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "ok",
      organizations: [{ organizationId: ACME.id, rowCount: 6 }],
    });
    expect(backupModule.runs).toBe(1);
  });

  it("hands the run the directory instance, which lists the manufacturers and never resolves a host", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [ACME, BETA],
        domains: [],
      }),
    );

    await GET(requestWith({ authorization: `Bearer ${CRON_SECRET}` }));

    const [directory] = backupModule.directories;
    expect(Object.keys(directory ?? {})).toEqual(["listOrganizations"]);
    expect(
      await directory?.listOrganizations({
        kinds: ["manufacturer"],
        statuses: EVERY,
      } as never),
    ).toEqual([
      expect.objectContaining({ id: ACME.id }),
      expect.objectContaining({ id: BETA.id }),
    ]);
  });

  it("answers 503 with the stable code and each organization's outcome when any export failed, so monitoring sees a missing recovery point", async () => {
    backupModule.result = {
      status: "export-failed",
      errorCode: "BACKUP_EXPORT_FAILED",
      organizations: [
        {
          organizationId: ACME.id,
          status: "export-failed",
          deletedPathnames: [],
          errorCode: "BACKUP_EXPORT_FAILED",
        },
        {
          organizationId: BETA.id,
          status: "ok",
          rowCount: 6,
          deletedPathnames: [],
        },
      ],
    };

    const response = await GET(
      requestWith({ authorization: `Bearer ${CRON_SECRET}` }),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual(backupModule.result);
  });

  it("answers 503 when no organization was backed up at all", async () => {
    backupModule.result = {
      status: "export-failed",
      errorCode: "BACKUP_EXPORT_FAILED",
      organizations: [],
    };

    const response = await GET(
      requestWith({ authorization: `Bearer ${CRON_SECRET}` }),
    );

    expect(response.status).toBe(503);
  });

  it("answers 200 with a distinct status when only rotation failed, since the snapshots exist", async () => {
    backupModule.result = {
      status: "rotation-failed",
      errorCode: "BACKUP_ROTATION_FAILED",
      organizations: [
        {
          organizationId: ACME.id,
          status: "rotation-failed",
          backupPathname: `backups/organizations/${String(ACME.id)}/price-dashboard/2026-11-11T03:45:00.000Z-abcd1234.ndjson`,
          rowCount: 6,
          deletedPathnames: [],
          errorCode: "BACKUP_ROTATION_FAILED",
        },
      ],
    };

    const response = await GET(
      requestWith({ authorization: `Bearer ${CRON_SECRET}` }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "rotation-failed",
      errorCode: "BACKUP_ROTATION_FAILED",
    });
  });
});
