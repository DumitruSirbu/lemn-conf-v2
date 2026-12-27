import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  NeonStatement,
  OrganizationId,
  ScopedExecutor,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as staffChangeDigest } from "../../../src/app/api/cron/staff-change-digest/route";
import {
  createFakeMailSender,
  type FakeMailSender,
} from "../../../src/lib/server/mail/fake-mail-sender";
import { MAIL_SETTINGS_DEADLINE_MS } from "../../../src/lib/server/organization/organization-settings-reader";
import { PUBLIC_ORIGIN_VARIABLE } from "../../../src/lib/server/public-origin-variable";
import { TRANSLATIONS_FILES_ONLY_FLAG } from "../../../src/lib/server/translations/files-only-flag";
import { installJobWire, rowsOf } from "../../support/job-wire-database";
import type { JobWire } from "../../support/job-wire-database";
import { problemsWithStatementList } from "../../support/qa-m18-w7-job-statement-checks";
import {
  batchesOf,
  recordRequests,
} from "../../support/qa-m18-w7-recorded-wire";
import {
  answerToWordsRead,
  isWordsRead,
} from "../../support/qa-m18-w7-translation-wire";
import { useOrganizationDirectory } from "../../support/request-world";
import type { WireQuery } from "../../support/scoped-executor-wire";
import { ACME, BETA } from "./organization/directory-for-tests";

/**
 * M18 W7 B1, the staff-change digest over `openJobScopedExecutor`, at the global `fetch` with the real kitchen change
 * store: C1.2 (the statement list: the claim with its read-back, the listing and the record are each one job-executor
 * transaction of a listed organization, every statement names and binds that organization, and the two organizations are
 * planted with different kitchens so a crossed store changes a result), C1.3 (an echo that answers `NULL`, another
 * organization's id, no row or two rows, and a context the database does not hold, fail that organization alone by its
 * code and a stable cause, with nothing more sent for it and no mail) and C1.5 (the request path's opener is replaced
 * by one that throws; the route no longer reads `getKitchenChangeStore`, which `markSeen` of the request path uses).
 * The mail and the public origin are the digest's other ports and are stood in for. The words are not: the real loader
 * reads them (M18 W7 C1.5), so the newest version's id and its texts are two more job-executor transactions of each
 * organization, answered here with an empty overlay, and the statement list below holds them to the same checks.
 *
 * The two-test-manufacturer arm on Neon is `qa-m18-w8a-digest-job-counts.live.test.ts` in the persistence package: a
 * round is keyed by `(organization_id, day_key)`, so both manufacturers claim one `day_key`.
 */
const edges = vi.hoisted(() => ({
  openScopedExecutor: vi.fn(),
  openJobScopedExecutor: vi.fn(),
  realOpenJobScopedExecutor: undefined as
    | typeof import("@lemnaria/persistence").openJobScopedExecutor
    | undefined,
  mail: { sender: undefined as unknown },
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/persistence")>();
  edges.realOpenJobScopedExecutor = original.openJobScopedExecutor;
  return {
    ...original,
    openScopedExecutor: edges.openScopedExecutor,
    openJobScopedExecutor: edges.openJobScopedExecutor,
  };
});
vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => ({ kind: "sender", sender: edges.mail.sender }),
}));

const CRON_SECRET = "cron-secret-for-the-digest-job-wire-6103";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const [FIRST, SECOND] = [ACME.id, BETA.id];
const LISTED = [String(FIRST), String(SECOND)];
const MISMATCH = "context-mismatch";
const TEXT_TYPE_ID = 25;
const INT_TYPE_ID = 23;
const BOOLEAN_TYPE_ID = 16;
const ECHO_TEXT = "current_setting('app.org_id', true) as organization_id";
const GUARD_TEXT = "is not distinct from";
const SET_CONFIG_TEXT = "set_config('app.org_id'";
const DESIGN_ID_LENGTH = 21;
const SENT_AT_MS = String(Date.parse("2026-10-18T10:00:00.000Z"));
const UPDATED_AT_MS = String(Date.parse("2026-10-19T10:00:00.000Z"));
const REVISION = "6";

