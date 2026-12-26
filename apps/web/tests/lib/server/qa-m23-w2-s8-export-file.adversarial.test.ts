import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  AvailabilityChangeBackupRow,
  AvailabilityHeadBackupRow,
  KitchenDefaultsBackupRow,
  PriceBookVersionBackupRow,
  PriceDashboardRowSource,
  TranslationDraftBackupRow,
  TranslationVersionBackupRow,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  backupPriceDashboardOfEveryManufacturer,
  type BackupBlobClient,
  type BackupBlobInfo,
  type PriceDashboardBackupRun,
} from "../../../src/lib/server/backup-price-dashboard";
import {
  ACME,
  BETA,
  LEMNARIA,
  SUSPENDED,
} from "./organization/directory-for-tests";

/**
 * M23 W2 S8, adversarial: what the price-dashboard file holds once the settings are its seventh table. The oracle is
 * the planted world, serialised here with no help from the module: a file must equal the six tables' own lines in the
 * module's order, byte for byte, followed by the one settings line of the organization whose folder it sits in.
 */
const NOW = new Date("2026-12-23T03:45:00.000Z");
const A_DAY_MS = 24 * 60 * 60 * 1000;
const FIXED_SEED = 23_080_008;
const MODULE_PATH = "../../../src/lib/server/backup-price-dashboard.ts";
const RUNBOOK_PATH = "../../../../../docs/runbooks/design-db-restore.md";
const FIXTURES = [LEMNARIA, ACME, BETA, SUSPENDED];

type SettingsRow = Awaited<
  ReturnType<PriceDashboardRowSource["fetchOrganizationSettings"]>
>;

interface OrganizationWorld {
  readonly versions: number;
  readonly changes: number;
  readonly translationVersions: number;
  readonly settings: Omit<SettingsRow, "organization_id">;
}

interface Fault {
  readonly on: string;
  readonly how: "reject" | "throw";
  readonly error: unknown;
}

/** One organization's rows, typed as the row source hands them out. */
interface WorldRows {
  readonly versions: PriceBookVersionBackupRow[];
  readonly changes: AvailabilityChangeBackupRow[];
  readonly head: AvailabilityHeadBackupRow;
  readonly defaults: KitchenDefaultsBackupRow;
  readonly draft: TranslationDraftBackupRow;
  readonly translationVersions: TranslationVersionBackupRow[];
  readonly settings: SettingsRow;
}

const prefixOf = (organization: number): string =>
  `backups/organizations/${String(organization)}/price-dashboard/`;

function directoryOf(ids: readonly number[]): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: FIXTURES.filter(({ id }) => ids.includes(id)),
    domains: [],
  });
}

const numbered = (count: number): number[] =>
  Array.from({ length: count }, (_unused, index) => index + 1);

function rowsOf(organization: number, world: OrganizationWorld): WorldRows {
  const owner = String(organization);
  return {
    versions: numbered(world.versions).map((n) => ({
      id: `v-${owner}-${String(n)}`,
      organization_id: owner,
      sequence_number: String(n),
      label: `Book ${owner}/${String(n)}`,
      note: "",
      book: { owner, n },
      change_summary: [],
      change_count: 0,
      published_at: "2026-11-01T00:00:00.000Z",
      published_by_account_id: "account-1",
    })),
    changes: numbered(world.changes).map((n) => ({
      organization_id: owner,
      revision: String(n),
      item_kind: "front",
      item_id: `item-${owner}-${String(n)}`,
      active: n % 2 === 0,
      changed_at: "2026-11-01T00:00:00.000Z",
      changed_by_account_id: "account-1",
    })),
    head: { organization_id: owner, revision: String(world.changes) },
    defaults: {
      organization_id: owner,
      revision: "3",
      defaults: { owner },
      saved_at: "2026-11-02T00:00:00.000Z",
      saved_by_account_id: null,
    },
    draft: {
      organization_id: owner,
      revision: "4",
      changes: { owner },
      base_sequence_number: "1",
      updated_at: "2026-11-04T00:00:00.000Z",
      updated_by_account_id: null,
    },
    translationVersions: numbered(world.translationVersions).map((n) => ({
      id: `t-${owner}-${String(n)}`,
      organization_id: owner,
      sequence_number: String(n),
      texts: { owner },
      reviews: {},
      change_count: 0,
      published_at: "2026-11-03T00:00:00.000Z",
      published_by_account_id: null,
    })),
    settings: { organization_id: owner, ...world.settings },
  };
}

