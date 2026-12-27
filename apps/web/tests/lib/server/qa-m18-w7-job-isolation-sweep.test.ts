import type {
  KitchenChangeStore,
  OrganizationDirectory,
  OrganizationId,
  PresetRowSource,
  PriceDashboardRowSource,
  RateLimitStore,
} from "@lemnaria/persistence";
import { UNBOUNDED_NIGHT } from "../../support/unbounded-night";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import fc from "fast-check";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as backupDesignsRoute } from "../../../src/app/api/cron/backup-designs/route";
import { GET as backupPresetsRoute } from "../../../src/app/api/cron/backup-presets/route";
import { GET as backupPriceDashboardRoute } from "../../../src/app/api/cron/backup-price-dashboard/route";
import { GET as pruneRateLimitsRoute } from "../../../src/app/api/cron/prune-rate-limits/route";
import { GET as staffChangeDigestRoute } from "../../../src/app/api/cron/staff-change-digest/route";
import { backupEveryOrganization } from "../../../src/lib/server/backup-designs";
import type {
  BackupBlobClient,
  DesignRowSource,
} from "../../../src/lib/server/backup-designs";
import { backupEveryOrganization as backupPresetsOfEveryOrganization } from "../../../src/lib/server/backup-presets";
import { backupPriceDashboardOfEveryManufacturer } from "../../../src/lib/server/backup-price-dashboard";
import { createFakeMailSender } from "../../../src/lib/server/mail/fake-mail-sender";
import { PUBLIC_ORIGIN_VARIABLE } from "../../../src/lib/server/public-origin-variable";
import { TRANSLATIONS_FILES_ONLY_FLAG } from "../../../src/lib/server/translations/files-only-flag";
import { runStaffChangeDigestForEveryManufacturer } from "../../../src/lib/server/staff/run-staff-change-digest-for-manufacturers";
import { pruneEveryOrganization } from "../../../src/lib/server/rate-limit/prune-rate-limits";
import { digestPortsOf } from "../../support/staff-digest-ports";
import { QUIET_PLATFORM_PRUNE_TARGET } from "../../support/quiet-platform-prune-target";
import { QUIET_SIGNUP_PRUNE_TARGET } from "../../support/quiet-signup-prune-target";
import type { OrganizationPruneLine } from "../../../src/lib/server/rate-limit/prune-rate-limits";
import type { StaffChangeDigestCopy } from "../../../src/i18n/content";
import {
  installJobWire,
  NO_ROWS,
  rowsOf,
} from "../../support/job-wire-database";
import {
  answerToWordsRead,
  isWordsRead,
} from "../../support/qa-m18-w7-translation-wire";
import type { WireQuery } from "../../support/scoped-executor-wire";
import { useOrganizationDirectory } from "../../support/request-world";
import { ACME } from "./organization/directory-for-tests";

/**
 * M18 W7 C1.1 (slice A2), swept: with 2 to 4 test organizations listed in a random order, and one injected failure of a
 * random kind in a random one of them, every other organization is done, the failed one is named by id in the result
 * and on a line (and no other organization is), and the run never answers `ok`, `pruned` or `done`. The three jobs run
 * as their own functions on fakes (store, row source, export) and, for the echo, as their cron routes over the job wire,
 * where the route answers `503`. Listing none, or a listing that throws, is failure for each job. Seeded, so a red run
 * names the case that shrank. The presets backup and the staff-change digest (slice B1) are swept beside the other three;
 * the digest's own function writes no line (its route does), so its line assertion runs at the route.
 */
const FIXED_SEED = 18_070_002;
const RUNS = 40;
const CRON_SECRET = "cron-secret-for-isolation-sweep-3306";
const NOW = new Date("2026-12-14T03:00:00.000Z");
const TEXT_TYPE_ID = 25;
const INT_TYPE_ID = 23;
const MISMATCH = "context-mismatch";
const FIRST_TEST_ORGANIZATION = 3;
const LAST_SWEPT_ORGANIZATION = 400;

