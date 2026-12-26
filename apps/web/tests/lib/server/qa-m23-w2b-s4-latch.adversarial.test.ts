import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { OrganizationId } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as staffChangeDigest } from "../../../src/app/api/cron/staff-change-digest/route";
import {
  createFakeMailSender,
  type FakeMailSender,
} from "../../../src/lib/server/mail/fake-mail-sender";
import { PUBLIC_ORIGIN_VARIABLE } from "../../../src/lib/server/public-origin-variable";
import { TRANSLATIONS_FILES_ONLY_FLAG } from "../../../src/lib/server/translations/files-only-flag";
import { installJobWire, rowsOf } from "../../support/job-wire-database";
import type { JobWire } from "../../support/job-wire-database";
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
const BATCHES_PER_ORGANIZATION =
  SETTINGS_BATCHES_PER_ORGANIZATION +
  DIGEST_BATCHES_PER_ORGANIZATION +
  WORDS_BATCHES_PER_ORGANIZATION;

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
  silencedLines();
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

describe("a refusal of the job's context at each step of an organization's run, in every order (M23 W2b S4, attack 5)", () => {
  /** The batches an organization's run sends, in order: its settings, the words' two reads, the claim with its read-back, the listing, the record. */
  const STEPS = [
    { batch: 1, code: "DIGEST_SETTINGS_UNAVAILABLE", mailsOfFirst: 0 },
    { batch: 2, code: "DIGEST_COMPOSE_FAILED", mailsOfFirst: 0 },
    { batch: 3, code: "DIGEST_COMPOSE_FAILED", mailsOfFirst: 0 },
    { batch: 4, code: "DIGEST_CLAIM_FAILED", mailsOfFirst: 0 },
    { batch: 5, code: "DIGEST_LIST_FAILED", mailsOfFirst: 0 },
    { batch: 6, code: "DIGEST_RECORD_FAILED", mailsOfFirst: 1 },
  ] as const;

  it.each(STEPS)(
    "a context lost at transaction $batch fails the first organization by $code with the cause, sends nothing more for it, and finishes the second",
    async ({ batch, code, mailsOfFirst }) => {
      const seen = new Map<string, number>();
      const wire = installJobWire({
        contextHeldBy: (organization) => {
          const count = (seen.get(organization) ?? 0) + 1;
          seen.set(organization, count);
          return organization === String(FIRST) && count === batch
            ? null
            : organization;
        },
        answerTo: answerToTheDigest,
      });

      const response = await staffChangeDigest(nightRequest());

      expect(response.status).toBe(503);
      const body = await answeredBy(response);
      expect(body.organizations).toEqual([
        {
          organizationId: FIRST,
          status: "failed",
          errorCode: code,
          failureCause: MISMATCH,
        },
        {
          organizationId: SECOND,
          status: "sent",
          kitchenCount: KITCHENS_OF_SECOND,
        },
      ]);
      expect(wire.batchesOf(FIRST)).toHaveLength(batch);
      expect(wire.batchesOf(FIRST).at(-1)).toMatchObject({ isApplied: false });
      expect(sender.sent).toHaveLength(mailsOfFirst + 1);
      if (batch < 4) {
        expect(
          wire.appliedOf(FIRST).filter((text) => text.includes("insert into")),
        ).toEqual([]);
      }
      expect(wire.batchesOf(SECOND)).toHaveLength(BATCHES_PER_ORGANIZATION);
    },
  );

  it.each(STEPS)(
    "the same loss at transaction $batch, for both organizations, fails both and sends no mail that the step before it did not send",
    async ({ batch, code, mailsOfFirst }) => {
      const seen = new Map<string, number>();
      const wire = installJobWire({
        contextHeldBy: (organization) => {
          const count = (seen.get(organization) ?? 0) + 1;
          seen.set(organization, count);
          return count === batch ? null : organization;
        },
        answerTo: answerToTheDigest,
      });

      const response = await staffChangeDigest(nightRequest());

      const body = await answeredBy(response);
      expect(
        body.organizations.map(({ errorCode, failureCause }) => [
          errorCode,
          failureCause,
        ]),
      ).toEqual([
        [code, MISMATCH],
        [code, MISMATCH],
      ]);
      expect(wire.batchesOf(FIRST)).toHaveLength(batch);
      expect(wire.batchesOf(SECOND)).toHaveLength(batch);
      expect(sender.sent).toHaveLength(2 * mailsOfFirst);
    },
  );

  it("is not carried from one organization to the next: the second's own executor reads back its own id after the first was refused", async () => {
    const seen = new Map<string, number>();
    const wire = installJobWire({
      contextHeldBy: (organization) => {
        const count = (seen.get(organization) ?? 0) + 1;
        seen.set(organization, count);
        return organization === String(FIRST) && count === 1
          ? null
          : organization;
      },
      answerTo: answerToTheDigest,
    });

    await staffChangeDigest(nightRequest());

    expectEveryBatchToCarryTheEcho(wire, SECOND);
    expect(wire.appliedOf(SECOND).length).toBeGreaterThan(0);
  });
});