interface Tagged {
  readonly table: string;
  readonly row: unknown;
}

const taggedAs = (table: string, rows: readonly unknown[]): Tagged[] =>
  rows.map((row) => ({ table, row }));

function expectedFileOf(organization: number, world: OrganizationWorld) {
  const rows = rowsOf(organization, world);
  return [
    ...taggedAs("price_book_versions", rows.versions),
    ...taggedAs("catalogue_availability_changes", rows.changes),
    ...taggedAs("catalogue_availability_head", [rows.head]),
    ...taggedAs("kitchen_defaults", [rows.defaults]),
    ...taggedAs("translation_draft", [rows.draft]),
    ...taggedAs("translation_versions", rows.translationVersions),
    ...taggedAs("organization_settings", [rows.settings]),
  ]
    .map(({ table, row }) => `${JSON.stringify({ table, row })}\n`)
    .join("");
}

function pageOf<Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
  after: string | undefined,
  size: number,
): Row[] {
  const afterNumber = Number(after ?? 0);
  return rows.filter((row) => Number(keyOf(row)) > afterNumber).slice(0, size);
}

type Trace = string[];

async function yieldTicks(count: number): Promise<void> {
  for (let tick = 0; tick < count; tick += 1) await Promise.resolve();
}

/** A source over one organization's world; every call is traced, and `fault` fires on the named call. */
function sourceOf(
  organization: number,
  world: OrganizationWorld,
  trace: Trace,
  options: { fault?: Fault; ticks?: number } = {},
): PriceDashboardRowSource {
  const rows = rowsOf(organization, world);
  const answer = async <Answer>(call: string, make: () => Answer) => {
    trace.push(`${String(organization)}:${call}`);
    await yieldTicks(options.ticks ?? 0);
    if (options.fault?.on === call) {
      throw options.fault.error;
    }
    return make();
  };
  return {
    fetchVersionPage: (query) =>
      answer("versions", () =>
        pageOf(
          rows.versions,
          (row) => row.sequence_number,
          query.afterSequenceNumber,
          query.pageSize,
        ),
      ),
    fetchAvailabilityChangePage: (query) =>
      answer("changes", () =>
        pageOf(
          rows.changes,
          (row) => row.revision,
          query.afterRevision,
          query.pageSize,
        ),
      ),
    fetchAvailabilityHead: () => answer("head", () => rows.head),
    fetchKitchenDefaults: () => answer("defaults", () => rows.defaults),
    fetchTranslationDraft: () => answer("draft", () => rows.draft),
    fetchTranslationVersionPage: (query) =>
      answer("translation-versions", () =>
        pageOf(
          rows.translationVersions,
          (row) => row.sequence_number,
          query.afterSequenceNumber,
          query.pageSize,
        ),
      ),
    fetchOrganizationSettings: () => {
      if (options.fault?.on === "settings" && options.fault.how === "throw") {
        trace.push(`${String(organization)}:settings`);
        throw options.fault.error;
      }
      return answer("settings", () => rows.settings);
    },
    findUnauditedTranslationVersions: () => Promise.resolve([]),
  };
}

/** A stand-in for the Blob store: a stream that errors stores nothing (a multipart upload is never completed). */
class StoreOfBlobs implements BackupBlobClient {
  readonly files = new Map<string, string>();
  readonly uploadedAt = new Map<string, Date>();
  readonly listedPrefixes: string[] = [];
  readonly deleteCalls: string[][] = [];
  readonly failedUploads: {
    pathname: string;
    bytesReadBeforeFailure: number;
  }[] = [];
  readonly truncatedBodies: string[] = [];

