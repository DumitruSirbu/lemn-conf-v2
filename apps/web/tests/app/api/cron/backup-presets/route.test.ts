import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  OrganizationId,
  PresetBackupRow,
  PresetRowSource,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "../../../../../src/app/api/cron/backup-presets/route";
import { InMemoryBlobStore } from "../../../../support/in-memory-blob-store";
import {
  ACME,
  ACME_HOST,
  BETA,
  countingDirectory,
  directoryWithFallback,
  LEMNARIA,
  SUSPENDED,
} from "../../../../lib/server/organization/directory-for-tests";
import { useOrganizationDirectory } from "../../../../support/request-world";

/**
 * M18 W6b-15 through the route: the run backs up every organization the directory lists under that organization's own
 * prefix, whatever host the request carries, and answers one result for each. The directory and the row sources are
 * fakes, `@vercel/blob` is an in-memory store, and the scoped executor is replaced by a record of whom it was opened for.
 */
const world = vi.hoisted(() => ({
  blobStore: undefined as unknown as InMemoryBlobStore,
  rowSources: new Map<number, PresetRowSource>(),
  openedFor: [] as number[],
}));

vi.mock("@vercel/blob", () => ({
  put: (pathname: string, body: ReadableStream<Uint8Array>) =>
    world.blobStore.upload(pathname, body),
  list: async ({ prefix }: { prefix: string }) => ({
    blobs: await world.blobStore.list(prefix),
  }),
  del: (pathnames: string[]) => world.blobStore.delete(pathnames),
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lemnaria/persistence")>()),
  openJobScopedExecutor: (organizationId: number) => {
    world.openedFor.push(organizationId);
    return { organizationId };
  },
  createNeonPresetRowSource: ({ organizationId }: { organizationId: number }) =>
    world.rowSources.get(organizationId),
}));

const CRON_SECRET = "cron-secret-for-the-preset-backup-tests";
const NOW = new Date("2026-12-13T03:15:00.000Z");
const EVERY_LISTED = [LEMNARIA, ACME, BETA, SUSPENDED];

function aRow(id: string): PresetBackupRow {
  return {
    id,
    organization_id: "3",
    shape: "L",
    wall_a_mm: 3000,
    wall_b_mm: 2600,
    wall_c_mm: null,
    height_mm: 2600,
    schema_version: 1,
    design_document: {},
    typed_name: null,
    thumbnail_hex: "00",
    thumbnail_type: "image/png",
    status: "published",
    created_at: "2026-11-01T00:00:00.000Z",
    sort_position: null,
    content_revision: 1,
    finish: null,
  };
}

function plantRows(organization: OrganizationId, ids: string[]): void {
  world.rowSources.set(organization, {
    fetchPresetPage: () => Promise.resolve(ids.map(aRow)),
  });
}

function prefixOf(organization: OrganizationId): string {
  return `backups/organizations/${String(organization)}/presets/`;
}

function cronRequest(headers: Record<string, string> = {}): NextRequest {
  return new NextRequest("https://deployment.example/api/cron/backup-presets", {
    headers: { authorization: `Bearer ${CRON_SECRET}`, ...headers },
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  world.blobStore = new InMemoryBlobStore();
  world.rowSources.clear();
  world.openedFor.length = 0;
  for (const { id } of EVERY_LISTED) plantRows(id, [`row-of-${String(id)}`]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("GET /api/cron/backup-presets", () => {
  it.each([
    ["no authorization header", {}],
    ["a wrong token", { authorization: "Bearer not-the-secret" }],
  ])(
    "answers 401 for %s and touches no organization",
    async (_label, headers) => {
      useOrganizationDirectory(directoryWithFallback());

      const response = await GET(
        new NextRequest("https://deployment.example/api/cron/backup-presets", {
          headers,
        }),
      );

      expect(response.status).toBe(401);
      expect(world.openedFor).toEqual([]);
      expect(world.blobStore.pathnames()).toEqual([]);
    },
  );

  it("backs up every listed organization, a suspended one included, under its own prefix, and never asks a host", async () => {
    const directory = countingDirectory(directoryWithFallback());
    useOrganizationDirectory(directory);

    const response = await GET(cronRequest({ host: ACME_HOST }));

    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      organizations: { organizationId: number; rowCount: number }[];
    };
    expect(body.status).toBe("ok");
    expect(
      body.organizations.map(({ organizationId, rowCount }) => [
        organizationId,
        rowCount,
      ]),
    ).toEqual(EVERY_LISTED.map(({ id }) => [id, 1]));
    for (const { id } of EVERY_LISTED) {
      const [file] = world.blobStore.pathnamesUnder(prefixOf(id));
      expect(JSON.parse(world.blobStore.bodyOf(file ?? "")) as object).toEqual(
        aRow(`row-of-${String(id)}`),
      );
    }
    expect(world.openedFor).toEqual(EVERY_LISTED.map(({ id }) => id));
    expect(directory.askedHosts).toEqual([]);
  });

  it("answers 503 with the failing organization's entry while the others are still exported", async () => {
    useOrganizationDirectory(directoryWithFallback());
    world.rowSources.set(ACME.id, {
      fetchPresetPage: () => Promise.reject(new Error("driver failure")),
    });

    const response = await GET(cronRequest());

    expect(response.status).toBe(503);
    const body = (await response.json()) as {
      status: string;
      errorCode: string;
      organizations: { organizationId: number; status: string }[];
    };
    expect(body.status).toBe("export-failed");
    expect(body.errorCode).toBe("BACKUP_EXPORT_FAILED");
    expect(
      body.organizations.map(({ organizationId, status }) => [
        organizationId,
        status,
      ]),
    ).toEqual([
      [LEMNARIA.id, "ok"],
      [ACME.id, "export-failed"],
      [BETA.id, "ok"],
      [SUSPENDED.id, "ok"],
    ]);
    expect(world.blobStore.pathnames()).toHaveLength(3);
  });

  it("answers 503 and writes nothing when the directory lists no organization", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({ organizations: [], domains: [] }),
    );

    const response = await GET(cronRequest());

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      status: "export-failed",
      errorCode: "BACKUP_EXPORT_FAILED",
      organizations: [],
    });
    expect(world.blobStore.pathnames()).toEqual([]);
  });
});