const edges = vi.hoisted(() => ({
  openScopedExecutor: vi.fn(),
  sender: undefined as unknown,
  put: vi.fn(),
  list: vi.fn(),
  del: vi.fn(),
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@lemnaria/persistence")>()),
  openScopedExecutor: edges.openScopedExecutor,
}));
vi.mock("@vercel/blob", () => ({
  put: edges.put,
  list: edges.list,
  del: edges.del,
}));
vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => ({ kind: "sender", sender: edges.sender }),
}));

/** Ids of 3 and up, 2 to 4 of them, in the order the directory lists them; a prefix of another id is likely. */
const organizationIds: fc.Arbitrary<OrganizationId[]> = fc
  .uniqueArray(
    fc.oneof(
      fc.integer({
        min: FIRST_TEST_ORGANIZATION,
        max: LAST_SWEPT_ORGANIZATION,
      }),
      fc.constantFrom(3, 30, 300, 33, 303),
    ),
    { minLength: 2, maxLength: 4 },
  )
  .map((ids) => ids as OrganizationId[]);

function failedOf(
  ids: readonly OrganizationId[],
  position: number,
): OrganizationId {
  const failed = ids[position % ids.length];
  if (failed === undefined) throw new Error("no organization is listed");
  return failed;
}

function organizationOf(id: OrganizationId) {
  return { ...ACME, id, slug: `org-${String(id)}` };
}

/**
 * The listing the jobs read. The digest also reads each organization's own entry from the host directory, which the
 * object answers though its type, the jobs' own, does not name it.
 */
function directoryListing(
  ids: readonly OrganizationId[],
): Pick<OrganizationDirectory, "listOrganizations"> {
  const hosts = new FakeOrganizationDirectory({
    organizations: ids.map(organizationOf),
    domains: [],
  });
  const listing = {
    listOrganizations: () => Promise.resolve(ids.map(organizationOf)),
    readHostDirectory: () => hosts.readHostDirectory(),
  };
  return listing;
}

/** What the sweep reads of a line: the organization it names, if it names one. */
interface LoggedLine {
  readonly organizationId?: unknown;
}

/** The lines a run wrote, as the objects they carry; a line that names no organization has no `organizationId`. */
interface LineSink {
  readonly written: LoggedLine[];
  namingOrganization(id: OrganizationId): LoggedLine[];
}

function sinkOfLines(): LineSink {
  const written: LoggedLine[] = [];
  const keep = (...parts: unknown[]) => {
    for (const part of parts) {
      if (typeof part === "object" && part !== null) {
        written.push(part as LoggedLine);
      } else if (typeof part === "string") {
        try {
          written.push(JSON.parse(part) as LoggedLine);
        } catch {
          // A label such as "[rate-limit]" is not a line.
        }
      }
    }
  };
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(keep);
  return {
    written,
    namingOrganization: (id) =>
      written.filter((line) => line.organizationId === id),
  };
}

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "https://lemnaria.example");
  // The test setup serves the files alone; the digest route here reads its words through the job executor.
  vi.stubEnv(TRANSLATIONS_FILES_ONLY_FLAG, "");
  edges.sender = createFakeMailSender();
  edges.openScopedExecutor.mockReset().mockImplementation(() => {
    throw new Error("a job reached the request path's executor");
  });
  edges.put
    .mockReset()
    .mockImplementation(
      async (_pathname: string, body: ReadableStream<Uint8Array>) => {
        await drain(body);
        return {};
      },
    );
  edges.list.mockReset().mockResolvedValue({ blobs: [] });
  edges.del.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function drain(body: ReadableStream<Uint8Array>): Promise<void> {
  const reader = body.getReader();
  for (;;) {
    const { done } = await reader.read();
    if (done) return;
  }
}

/** A blob client that keeps the pathnames it was given, and fails an upload under the prefix it is told to. */
class BlobsOfOneRun implements BackupBlobClient {
  readonly uploaded: string[] = [];

  constructor(private readonly failUnder?: string) {}

  async upload(
    pathname: string,
    body: ReadableStream<Uint8Array>,
  ): Promise<void> {
    await drain(body);
    if (this.failUnder !== undefined && pathname.startsWith(this.failUnder)) {
      throw new Error("the store refused the upload");
    }
    this.uploaded.push(pathname);
  }