  constructor(
    seeded: readonly BackupBlobInfo[] = [],
    private readonly stopAfterChunks?: number,
  ) {
    for (const blob of seeded) {
      this.files.set(blob.pathname, "seeded");
      this.uploadedAt.set(blob.pathname, blob.uploadedAt);
    }
  }

  async upload(
    pathname: string,
    body: ReadableStream<Uint8Array>,
  ): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    let chunks = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value);
        chunks += 1;
        if (chunks === this.stopAfterChunks) {
          await reader.cancel();
          this.truncatedBodies.push(text);
          break;
        }
      }
    } catch (error) {
      this.failedUploads.push({
        pathname,
        bytesReadBeforeFailure: text.length,
      });
      throw error;
    }
    this.files.set(pathname, text);
    this.uploadedAt.set(pathname, NOW);
  }

  list(prefix: string): Promise<BackupBlobInfo[]> {
    this.listedPrefixes.push(prefix);
    return Promise.resolve(
      [...this.files.keys()]
        .filter((pathname) => pathname.startsWith(prefix))
        .map((pathname) => ({
          pathname,
          uploadedAt: this.uploadedAt.get(pathname) ?? NOW,
        })),
    );
  }

  delete(pathnames: string[]): Promise<void> {
    this.deleteCalls.push(pathnames);
    for (const pathname of pathnames) this.files.delete(pathname);
    return Promise.resolve();
  }

  under(organization: number): string[] {
    return [...this.files.keys()]
      .filter((pathname) => pathname.startsWith(prefixOf(organization)))
      .sort();
  }

  fileUnder(organization: number): string {
    const [only, ...others] = this.under(organization);
    if (only === undefined || others.length > 0) {
      throw new Error(
        `organization ${String(organization)} holds ${String(this.under(organization).length)} files`,
      );
    }
    return this.files.get(only) ?? "";
  }
}

async function runOver(
  worlds: ReadonlyMap<number, OrganizationWorld>,
  blobClient: StoreOfBlobs,
  trace: Trace,
  options: { faults?: ReadonlyMap<number, Fault>; ticks?: number } = {},
): Promise<PriceDashboardBackupRun> {
  return backupPriceDashboardOfEveryManufacturer({
    directory: directoryOf([...worlds.keys()]),
    rowSourceOf: (organization) => {
      const world = worlds.get(organization);
      if (world === undefined) throw new Error("an unplanted organization");
      const fault = options.faults?.get(organization);
      return sourceOf(organization, world, trace, {
        ...(fault === undefined ? {} : { fault }),
        ...(options.ticks === undefined ? {} : { ticks: options.ticks }),
      });
    },
    blobClient,
    now: NOW,
  });
}