/** The two organizations hold different numbers of eligible kitchens, so a store wired to the other changes a count. */
const KITCHENS_OF_FIRST = 2;
const KITCHENS_OF_SECOND = 1;
/** One transaction each for the claim and its read-back, the listing and the record. */
const DIGEST_BATCHES_PER_ORGANIZATION = 3;
/** The organization's own settings row, read before anything else so that the identity is known before the day is claimed. */
const SETTINGS_BATCHES_PER_ORGANIZATION = 1;
/** One for the newest translation version's id, one for that version's texts. */
const WORDS_BATCHES_PER_ORGANIZATION = 2;
/** Far longer than any wait the overlay makes of a hung read, so the run has surely met its deadline. */
const A_HUNG_READ_RUN_MS = 60_000;

/** Longer than the request path's 1000 ms wait for a version's texts, the longest of its deadlines. */
const LATER_THAN_EVERY_REQUEST_DEADLINE_MS = 1_100;

/** An organization refused at its context fails at its first read, the settings: the one executor of its job latches, so no
 *  words read, claim or later read is sent. */
const REFUSED_AT_THE_FIRST_BATCH = 1;
const BATCHES_PER_ORGANIZATION =
  SETTINGS_BATCHES_PER_ORGANIZATION +
  DIGEST_BATCHES_PER_ORGANIZATION +
  WORDS_BATCHES_PER_ORGANIZATION;
const EXPECTED_BATCHES = {
  [String(FIRST)]: BATCHES_PER_ORGANIZATION,
  [String(SECOND)]: BATCHES_PER_ORGANIZATION,
};

const KITCHEN_FIELDS = [
  "design_id",
  "kitchen_name",
  "customer_name",
  "reference",
  "sent_ms",
  "updated_ms",
  "revision",
].map((name) => ({ name, dataTypeID: TEXT_TYPE_ID }));

let sender: FakeMailSender;
let diagnosticLines: string[];

function listedDirectory(): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [ACME, BETA],
    domains: [],
  });
}

function silencedLines(): string[] {
  const lines: string[] = [];
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation((...written: unknown[]) => {
    lines.push(
      written
        .map((part) => (typeof part === "string" ? part : JSON.stringify(part)))
        .join(" "),
    );
  });
  return lines;
}