  list(): Promise<{ pathname: string; uploadedAt: Date }[]> {
    return Promise.resolve([]);
  }

  delete(): Promise<void> {
    return Promise.resolve();
  }
}

/** What one job answers for one organization, reduced to what the sweep compares. */
interface OrganizationAnswer {
  readonly organizationId: OrganizationId;
  readonly status: string;
}

interface JobRun {
  readonly status: string;
  readonly organizations: readonly OrganizationAnswer[];
  /** The organizations whose work reached its own destination, as the job's fake records it. */
  readonly organizationsReached: ReadonlySet<OrganizationId>;
  readonly lines: LineSink;
}

interface JobUnderSweep {
  readonly name: string;
  readonly doneStatus: string;
  readonly failedStatus: string;
  /** What an organization that finished answers, when it is not the run's own `doneStatus`. */
  readonly organizationDoneStatus?: string;
  /** Whether the job's own function writes the lines (the digest's route does, and is swept below). */
  readonly writesLines: boolean;
  readonly kinds: readonly string[];
  run(
    ids: readonly OrganizationId[],
    failure: { failed: OrganizationId; kind: string } | undefined,
  ): Promise<JobRun>;
  runWithNone(
    listing: Pick<OrganizationDirectory, "listOrganizations">,
  ): Promise<{ status: string; organizations: readonly unknown[] }>;
}

const honestDesigns: DesignRowSource = {
  fetchDesignPage: () => Promise.resolve([]),
};

const designsJob: JobUnderSweep = {
  name: "the designs backup",
  doneStatus: "ok",
  failedStatus: "export-failed",
  writesLines: true,
  kinds: ["row-source", "export", "cannot-be-made"],
  async run(ids, failure) {
    const lines = sinkOfLines();
    const blobs = new BlobsOfOneRun(
      failure?.kind === "export"
        ? `backups/organizations/${String(failure.failed)}/designs/`
        : undefined,
    );
    const outcome = await backupEveryOrganization({
      directory: directoryListing(ids),
      rowSourceOf: (organization) => {
        if (organization !== failure?.failed) return honestDesigns;
        if (failure.kind === "cannot-be-made") {
          throw new Error("no connection");
        }
        if (failure.kind === "row-source") {
          return { fetchDesignPage: () => Promise.reject(new Error("down")) };
        }
        return honestDesigns;
      },
      blobClient: blobs,
      now: NOW,
      report: () => undefined,
    });
    return {
      status: outcome.status,
      organizations: outcome.organizations,
      organizationsReached: new Set(
        ids.filter((id) =>
          blobs.uploaded.some((pathname) =>
            pathname.startsWith(`backups/organizations/${String(id)}/designs/`),
          ),
        ),
      ),
      lines,
    };
  },
  runWithNone: (listing) =>
    backupEveryOrganization({
      directory: listing,
      rowSourceOf: () => honestDesigns,
      blobClient: new BlobsOfOneRun(),
      now: NOW,
      report: () => undefined,
    }),
};

function honestPriceDashboard(): PriceDashboardRowSource {
  const singleton = () => Promise.resolve({ revision: "1" });
  return {
    fetchVersionPage: () => Promise.resolve([]),
    fetchAvailabilityChangePage: () => Promise.resolve([]),
    fetchAvailabilityHead: singleton,
    fetchKitchenDefaults: singleton,
    fetchTranslationDraft: singleton,
    fetchTranslationVersionPage: () => Promise.resolve([]),
    fetchOrganizationSettings: singleton,
    findUnauditedTranslationVersions: () => Promise.resolve([]),
  } as unknown as PriceDashboardRowSource;
}