const settingsArbitrary = fc.record({
  locales: fc.subarray(["ro", "ru", "en", "de"], { minLength: 1 }),
  default_locale: fc.constant("ro"),
  display_name: fc.string({ minLength: 1, maxLength: 40 }),
  notification_address: fc.option(fc.stringMatching(/^[a-z0-9._'"-]{1,20}$/), {
    nil: null,
  }),
  uses_deployment_notification_address: fc.boolean(),
  uses_deployment_shop_phone: fc.boolean(),
  uses_deployment_origin: fc.boolean(),
});

const worldArbitrary = fc.record({
  versions: fc.integer({ min: 0, max: 5 }),
  changes: fc.integer({ min: 0, max: 5 }),
  translationVersions: fc.integer({ min: 0, max: 5 }),
  settings: settingsArbitrary,
});

/** Each organization's name and address carry its own id, so no two organizations hold the same text. */
function markedWith(id: number, world: OrganizationWorld): OrganizationWorld {
  const { notification_address: address, display_name: name } = world.settings;
  return {
    ...world,
    settings: {
      ...world.settings,
      display_name: `${name}#${String(id)}`,
      notification_address:
        address === null ? null : `${address}.o${String(id)}@mail.example`,
    },
  };
}

const worldsArbitrary: fc.Arbitrary<Map<number, OrganizationWorld>> = fc
  .shuffledSubarray(
    FIXTURES.map(({ id }) => id),
    { minLength: 1 },
  )
  .chain((ids) =>
    fc
      .array(worldArbitrary, { minLength: ids.length, maxLength: ids.length })
      .map(
        (worlds) =>
          new Map(
            ids.flatMap((id, index): [number, OrganizationWorld][] => {
              const world = worlds[index];
              return world === undefined ? [] : [[id, markedWith(id, world)]];
            }),
          ),
      ),
  );

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const logLines = (
  spy: ReturnType<typeof vi.spyOn>,
): Record<string, unknown>[] =>
  spy.mock.calls.flatMap(([line]) => {
    const parsed: unknown = JSON.parse(String(line));
    return isRecord(parsed) ? [parsed] : [];
  });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the file of each organization, whatever else the run holds", () => {
  it("is the six tables' lines and then its own one settings line, byte for byte, over every shape of world and listing order", async () => {
    await fc.assert(
      fc.asyncProperty(worldsArbitrary, async (worlds) => {
        const blobClient = new StoreOfBlobs();
        const run = await runOver(worlds, blobClient, []);

        expect(run.status).toBe("ok");
        expect(
          run.organizations.map(({ organizationId }) => organizationId),
        ).toEqual([...worlds.keys()].sort((left, right) => left - right));
        for (const [organization, world] of worlds) {
          expect(blobClient.fileUnder(organization)).toBe(
            expectedFileOf(organization, world),
          );
        }
      }),
      { seed: FIXED_SEED, numRuns: 60 },
    );
  });

  it("carries the right count for each table, the settings one exactly once, and the record total across the seven", async () => {
    await fc.assert(
      fc.asyncProperty(worldsArbitrary, async (worlds) => {
        const run = await runOver(worlds, new StoreOfBlobs(), []);

        for (const result of run.organizations) {
          const world = worlds.get(result.organizationId);
          expect(result.rowCountByTable).toEqual({
            price_book_versions: world?.versions,
            catalogue_availability_changes: world?.changes,
            catalogue_availability_head: 1,
            kitchen_defaults: 1,
            translation_draft: 1,
            translation_versions: world?.translationVersions,
            organization_settings: 1,
          });
          expect(result.rowCount).toBe(
            (world?.versions ?? 0) +
              (world?.changes ?? 0) +
              (world?.translationVersions ?? 0) +
              4,
          );
        }
      }),
      { seed: FIXED_SEED + 1, numRuns: 40 },
    );
  });

  it("holds when two runs interleave on one store, every read yielding 0 to 4 ticks (a fixed number per run): no file takes a line of the other's organization", async () => {
    await fc.assert(
      fc.asyncProperty(
        worldsArbitrary,
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: 4 }),
        async (worlds, firstTicks, secondTicks) => {
          const blobClient = new StoreOfBlobs();

          await Promise.all([
            runOver(worlds, blobClient, [], { ticks: firstTicks }),
            runOver(worlds, blobClient, [], { ticks: secondTicks }),
          ]);

          for (const [organization, world] of worlds) {
            const files = blobClient
              .under(organization)
              .map((pathname) => blobClient.files.get(pathname));
            expect(files).toEqual([
              expectedFileOf(organization, world),
              expectedFileOf(organization, world),
            ]);
          }
        },
      ),
      { seed: FIXED_SEED + 2, numRuns: 30 },
    );
  });

  it("reads the settings once per file, after the last translation version's page and never before", async () => {
    const world: OrganizationWorld = {
      versions: 3,
      changes: 4,
      translationVersions: 4,
      settings: {
        locales: ["ro"],
        default_locale: "ro",
        display_name: "Acme",
        notification_address: null,
        uses_deployment_notification_address: false,
        uses_deployment_shop_phone: false,
        uses_deployment_origin: false,
      },
    };
    const trace: Trace = [];

    await runOver(new Map([[3, world]]), new StoreOfBlobs(), trace);

    expect(trace.filter((call) => call === "3:settings")).toHaveLength(1);
    expect(trace.at(-1)).toBe("3:settings");
    expect(trace.indexOf("3:translation-versions")).toBeLessThan(
      trace.indexOf("3:settings"),
    );
  });
});