beforeEach(() => {
  diagnosticLines = silencedLines();
  useOrganizationDirectory(listedDirectory());
  sender = createFakeMailSender();
  edges.mail.sender = sender;
  const real = edges.realOpenJobScopedExecutor;
  if (real === undefined) {
    throw new Error("the persistence package was not loaded");
  }
  edges.openJobScopedExecutor.mockReset().mockImplementation(real);
  edges.openScopedExecutor.mockReset().mockImplementation(() => {
    throw new Error("a job reached the request path's executor");
  });
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "https://lemnaria.example");
  // The test setup serves the files alone; this suite reads the words through the job executor.
  vi.stubEnv(TRANSLATIONS_FILES_ONLY_FLAG, "");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(RUN_INSTANT);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function nightRequest(): NextRequest {
  return new NextRequest(
    "https://deployment.example/api/cron/staff-change-digest",
    { headers: { authorization: `Bearer ${CRON_SECRET}` } },
  );
}

function designIdOf(organization: string, index: number): string {
  return `kitchen-${organization}-${String(index)}`.padEnd(
    DESIGN_ID_LENGTH,
    "x",
  );
}

function kitchensOf(organization: string): string[][] {
  const count =
    organization === String(FIRST) ? KITCHENS_OF_FIRST : KITCHENS_OF_SECOND;
  return Array.from({ length: count }, (_, index) => [
    designIdOf(organization, index),
    `Kitchen ${organization}-${String(index)}`,
    `Customer ${organization}-${String(index)}`,
    `REF-${organization}-${String(index)}`,
    SENT_AT_MS,
    UPDATED_AT_MS,
    REVISION,
  ]);
}

/** What the store reads of each of its statements, for the organization the statement is bound to. */
function answerToTheDigest(query: WireQuery) {
  const text = query.query;
  const organization = String(query.params[0]);
  if (isWordsRead(query)) return answerToWordsRead(query);
  if (text.includes("is_claimed")) {
    return rowsOf(
      [
        { name: "is_claimed", dataTypeID: BOOLEAN_TYPE_ID },
        { name: "listed_rows", dataTypeID: INT_TYPE_ID },
        { name: "counted_rows", dataTypeID: INT_TYPE_ID },
        { name: "foreign_entries", dataTypeID: INT_TYPE_ID },
      ],
      [["t", String(kitchensOf(organization).length), "1", "0"]],
    );
  }
  if (text.includes("sent_ms"))
    return rowsOf(KITCHEN_FIELDS, kitchensOf(organization));
  const dayKey = [query.params[1]].map(String);
  return rowsOf([{ name: "day_key", dataTypeID: TEXT_TYPE_ID }], [dayKey]);
}

function stepOf(statements: readonly { readonly query: string }[]): string {
  const [first] = statements;
  if (first === undefined) return "none";
  if (first.query.includes("organization_settings")) return "settings";
  if (first.query.includes("translation_versions")) return "words";
  if (first.query.includes("sent_ms")) return "listing";
  return statements.length === 2 ? "claim and read-back" : "record";
}

interface AnsweredDigest {
  readonly status: string;
  readonly organizations: {
    organizationId: number;
    status: string;
    errorCode?: string;
    kitchenCount?: number;
    failureCause?: string;
  }[];
}

async function answeredBy(response: Response): Promise<AnsweredDigest> {
  return (await response.json()) as AnsweredDigest;
}

function expectEveryBatchToCarryTheEcho(
  wire: JobWire,
  organization: OrganizationId,
): void {
  const batches = wire.batchesOf(organization);
  expect(batches.length).toBeGreaterThan(0);
  for (const { statements } of batches) {
    expect(statements[0]).toContain(SET_CONFIG_TEXT);
    expect(statements[1]).toContain(GUARD_TEXT);
    expect(statements[2]).toContain(ECHO_TEXT);
  }
}

/** What the tests read of a line: the field they compare, and nothing the line holds beyond it. */
interface LoggedLine {
  readonly organizationId?: unknown;
}

/** The diagnostic lines the route wrote that name an organization, parsed from the label and the object it logs. */
function linesNaming(organization: OrganizationId): LoggedLine[] {
  return diagnosticLines.flatMap((line) => {
    const start = line.indexOf("{");
    if (start < 0) return [];
    try {
      const parsed = JSON.parse(line.slice(start)) as LoggedLine;
      return parsed.organizationId === organization ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

/** Makes the first listed organization's store over the second's executor, and the second's over the first's. */
function crossTheStores(): void {
  const original = edges.openJobScopedExecutor.getMockImplementation();
  const other = (organization: OrganizationId): OrganizationId =>
    organization === FIRST ? SECOND : FIRST;
  edges.openJobScopedExecutor.mockImplementation(
    (organization: OrganizationId, url?: string) =>
      (
        original as (
          organization: OrganizationId,
          url?: string,
        ) => ScopedExecutor<NeonStatement>
      )(other(organization), url),
  );
}

describe("the staff-change digest's statement list (C1.2)", () => {
  async function runOverTheWire() {
    installJobWire({ answerTo: answerToTheDigest });
    const requests = recordRequests();
    const response = await staffChangeDigest(nightRequest());
    return { response, batches: batchesOf(requests) };
  }

  it("sends every statement through the listed organization's own executor, naming and binding that organization, and counts each organization's own kitchens", async () => {
    const { response, batches } = await runOverTheWire();

    expect(response.status).toBe(200);
    const body = await answeredBy(response);
    expect(body.status).toBe("done");
    expect(body.organizations.map(({ kitchenCount }) => kitchenCount)).toEqual([
      KITCHENS_OF_FIRST,
      KITCHENS_OF_SECOND,
    ]);
    expect(
      problemsWithStatementList(batches, {
        listed: LISTED,
        batchCounts: EXPECTED_BATCHES,
      }),
    ).toEqual([]);
    expect(edges.openScopedExecutor).not.toHaveBeenCalled();
  });

  it("reads the settings, then the words, then sends the claim and its read-back together, then the listing, then the record, for each organization", async () => {
    const { batches } = await runOverTheWire();

    for (const organization of LISTED) {
      const steps = batches
        .filter((batch) => batch.organization === organization)
        .map(({ jobStatements }) => stepOf(jobStatements));
      expect(steps).toEqual([
        "settings",
        "words",
        "words",
        "claim and read-back",
        "listing",
        "record",
      ]);
    }
  });

  it("reads each organization's published words in two transactions of its own job executor, never through the request path", async () => {
    const { batches } = await runOverTheWire();

    for (const organization of LISTED) {
      const wordsBatches = batches
        .filter((batch) => batch.organization === organization)
        .filter(({ jobStatements }) =>
          jobStatements.some(({ query }) =>
            query.includes("translation_versions"),
          ),
        );
      expect(wordsBatches).toHaveLength(WORDS_BATCHES_PER_ORGANIZATION);
    }
    expect(edges.openScopedExecutor).not.toHaveBeenCalled();
  });

  it("sends one mail for each organization, naming its own kitchens", async () => {
    await runOverTheWire();

    expect(sender.sent).toHaveLength(LISTED.length);
    for (const organization of LISTED) {
      const mails = sender.sent.filter(({ text }) =>
        text.includes(`Customer ${organization}-0`),
      );
      expect(mails).toHaveLength(1);
    }
  });

  it("is red for a job whose stores are crossed between the two organizations", async () => {
    crossTheStores();

    const { response } = await runOverTheWire();

    // A swap leaves every batch consistent with its own context, so what names the fault is each organization's count.
    const body = await answeredBy(response);
    expect(
      body.organizations.map(({ kitchenCount }) => kitchenCount),
    ).not.toEqual([KITCHENS_OF_FIRST, KITCHENS_OF_SECOND]);
  });
});

describe("the digest's echo (C1.3)", () => {
  it("sends the guard second and the echo third in every transaction of every organization", async () => {
    const wire = installJobWire({ answerTo: answerToTheDigest });

    const response = await staffChangeDigest(nightRequest());

    expect(response.status).toBe(200);
    expectEveryBatchToCarryTheEcho(wire, FIRST);
    expectEveryBatchToCarryTheEcho(wire, SECOND);
  });

  it.each([
    [
      "NULL",
      (asked: string) => (asked === String(FIRST) ? [[null]] : [[asked]]),
    ],
    [
      "another organization's id",
      (asked: string) => [[asked === String(FIRST) ? String(SECOND) : asked]],
    ],
    ["no row", (asked: string) => (asked === String(FIRST) ? [] : [[asked]])],
    [
      "two rows",
      (asked: string) =>
        asked === String(FIRST) ? [[asked], [asked]] : [[asked]],
    ],
  ])(
    "answers 503 naming the organization whose echo answers %s by its code and cause, sends it no mail and nothing more, and finishes the other",
    async (_name, echoRowsOf) => {
      const wire = installJobWire({ echoRowsOf, answerTo: answerToTheDigest });

      const response = await staffChangeDigest(nightRequest());

      expect(response.status).toBe(503);
      const body = await answeredBy(response);
      expect(body.status).toBe("failed");
      expect(body.organizations).toEqual([
        {
          organizationId: FIRST,
          status: "failed",
          errorCode: "DIGEST_SETTINGS_UNAVAILABLE",
          failureCause: MISMATCH,
        },
        {
          organizationId: SECOND,
          status: "sent",
          kitchenCount: KITCHENS_OF_SECOND,
        },
      ]);
      expect(wire.batchesOf(FIRST)).toHaveLength(REFUSED_AT_THE_FIRST_BATCH);
      expect(sender.sent).toHaveLength(1);
      expect(linesNaming(FIRST)).toContainEqual(
        expect.objectContaining({
          organizationId: FIRST,
          status: "failed",
          failureCause: MISMATCH,
        }),
      );
      expect(linesNaming(SECOND)).toEqual([]);
    },
  );

  it("aborts the first transaction of an organization whose context the database does not hold, so none of its statements is applied and the other's is", async () => {
    const wire = installJobWire({
      contextHeldBy: (organization) =>
        organization === String(FIRST) ? null : organization,
      answerTo: answerToTheDigest,
    });

    const response = await staffChangeDigest(nightRequest());

    expect(response.status).toBe(503);
    const body = await answeredBy(response);
    expect(body.organizations[0]).toMatchObject({
      organizationId: FIRST,
      status: "failed",
      failureCause: MISMATCH,
    });
    expect(body.organizations[1]).toMatchObject({
      organizationId: SECOND,
      status: "sent",
    });
    expect(wire.batchesOf(FIRST)).toHaveLength(REFUSED_AT_THE_FIRST_BATCH);
    expect(wire.batchesOf(FIRST).every(({ isApplied }) => !isApplied)).toBe(
      true,
    );
    expect(wire.appliedOf(FIRST)).toEqual([]);
    expect(wire.appliedOf(SECOND).length).toBeGreaterThan(0);
  });

  it.each([
    [
      "the listing",
      SETTINGS_BATCHES_PER_ORGANIZATION + WORDS_BATCHES_PER_ORGANIZATION + 2,
      "DIGEST_LIST_FAILED",
      SETTINGS_BATCHES_PER_ORGANIZATION + WORDS_BATCHES_PER_ORGANIZATION + 2,
      0,
    ],
    [
      "the record, after the mail went",
      SETTINGS_BATCHES_PER_ORGANIZATION + WORDS_BATCHES_PER_ORGANIZATION + 3,
      "DIGEST_RECORD_FAILED",
      SETTINGS_BATCHES_PER_ORGANIZATION + WORDS_BATCHES_PER_ORGANIZATION + 3,
      1,
    ],
  ])(
    "fails the organization whose context is lost at %s by its code and cause, and does not send that transaction again",
    async (_step, refusedTransaction, errorCode, batchesSent, mailsSent) => {
      const seen = new Map<string, number>();
      const wire = installJobWire({
        contextHeldBy: (organization) => {
          const count = (seen.get(organization) ?? 0) + 1;
          seen.set(organization, count);
          return organization === String(FIRST) && count === refusedTransaction
            ? null
            : organization;
        },
        answerTo: answerToTheDigest,
      });

      const response = await staffChangeDigest(nightRequest());

      expect(response.status).toBe(503);
      const body = await answeredBy(response);
      expect(body.organizations[0]).toMatchObject({
        organizationId: FIRST,
        status: "failed",
        errorCode,
        failureCause: MISMATCH,
      });
      expect(body.organizations[1]).toMatchObject({
        organizationId: SECOND,
        status: "sent",
      });
      expect(wire.batchesOf(FIRST)).toHaveLength(batchesSent);
      expect(wire.batchesOf(FIRST).at(-1)).toMatchObject({ isApplied: false });
      expect(sender.sent).toHaveLength(mailsSent + 1);
    },
  );

  it.each([
    ["the first", 1],
    ["the second", 2],
  ])(
    "fails the organization whose context is lost at %s of its words transactions before any claim, sends it no mail and marks nothing, and finishes the other",
    async (_which, refusedWordsTransaction) => {
      const seen = new Map<string, number>();
      const wire = installJobWire({
        contextHeldBy: (organization) => {
          const count = (seen.get(organization) ?? 0) + 1;
          seen.set(organization, count);
          return organization === String(FIRST) &&
            count ===
              SETTINGS_BATCHES_PER_ORGANIZATION + refusedWordsTransaction
            ? null
            : organization;
        },
        answerTo: answerToTheDigest,
      });

      const response = await staffChangeDigest(nightRequest());

      expect(response.status).toBe(503);
      const body = await answeredBy(response);
      expect(body.organizations[0]).toEqual({
        organizationId: FIRST,
        status: "failed",
        errorCode: "DIGEST_COMPOSE_FAILED",
        failureCause: MISMATCH,
      });
      expect(body.organizations[1]).toMatchObject({
        organizationId: SECOND,
        status: "sent",
      });
      const batchesOfFirst = wire.batchesOf(FIRST);
      expect(batchesOfFirst).toHaveLength(
        SETTINGS_BATCHES_PER_ORGANIZATION + refusedWordsTransaction,
      );
      for (const { statements } of batchesOfFirst.slice(
        SETTINGS_BATCHES_PER_ORGANIZATION,
      )) {
        expect(
          statements.some((text) => text.includes("translation_versions")),
        ).toBe(true);
      }
      expect(batchesOfFirst.at(-1)).toMatchObject({ isApplied: false });
      expect(
        wire.appliedOf(FIRST).filter((text) => text.includes("insert into")),
      ).toEqual([]);
      expect(sender.sent).toHaveLength(1);
    },
  );

  it.each([
    ["the first", 1],
    ["the second", 2],
  ])(
    "fails the organization whose refusal of %s of its words transactions arrives after the request path's deadlines, before any claim, and sends it no mail",
    async (_which, refusedWordsTransaction) => {
      const seen = new Map<string, number>();
      const wire = installJobWire({
        contextHeldBy: (organization) => {
          const count = (seen.get(organization) ?? 0) + 1;
          seen.set(organization, count);
          return organization === String(FIRST) &&
            count ===
              SETTINGS_BATCHES_PER_ORGANIZATION + refusedWordsTransaction
            ? null
            : organization;
        },
        replyDelayMsOf: (organization, batchNumber) =>
          organization === String(FIRST) &&
          batchNumber ===
            SETTINGS_BATCHES_PER_ORGANIZATION + refusedWordsTransaction
            ? LATER_THAN_EVERY_REQUEST_DEADLINE_MS
            : 0,
        answerTo: answerToTheDigest,
      });

      const response = await staffChangeDigest(nightRequest());

      expect(response.status).toBe(503);
      const body = await answeredBy(response);
      expect(body.organizations[0]).toEqual({
        organizationId: FIRST,
        status: "failed",
        errorCode: "DIGEST_COMPOSE_FAILED",
        failureCause: MISMATCH,
      });
      expect(body.organizations[1]).toMatchObject({
        organizationId: SECOND,
        status: "sent",
      });
      expect(wire.batchesOf(FIRST)).toHaveLength(
        SETTINGS_BATCHES_PER_ORGANIZATION + refusedWordsTransaction,
      );
      expect(
        wire.appliedOf(FIRST).filter((text) => text.includes("insert into")),
      ).toEqual([]);
      expect(sender.sent).toHaveLength(1);
    },
  );

  it("fails only the organization whose words read hangs, by its code and the cause wording-timeout, before any claim, and finishes the other", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(RUN_INSTANT);
    const wire = installJobWire({
      replyDelayMsOf: (organization, batchNumber) =>
        organization === String(FIRST) &&
        batchNumber === SETTINGS_BATCHES_PER_ORGANIZATION + 1
          ? Number.POSITIVE_INFINITY
          : 0,
      answerTo: answerToTheDigest,
    });

    const pending = staffChangeDigest(nightRequest());
    await vi.advanceTimersByTimeAsync(A_HUNG_READ_RUN_MS);
    const response = await pending;

    expect(response.status).toBe(503);
    const body = await answeredBy(response);
    expect(body.organizations[0]).toEqual({
      organizationId: FIRST,
      status: "failed",
      errorCode: "DIGEST_COMPOSE_FAILED",
      failureCause: "wording-timeout",
    });
    expect(body.organizations[1]).toMatchObject({
      organizationId: SECOND,
      status: "sent",
    });
    expect(wire.batchesOf(FIRST)).toHaveLength(
      SETTINGS_BATCHES_PER_ORGANIZATION + 1,
    );
    expect(
      wire.appliedOf(FIRST).filter((text) => text.includes("insert into")),
    ).toEqual([]);
    expect(sender.sent).toHaveLength(1);
    expect(linesNaming(FIRST)).toContainEqual(
      expect.objectContaining({
        organizationId: FIRST,
        status: "failed",
        failureCause: "wording-timeout",
      }),
    );
    expect(linesNaming(SECOND)).toEqual([]);
  });

  it("fails only the organization whose settings read hangs, by DIGEST_SETTINGS_UNAVAILABLE after the settings deadline, before any claim, and finishes the other", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(RUN_INSTANT);
    const wire = installJobWire({
      replyDelayMsOf: (organization, batchNumber) =>
        organization === String(FIRST) && batchNumber === 1
          ? Number.POSITIVE_INFINITY
          : 0,
      answerTo: answerToTheDigest,
    });

    const pending = staffChangeDigest(nightRequest());
    await vi.advanceTimersByTimeAsync(MAIL_SETTINGS_DEADLINE_MS);
    const response = await pending;

    expect(response.status).toBe(503);
    const body = await answeredBy(response);
    expect(body.organizations[0]).toEqual({
      organizationId: FIRST,
      status: "failed",
      errorCode: "DIGEST_SETTINGS_UNAVAILABLE",
    });
    expect(body.organizations[1]).toMatchObject({
      organizationId: SECOND,
      status: "sent",
    });
    expect(wire.batchesOf(FIRST)).toHaveLength(REFUSED_AT_THE_FIRST_BATCH);
    // The read itself is the only thing the first organization's connection was asked: no words, claim or record.
    expect(wire.appliedOf(FIRST)).toHaveLength(1);
    expect(wire.appliedOf(FIRST)[0]).toContain("from organization_settings");
    expect(sender.sent).toHaveLength(1);
  });

  it("names no cause for a run whose organizations all finished", async () => {
    installJobWire({ answerTo: answerToTheDigest });

    const response = await staffChangeDigest(nightRequest());

    const body = await answeredBy(response);
    for (const organization of body.organizations) {
      expect(organization).not.toHaveProperty("failureCause");
    }
    expect(diagnosticLines).toEqual([]);
  });
});