const priceDashboardJob: JobUnderSweep = {
  name: "the price dashboard backup",
  doneStatus: "ok",
  failedStatus: "export-failed",
  writesLines: true,
  kinds: ["row-source", "export", "cannot-be-made"],
  async run(ids, failure) {
    const lines = sinkOfLines();
    const blobs = new BlobsOfOneRun(
      failure?.kind === "export"
        ? `backups/organizations/${String(failure.failed)}/price-dashboard/`
        : undefined,
    );
    const run = await backupPriceDashboardOfEveryManufacturer({
      directory: directoryListing(ids),
      rowSourceOf: (organization) => {
        if (organization !== failure?.failed) return honestPriceDashboard();
        if (failure.kind === "cannot-be-made") {
          throw new Error("no connection");
        }
        if (failure.kind === "row-source") {
          return {
            ...honestPriceDashboard(),
            fetchAvailabilityHead: () => Promise.reject(new Error("down")),
          };
        }
        return honestPriceDashboard();
      },
      blobClient: blobs,
      now: NOW,
    });
    return {
      status: run.status,
      organizations: run.organizations,
      organizationsReached: new Set(
        ids.filter((id) =>
          blobs.uploaded.some((pathname) =>
            pathname.startsWith(
              `backups/organizations/${String(id)}/price-dashboard/`,
            ),
          ),
        ),
      ),
      lines,
    };
  },
  runWithNone: (listing) =>
    backupPriceDashboardOfEveryManufacturer({
      directory: listing,
      rowSourceOf: () => honestPriceDashboard(),
      blobClient: new BlobsOfOneRun(),
      now: NOW,
    }),
};

const NO_TOTALS = { buckets: 0, aboveFigure: 0, largestCount: 0 };

const pruneJob: JobUnderSweep = {
  name: "the rate-limit prune",
  doneStatus: "pruned",
  failedStatus: "failed",
  writesLines: true,
  kinds: ["store", "read", "cannot-be-made"],
  async run(ids, failure) {
    const lines = sinkOfLines();
    const prunedFor = new Set<OrganizationId>();
    const lineObjects: OrganizationPruneLine[] = [];
    const outcome = await pruneEveryOrganization({
      directory: directoryListing(ids),
      storeOf: (
        organization,
      ): Pick<RateLimitStore, "pruneExpired" | "totalsOfWindow"> => {
        if (
          organization === failure?.failed &&
          failure.kind === "cannot-be-made"
        ) {
          throw new Error("no connection");
        }
        const isFailing = organization === failure?.failed;
        return {
          pruneExpired: () => {
            if (isFailing && failure.kind === "store") {
              return Promise.reject(new Error("down"));
            }
            prunedFor.add(organization);
            return Promise.resolve(0);
          },
          totalsOfWindow: () =>
            isFailing && failure.kind === "read"
              ? Promise.reject(new Error("down"))
              : Promise.resolve(NO_TOTALS),
        };
      },
      instant: NOW,
      report: (line) => lineObjects.push(line),
      platform: QUIET_PLATFORM_PRUNE_TARGET,
      signUps: QUIET_SIGNUP_PRUNE_TARGET,
    });
    for (const line of lineObjects) {
      lines.written.push(line as unknown as LoggedLine);
    }
    return {
      status: outcome.status,
      organizations: outcome.organizations,
      organizationsReached: prunedFor,
      lines,
    };
  },
  runWithNone: (listing) =>
    pruneEveryOrganization({
      directory: listing,
      storeOf: () => ({
        pruneExpired: () => Promise.resolve(0),
        totalsOfWindow: () => Promise.resolve(NO_TOTALS),
      }),
      instant: NOW,
      report: () => undefined,
      platform: QUIET_PLATFORM_PRUNE_TARGET,
      signUps: QUIET_SIGNUP_PRUNE_TARGET,
    }),
};

const honestPresets: PresetRowSource = {
  fetchPresetPage: () => Promise.resolve([]),
};