const ADDRESS = "orders.of.somebody@private-mail.example";
const DISPLAY_NAME = "Kitchens Of Somebody";
const SECRETS = [ADDRESS, DISPLAY_NAME, "private-mail", "Somebody"];
const PLAIN_WORLD: OrganizationWorld = {
  versions: 3,
  changes: 2,
  translationVersions: 3,
  settings: {
    locales: ["ro", "ru"],
    default_locale: "ro",
    display_name: DISPLAY_NAME,
    notification_address: ADDRESS,
    uses_deployment_notification_address: false,
    uses_deployment_shop_phone: false,
    uses_deployment_origin: false,
  },
};
const OTHER_WORLD: OrganizationWorld = {
  ...PLAIN_WORLD,
  versions: 1,
  settings: {
    ...PLAIN_WORLD.settings,
    display_name: "Second",
    notification_address: "second@elsewhere.example",
  },
};

function oldFilesOf(organization: number): BackupBlobInfo[] {
  return Array.from({ length: 34 }, (_unused, index) => ({
    pathname: `${prefixOf(organization)}seed-${String(index).padStart(2, "0")}.ndjson`,
    uploadedAt: new Date(NOW.getTime() - (index * 1.5 + 0.5) * A_DAY_MS),
  }));
}

function namedError(name: string, message: string, code?: string): Error {
  return Object.assign(new Error(message), { name, ...(code ? { code } : {}) });
}

const FAULTS: readonly (readonly [string, unknown])[] = [
  [
    "no table (42P01)",
    namedError(
      "NeonDbError",
      `relation "organization_settings" does not exist`,
      "42P01",
    ),
  ],
  [
    "no select grant (42501)",
    namedError(
      "NeonDbError",
      "permission denied for table organization_settings",
      "42501",
    ),
  ],
  [
    "no row",
    new Error(
      "Backup read of organization_settings found 0 rows, expected exactly one",
    ),
  ],
  [
    "two rows",
    new Error(
      "Backup read of organization_settings found 2 rows, expected exactly one",
    ),
  ],
  [
    "a message that holds the address and the name",
    new Error(`${ADDRESS} ${DISPLAY_NAME}`),
  ],
  ["an error named by the address", namedError(ADDRESS, "plain")],
  ["a string thrown instead of an error", `${ADDRESS} ${DISPLAY_NAME}`],
  ["an object carrying the row", { row: PLAIN_WORLD.settings, name: ADDRESS }],
];

