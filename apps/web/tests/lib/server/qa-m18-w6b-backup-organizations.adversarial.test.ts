import { fc } from "@fast-check/vitest";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  OrganizationId,
  PresetBackupRow,
  PresetRowSource,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  backupEveryOrganization,
  type BackupBlobClient,
} from "../../../src/lib/server/backup-presets";
import { InMemoryBlobStore } from "../../support/in-memory-blob-store";

/**
 * M18 W6b-15, as a sweep: for any set of organizations (their ids chosen to share decimal prefixes), any pre-existing files
 * of any age under any prefix (pre-M18 root included), and a blob client that answers every `list` with the whole store,
 * each organization's export lands under its own prefix, holds its own rows, and a run deletes nothing that is not an aged
 * or surplus file of an organization it ran for.
 */
const NOW = new Date("2026-12-13T03:15:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const LEGACY_ROOT = "backups/presets/";
const MAXIMUM_ORGANIZATION_ID = 2 ** 31;

const anOrganizationId = fc.oneof(
  fc.integer({ min: 1, max: 40 }),
  fc.constantFrom(3, 30, 300, 3000, 33, 303, MAXIMUM_ORGANIZATION_ID),
);

function organizationOf(id: number): FakeOrganization {
  return {
    id: id as OrganizationId,
    slug: `org-${String(id)}`,
    kind: "manufacturer",
    displayName: `org-${String(id)}`,
    status: "active",
    isFallbackForUnmappedHosts: false,
  };
}

function prefixOf(id: number): string {
  return `backups/organizations/${String(id)}/presets/`;
}

function rowOf(organizationId: number, index: number): PresetBackupRow {
  return {
    id: `o${String(organizationId)}-r${String(index).padStart(3, "0")}`,
    organization_id: String(organizationId),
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

function rowSourceOf(organizationId: number, count: number): PresetRowSource {
  const rows = Array.from({ length: count }, (_, index) =>
    rowOf(organizationId, index),
  );
  return {
    fetchPresetPage: ({ afterId, pageSize }) =>
      Promise.resolve(
        rows
          .filter((row) => afterId === undefined || row.id > afterId)
          .slice(0, pageSize),
      ),
  };
}

const aPlantedFile = fc.record({
  owner: fc.oneof(
    anOrganizationId.map((id) => prefixOf(id)),
    fc.constant(LEGACY_ROOT),
    fc.constant("backups/organizations/"),
    fc.constant("backups/organizations/7/designs/"),
  ),
  ageDays: fc.integer({ min: 0, max: 40 }),
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("backupEveryOrganization over any organizations and any files already in the store", () => {
  it("writes each export under its own prefix, with its own rows, and deletes only aged or surplus files of the organizations it ran for", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(anOrganizationId, { minLength: 1, maxLength: 6 }),
        fc.array(aPlantedFile, { maxLength: 80 }),
        fc.array(fc.integer({ min: 0, max: 12 }), {
          minLength: 6,
          maxLength: 6,
        }),
        async (ids, planted, rowCounts) => {
          const store = new InMemoryBlobStore(() => NOW);
          planted.forEach(({ owner, ageDays }, index) => {
            store.plant(
              `${owner}old-${String(index).padStart(3, "0")}.ndjson`,
              new Date(NOW.getTime() - ageDays * DAY_MS - index * 1000),
            );
          });
          const before = store.pathnames();
          const listsEverything: BackupBlobClient = {
            upload: (pathname, body) => store.upload(pathname, body),
            list: () => store.list("backups/"),
            delete: (pathnames) => store.delete(pathnames),
          };
          const countOf = (id: number) => rowCounts[ids.indexOf(id)] ?? 0;

          const result = await backupEveryOrganization({
            directory: new FakeOrganizationDirectory({
              organizations: ids.map(organizationOf),
              domains: [],
            }),
            rowSourceOf: (organization) =>
              rowSourceOf(Number(organization), countOf(Number(organization))),
            blobClient: listsEverything,
            now: NOW,
          });

          expect(result.status).toBe("ok");
          expect(
            result.organizations
              .map((entry) => Number(entry.organizationId))
              .sort((left, right) => left - right),
          ).toEqual([...ids].sort((left, right) => left - right));
          for (const entry of result.organizations) {
            const id = Number(entry.organizationId);
            const written = entry.backupPathname ?? "";
            expect(written.startsWith(prefixOf(id))).toBe(true);
            expect(entry.rowCount).toBe(countOf(id));
            const body = store.bodyOf(written);
            const exported = body.split("\n").filter((line) => line !== "");
            expect(exported).toHaveLength(countOf(id));
            for (const line of exported) {
              expect(
                (JSON.parse(line) as { id: string }).id.startsWith(
                  `o${String(id)}-`,
                ),
              ).toBe(true);
            }
            for (const deleted of entry.deletedPathnames) {
              expect(deleted.startsWith(prefixOf(id))).toBe(true);
            }
            expect(
              store.pathnamesUnder(prefixOf(id)).length,
            ).toBeLessThanOrEqual(30);
          }
          const ran = new Set(ids.map(prefixOf));
          for (const gone of before.filter(
            (pathname) => !store.pathnames().includes(pathname),
          )) {
            expect([...ran].some((prefix) => gone.startsWith(prefix))).toBe(
              true,
            );
          }
          for (const kept of before.filter(
            (pathname) =>
              ![...ran].some((prefix) => pathname.startsWith(prefix)),
          )) {
            expect(store.pathnames()).toContain(kept);
          }
        },
      ),
      { seed: 20261213, numRuns: 150 },
    );
  });
});