const presetsJob: JobUnderSweep = {
  name: "the presets backup",
  doneStatus: "ok",
  failedStatus: "export-failed",
  writesLines: true,
  kinds: ["row-source", "export", "cannot-be-made"],
  async run(ids, failure) {
    const lines = sinkOfLines();
    const blobs = new BlobsOfOneRun(
      failure?.kind === "export"
        ? `backups/organizations/${String(failure.failed)}/presets/`
        : undefined,
    );
    const outcome = await backupPresetsOfEveryOrganization({
      directory: directoryListing(ids),
      rowSourceOf: (organization) => {
        if (organization !== failure?.failed) return honestPresets;
        if (failure.kind === "cannot-be-made") {
          throw new Error("no connection");
        }
        if (failure.kind === "row-source") {
          return { fetchPresetPage: () => Promise.reject(new Error("down")) };
        }
        return honestPresets;
      },
      blobClient: blobs,
      now: NOW,
    });
    return {
      status: outcome.status,
      organizations: outcome.organizations,
      organizationsReached: new Set(
        ids.filter((id) =>
          blobs.uploaded.some((pathname) =>
            pathname.startsWith(`backups/organizations/${String(id)}/presets/`),
          ),
        ),
      ),
      lines,
    };
  },
  runWithNone: (listing) =>
    backupPresetsOfEveryOrganization({
      directory: listing,
      rowSourceOf: () => honestPresets,
      blobClient: new BlobsOfOneRun(),
      now: NOW,
    }),
};

/** The digest never composes a message when no kitchen is eligible, so the words it is handed are never read. */
const UNUSED_COPY = {} as StaffChangeDigestCopy;
const DIGEST_DAY = "2026-12-14";

/** A kitchen change store with no kitchen eligible; it records the organizations whose day it claimed. */
function digestStoreOf(
  claimedFor: Set<OrganizationId>,
  organization: OrganizationId,
  failure: { failed: OrganizationId; kind: string } | undefined,
): KitchenChangeStore {
  const isFailing = failure?.failed === organization;
  return {
    markSeen: () =>
      Promise.reject(new Error("a job never marks a kitchen seen")),
    claimDigestDay: () => {
      if (isFailing && failure.kind === "claim") {
        return Promise.reject(new Error("down"));
      }
      claimedFor.add(organization);
      return Promise.resolve({ kind: "claimed", roundId: DIGEST_DAY });
    },
    listDigestEligible: () =>
      isFailing && failure.kind === "list"
        ? Promise.reject(new Error("down"))
        : Promise.resolve([]),
    recordDigested: () => Promise.resolve(),
  } as KitchenChangeStore;
}

const digestJob: JobUnderSweep = {
  name: "the staff-change digest",
  doneStatus: "done",
  failedStatus: "failed",
  organizationDoneStatus: "nothing-to-send",
  writesLines: false,
  kinds: ["claim", "list", "cannot-be-made"],
  async run(ids, failure) {
    const lines = sinkOfLines();
    const claimedFor = new Set<OrganizationId>();
    const outcome = await runStaffChangeDigestForEveryManufacturer({
      ...UNBOUNDED_NIGHT,
      directory: directoryListing(ids),
      portsOf: (organization) =>
        digestPortsOf(
          {
            organizationId: organization,
            openStore: () => {
              if (
                organization === failure?.failed &&
                failure.kind === "cannot-be-made"
              ) {
                throw new Error("no connection");
              }
              return digestStoreOf(claimedFor, organization, failure);
            },
            now: () => NOW,
            sender: createFakeMailSender(),
          },
          { copy: () => UNUSED_COPY },
        ),
    });
    return {
      status: outcome.status,
      organizations: outcome.organizations,
      organizationsReached: claimedFor,
      lines,
    };
  },
  runWithNone: (listing) =>
    runStaffChangeDigestForEveryManufacturer({
      ...UNBOUNDED_NIGHT,
      directory: listing,
      portsOf: () => {
        throw new Error("no organization is listed");
      },
    }),
};