describe("a failure to read the settings, the last table, after the six others were streamed", () => {
  it.each(
    FAULTS.flatMap(([label, error]) =>
      (["reject", "throw"] as const).map((how) => [label, how, error] as const),
    ),
  )(
    "%s, as a %s: no file, no rotation, the other organizations right, and nothing of the row in any line",
    async (_label, how, error) => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      const seeded = oldFilesOf(3);
      const blobClient = new StoreOfBlobs(seeded);
      const worlds = new Map([
        [2, OTHER_WORLD],
        [3, PLAIN_WORLD],
        [4, OTHER_WORLD],
      ]);

      const run = await runOver(worlds, blobClient, [], {
        faults: new Map([[3, { on: "settings", how, error }]]),
      });

      expect(run.status).toBe("export-failed");
      expect(
        run.organizations.map(({ organizationId, status }) => [
          organizationId,
          status,
        ]),
      ).toEqual([
        [2, "ok"],
        [3, "export-failed"],
        [4, "ok"],
      ]);
      const failed = run.organizations[1];
      expect(failed).toMatchObject({
        errorCode: "BACKUP_EXPORT_FAILED",
        deletedPathnames: [],
      });
      expect(failed).not.toHaveProperty("backupPathname");
      expect(failed).not.toHaveProperty("rowCount");
      expect(blobClient.under(3)).toEqual(
        seeded.map(({ pathname }) => pathname).sort(),
      );
      expect(blobClient.listedPrefixes).not.toContain(prefixOf(3));
      expect(
        blobClient.deleteCalls
          .flat()
          .some((pathname) => pathname.startsWith(prefixOf(3))),
      ).toBe(false);
      expect(blobClient.failedUploads).toHaveLength(1);
      expect(
        blobClient.failedUploads[0]?.bytesReadBeforeFailure,
      ).toBeGreaterThan(0);
      for (const organization of [2, 4]) {
        expect(blobClient.fileUnder(organization)).toBe(
          expectedFileOf(organization, OTHER_WORLD),
        );
      }
      const printed = `${consoleError.mock.calls.map(([line]) => String(line)).join("\n")} ${JSON.stringify(run)}`;
      for (const secret of SECRETS)
        expect(printed, secret).not.toContain(secret);
      const exportLines = logLines(consoleError).filter(
        ({ stage }) => stage === "export",
      );
      expect(exportLines).toHaveLength(1);
      expect(Object.keys(exportLines[0] ?? {}).sort()).toEqual(
        ["errorName", "operation", "organizationId", "stage"].sort(),
      );
      expect(exportLines[0]?.organizationId).toBe(3);
    },
  );

  it("is never reached when an earlier table fails: the settings are not read, and organization 3 still alone is refused", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const trace: Trace = [];
    const blobClient = new StoreOfBlobs();

    const run = await runOver(
      new Map([
        [3, PLAIN_WORLD],
        [4, OTHER_WORLD],
      ]),
      blobClient,
      trace,
      {
        faults: new Map([
          [3, { on: "draft", how: "reject", error: new Error("draft down") }],
        ]),
      },
    );

    expect(trace).not.toContain("3:settings");
    expect(run.organizations.map(({ status }) => status)).toEqual([
      "export-failed",
      "ok",
    ]);
    expect(blobClient.under(3)).toEqual([]);
  });

  it("cannot be hidden by a store that stops reading just before the settings chunk: the short file is deleted and nothing rotates", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const emptyWorld: OrganizationWorld = {
      ...PLAIN_WORLD,
      versions: 0,
      changes: 0,
      translationVersions: 0,
    };
    const seeded = oldFilesOf(3);
    // head, defaults, draft, then the settings: the consumer reads three chunks and walks away.
    const blobClient = new StoreOfBlobs(seeded, 3);

    const run = await runOver(new Map([[3, emptyWorld]]), blobClient, []);

    expect(blobClient.truncatedBodies).toHaveLength(1);
    expect(blobClient.truncatedBodies[0]).toContain("translation_draft");
    expect(blobClient.truncatedBodies[0]).not.toContain(
      "organization_settings",
    );
    expect(run.organizations[0]).toMatchObject({ status: "export-failed" });
    expect(blobClient.under(3)).toEqual(
      seeded.map(({ pathname }) => pathname).sort(),
    );
    expect(blobClient.listedPrefixes).toEqual([]);
  });
});

describe("what the module says about its own file, against what the file is", () => {
  const moduleText = readFileSync(
    new URL(MODULE_PATH, import.meta.url),
    "utf8",
  );
  const flat = (text: string) =>
    text.replace(/\s+\*\s*/g, " ").replace(/\s+/g, " ");

  it("lists in its header the tables the file holds, in the order the file holds them", async () => {
    const blobClient = new StoreOfBlobs();
    await runOver(new Map([[3, PLAIN_WORLD]]), blobClient, []);
    const fileOrder = [
      ...new Set(
        blobClient
          .fileUnder(3)
          .split("\n")
          .filter((line) => line !== "")
          .map((line) => (JSON.parse(line) as { table: string }).table),
      ),
    ];
    const sentence =
      /One file holds[\s\S]*?in this order:([\s\S]*?)Each row carries/.exec(
        flat(moduleText.slice(moduleText.indexOf("One file holds"))),
      );
    const documented = [...(sentence?.[1] ?? "").matchAll(/`([a-z_]+)`/g)].map(
      (match) => match[1],
    );

    expect(fileOrder).toHaveLength(7);
    expect(documented).toEqual(fileOrder);
  });

  it("says no 'six tables' about the file any longer", () => {
    expect(flat(moduleText)).not.toMatch(
      /\bsix tables\b|\ball six\b|\bfive of the six\b/,
    );
  });

  it("keeps the retention the runbook states for these files: 14 days, at most 30", () => {
    const runbook = readFileSync(
      new URL(RUNBOOK_PATH, import.meta.url),
      "utf8",
    ).replace(/\s+/g, " ");

    expect(moduleText).toMatch(/const BACKUP_RETENTION_DAYS = 14;/);
    expect(moduleText).toMatch(/const MAX_RETAINED_BACKUPS = 30;/);
    expect(runbook).toContain("keeps a file 14 days (at most 30)");
  });
});

/**
 * The restore step reads its line from the exporter's own file with `grep '^{"table":"organization_settings"'`
 * (docs/runbooks/design-db-restore.md). These run the runbook's two commands, as written there, on what the exporter
 * really wrote, with a name a stranger typed that holds the anchor and a line break.
 */
describe("the runbook's grep anchor, against the bytes the exporter writes", () => {
  const ANCHOR = '{"table":"organization_settings"';
  const FORGED = `${ANCHOR},"row":{"organization_id":"3"}}`;

  function ranRunbookCommands(file: string): {
    count: string;
    encoded: string;
  } {
    const runbook = readFileSync(
      new URL(RUNBOOK_PATH, import.meta.url),
      "utf8",
    );
    const commands = [
      ...runbook.matchAll(
        /^\s+(grep (?:-c )?'\^\{"table":"organization_settings"'.*)$/gm,
      ),
    ].map((match) => match[1] ?? "");
    const directory = mkdtempSync(join(tmpdir(), "qa-m23-w2-s8-web-"));
    try {
      const path = join(directory, "export.ndjson");
      writeFileSync(path, file, "utf8");
      const run = (command: string): string =>
        spawnSync(
          "bash",
          ["-c", command.replace("<export file>", `'${path}'`)],
          { encoding: "utf8" },
        ).stdout;
      const [count = "", encode = ""] = commands;
      return { count: run(count).trim(), encoded: run(encode) };
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }

  it("finds the settings record once, as the first member of its own line, whatever the name and the address hold", async () => {
    const hostile: OrganizationWorld = {
      ...PLAIN_WORLD,
      settings: {
        ...PLAIN_WORLD.settings,
        display_name: `x\n${FORGED}\r\n${FORGED}`,
        notification_address: FORGED,
      },
    };
    const blobClient = new StoreOfBlobs();

    const run = await runOver(new Map([[ACME.id, hostile]]), blobClient, []);
    const file = blobClient.fileUnder(ACME.id);
    const { count, encoded } = ranRunbookCommands(file);

    expect(run.status).toBe("ok");
    expect(
      file.split("\n").filter((line) => line.startsWith(ANCHOR)),
    ).toHaveLength(1);
    expect(
      file.split("\n").filter((line) => line.includes(ANCHOR)),
    ).toHaveLength(1);
    expect(file.endsWith("\n")).toBe(true);
    expect(count).toBe("1");
    const record = JSON.parse(
      Buffer.from(encoded, "base64").toString("utf8"),
    ) as {
      table: string;
      row: { organization_id: string; display_name: string };
    };
    expect(record.table).toBe("organization_settings");
    expect(record.row.organization_id).toBe(String(ACME.id));
    expect(record.row.display_name).toBe(hostile.settings.display_name);
    expect(encoded).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
  });

  it("finds exactly one for every organization's file in a run of several, and each decodes to its own organization's record", async () => {
    const blobClient = new StoreOfBlobs();
    const worlds = new Map([
      [LEMNARIA.id, PLAIN_WORLD],
      [ACME.id, OTHER_WORLD],
      [
        BETA.id,
        {
          ...PLAIN_WORLD,
          settings: { ...PLAIN_WORLD.settings, display_name: FORGED },
        },
      ],
    ]);

    await runOver(worlds, blobClient, []);

    for (const organization of worlds.keys()) {
      const { count, encoded } = ranRunbookCommands(
        blobClient.fileUnder(organization),
      );
      const record = JSON.parse(
        Buffer.from(encoded, "base64").toString("utf8"),
      ) as {
        row: { organization_id: string };
      };

      expect(count, String(organization)).toBe("1");
      expect(record.row.organization_id).toBe(String(organization));
    }
  });
});