describe.each([designsJob, priceDashboardJob, pruneJob, presetsJob, digestJob])(
  "$name over listed organizations with one injected failure (C1.1)",
  (job) => {
    it("leaves every other organization done, names the failed one by id on a line and in its result, and never answers done", async () => {
      await fc.assert(
        fc.asyncProperty(
          organizationIds,
          fc.nat(),
          fc.constantFrom(...job.kinds),
          async (ids, position, kind) => {
            const failed = failedOf(ids, position);

            const run = await job.run(ids, { failed, kind });

            expect(run.status).not.toBe(job.doneStatus);
            expect(run.status).toBe(job.failedStatus);
            expect(
              [
                ...run.organizations.map(
                  ({ organizationId }) => organizationId,
                ),
              ].sort((left, right) => left - right),
            ).toEqual([...ids].sort((left, right) => left - right));
            for (const answer of run.organizations) {
              expect(answer.status).toBe(
                answer.organizationId === failed
                  ? job.failedStatus
                  : (job.organizationDoneStatus ?? job.doneStatus),
              );
            }
            if (job.writesLines) {
              expect(
                run.lines.namingOrganization(failed).length,
              ).toBeGreaterThan(0);
            }
            for (const other of ids.filter((id) => id !== failed)) {
              expect(run.lines.namingOrganization(other)).toEqual([]);
              expect(run.organizationsReached.has(other)).toBe(true);
            }
          },
        ),
        { seed: FIXED_SEED, numRuns: RUNS },
      );
    });

    it("control: with no failure injected, every organization is done and the run is done", async () => {
      await fc.assert(
        fc.asyncProperty(organizationIds, async (ids) => {
          const run = await job.run(ids, undefined);

          expect(run.status).toBe(job.doneStatus);
          expect(run.organizations.map(({ status }) => status)).toEqual(
            run.organizations.map(
              () => job.organizationDoneStatus ?? job.doneStatus,
            ),
          );
        }),
        { seed: FIXED_SEED, numRuns: RUNS },
      );
    });

    it("answers failure for a listing of no organization, and for a listing that throws", async () => {
      sinkOfLines();

      const none = await job.runWithNone(directoryListing([]));
      const throwing = await job.runWithNone({
        listOrganizations: () => Promise.reject(new Error("directory down")),
      });

      for (const run of [none, throwing]) {
        expect(run.status).toBe(job.failedStatus);
        expect(run.organizations).toEqual([]);
      }
    });
  },
);

/** The echo on the cron routes, at the global `fetch`: the failure the unit fakes above cannot model (C1.3's reach). */
describe("each cron route answers 503 for an organization whose echo answers NULL, and finishes the others (C1.1, echo)", () => {
  const DESIGN_FIELDS = ["id", "organization_id"].map((name) => ({
    name,
    dataTypeID: TEXT_TYPE_ID,
  }));
  const SINGLETON_TABLES = [
    "catalogue_availability_head",
    "kitchen_defaults",
    "translation_draft",
    "organization_settings",
  ];
  const TOTALS = rowsOf(
    [
      { name: "buckets", dataTypeID: INT_TYPE_ID },
      { name: "above_figure", dataTypeID: INT_TYPE_ID },
      { name: "largest_count", dataTypeID: INT_TYPE_ID },
    ],
    [["0", "0", "0"]],
  );
  const REMOVED = rowsOf(
    [{ name: "removed", dataTypeID: INT_TYPE_ID }],
    [["0"]],
  );

  function answerForDesigns(query: WireQuery) {
    return query.query.includes("from designs")
      ? rowsOf(DESIGN_FIELDS, [])
      : NO_ROWS;
  }

  function answerForPriceDashboard({ query }: WireQuery) {
    const table = /\bfrom\s+(\w+)/.exec(query)?.[1] ?? "";
    return SINGLETON_TABLES.includes(table)
      ? rowsOf([{ name: "revision", dataTypeID: INT_TYPE_ID }], [["1"]])
      : NO_ROWS;
  }

  function answerForPrune(query: WireQuery) {
    return query.query.includes("above_figure") ? TOTALS : REMOVED;
  }

  function answerForPresets(query: WireQuery) {
    return query.query.includes("from presets")
      ? rowsOf([{ name: "id", dataTypeID: TEXT_TYPE_ID }], [])
      : NO_ROWS;
  }

  /** No kitchen is eligible: the day is claimed, read back as the day the statement bound, and nothing is listed. */
  function answerForDigest(wireQuery: WireQuery) {
    if (isWordsRead(wireQuery)) return answerToWordsRead(wireQuery);
    const { query, params } = wireQuery;
    return query.includes("sent_ms")
      ? rowsOf([{ name: "design_id", dataTypeID: TEXT_TYPE_ID }], [])
      : rowsOf(
          [{ name: "day_key", dataTypeID: TEXT_TYPE_ID }],
          [[String(params[1])]],
        );
  }

  /** The echo answers NULL for one organization and its own id for the rest. */
  function nullEchoFor(failed: OrganizationId) {
    return (asked: string): readonly (readonly (string | null)[])[] =>
      asked === String(failed) ? [[null]] : [[asked]];
  }

  interface RouteCase {
    readonly name: string;
    readonly doneStatus: string;
    readonly organizationDoneStatus?: string;
    readonly answerTo: (query: WireQuery) => ReturnType<typeof rowsOf>;
    call(): Promise<Response>;
  }

  function cronRequest(path: string): NextRequest {
    return new NextRequest(`https://deployment.example/api/cron/${path}`, {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });
  }

  const routes: readonly RouteCase[] = [
    {
      name: "backup-designs",
      doneStatus: "ok",
      answerTo: answerForDesigns,
      call: () => backupDesignsRoute(cronRequest("backup-designs")),
    },
    {
      name: "backup-price-dashboard",
      doneStatus: "ok",
      answerTo: answerForPriceDashboard,
      call: () =>
        backupPriceDashboardRoute(cronRequest("backup-price-dashboard")),
    },
    {
      name: "prune-rate-limits",
      doneStatus: "pruned",
      answerTo: answerForPrune,
      call: () => pruneRateLimitsRoute(cronRequest("prune-rate-limits")),
    },
    {
      name: "backup-presets",
      doneStatus: "ok",
      answerTo: answerForPresets,
      call: () => backupPresetsRoute(cronRequest("backup-presets")),
    },
    {
      name: "staff-change-digest",
      doneStatus: "done",
      organizationDoneStatus: "nothing-to-send",
      answerTo: answerForDigest,
      call: () => staffChangeDigestRoute(cronRequest("staff-change-digest")),
    },
  ];

  const DONE_STATUSES = ["ok", "pruned", "done"];

  it.each(routes)(
    "$name: 503, the failed organization named by id with its cause and on a line, every other organization done",
    async (route) => {
      await fc.assert(
        fc.asyncProperty(organizationIds, fc.nat(), async (ids, position) => {
          const failed = failedOf(ids, position);
          const lines = sinkOfLines();
          useOrganizationDirectory(
            directoryListing(ids) as OrganizationDirectory,
          );
          const wire = installJobWire({
            answerTo: route.answerTo as never,
            echoRowsOf: nullEchoFor(failed),
          });

          const response = await route.call();

          expect(response.status).toBe(503);
          const body = (await response.json()) as {
            status: string;
            organizations: {
              organizationId: number;
              status: string;
              failureCause?: string;
            }[];
          };
          expect(DONE_STATUSES).not.toContain(body.status);
          expect(body.organizations).toHaveLength(ids.length);
          for (const answer of body.organizations) {
            if (answer.organizationId === failed) {
              expect(answer.status).not.toBe(route.doneStatus);
              expect(answer.failureCause).toBe(MISMATCH);
            } else {
              expect(answer.status).toBe(
                route.organizationDoneStatus ?? route.doneStatus,
              );
              expect(answer.failureCause).toBeUndefined();
            }
          }
          expect(lines.namingOrganization(failed).length).toBeGreaterThan(0);
          for (const other of ids.filter((id) => id !== failed)) {
            expect(lines.namingOrganization(other)).toEqual([]);
            expect(wire.batchesOf(other).length).toBeGreaterThan(0);
          }
          expect(wire.batchesOf(failed)).toHaveLength(1);
        }),
        { seed: FIXED_SEED, numRuns: RUNS },
      );
    },
  );

  it.each(routes)(
    "$name: 503 for a directory that lists nobody, and for one that throws, with nothing sent to a database",
    async (route) => {
      for (const listing of [
        directoryListing([]),
        {
          listOrganizations: () => Promise.reject(new Error("directory down")),
        },
      ]) {
        sinkOfLines();
        useOrganizationDirectory(listing as OrganizationDirectory);
        const wire = installJobWire({ answerTo: route.answerTo as never });

        const response = await route.call();

        expect(response.status).toBe(503);
        expect(DONE_STATUSES).not.toContain(
          ((await response.json()) as { status: string }).status,
        );
        expect(wire.batches).toEqual([]);
      }
    },
  );
});
