// Against the application database, as the application role, after migration 0054 (M18 W8b-9, plan decision D5): what the five guarded upserts and the one targetless `on conflict do nothing` answer when organization A's statement names a key organization B holds. The statements are the stores' own builders, sent through the scoped executor (which sets A's context), against rows the owner planted for B. Under row-level security a conflict on a row A cannot see raises 42501 where the guard used to leave it alone, and the executor calls every 42501 `unavailable`. A site whose statement takes its rows from a `select` over A's own designs reaches no conflict for B's design id at all, so the proof for it is the absence of an error and an untouched B row. Every B row is read back by the owner as `row_to_json` before and after: a cross-organization write must not land.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DashboardStoreError } from "../src/m10-ports.js";
import { NeonPriceNoticeStore } from "../src/neon-price-notice-store.js";
import { NeonRateLimitStore } from "../src/neon-rate-limit-store.js";
import { openDatabase } from "../src/open-database.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { RateLimitStoreError } from "../src/rate-limit-store.js";
import { storeThumbnailStatement } from "../src/design-thumbnail-statements.js";
import { markSeenStatement } from "../src/kitchen-change-statements.js";
import {
  isMarkerHeldStatement,
  recordAcknowledgedStatement,
  recordIfAbsentStatement,
} from "../src/price-notice-statements.js";
import { upsertHitsStatement } from "../src/rate-limit-statements.js";
import {
  openScopedExecutor,
  ScopedExecutorError,
} from "../src/scoped-executor.js";
import { prepareStaffAuditRecord } from "../src/staff-audit-store.js";
import { saveStatusStatement } from "../src/staff-kitchen-actions-statements.js";
import { INSUFFICIENT_PRIVILEGE } from "./support/application-role-transactions.js";
import { idOf, sha256Of } from "./support/m18-rehearsal-plants.js";
import type { PlantedOrganization } from "./support/m18-rehearsal-plants.js";
import { plantPair, removePair } from "./support/planted-organization-pair.js";
import type { PlantedPair } from "./support/planted-organization-pair.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";
import type { TwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] the guarded upserts under row-level security as the application role (M18 W8b-9): " +
      "DATABASE_URL, which this file needs to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "rls-on-conflict";
const SLUG_MARKER = "w8b-rls-conflict-";
const SETUP_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 60_000;
const IDLE_LIFETIMES = { client: 3600, operator: 3600, administrator: 3600 };
/** The window of the counter row the owner plants for B: whole milliseconds, so A's hit can name the same key exactly. */
const WINDOW_START = "2001-02-03T00:00:00.000Z";
const WINDOW_END = "2001-02-03T01:00:00.000Z";
const PLANTED_HITS = 7;

describe.skipIf(!hasLiveDatabase)(
  "ON CONFLICT under row-level security as the application role (application database)",
  () => {
    let connections: TwoRoleConnections;
    let pair: PlantedPair;
    let ownerUrlToClean: string | undefined;
    let counterKey: string;

    beforeAll(async () => {
      connections = await requireTwoRoleConnections(LABEL);
      ownerUrlToClean = connections.ownerUrl;
      pair = await plantPair(connections.ownerUrl, SLUG_MARKER, { a: 6, b: 9 });
      counterKey = sha256Of(pair.b, "conflict-counter");
      const owner = openDatabase(connections.ownerUrl);
      await owner.transaction((transaction) => [
        transaction.query(
          `update accounts set role = 'operator' where id = $1 and organization_id = $2`,
          [idOf(pair.a, "account"), pair.a.id],
        ),
        transaction.query(
          `insert into rate_limit_counters (organization_id, bucket_key, window_start, window_end, hits)
           values ($1, $2, $3, $4, $5)`,
          [pair.b.id, counterKey, WINDOW_START, WINDOW_END, PLANTED_HITS],
        ),
      ]);
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      if (ownerUrlToClean !== undefined) {
        await removePair(ownerUrlToClean, SLUG_MARKER);
      }
    }, SETUP_TIMEOUT_MS);

    describe("a conflict the statement can reach: A names a key B holds (measured, then judged against D5)", () => {
      /**
       * Each site is sent twice, in two tests with different jobs. The first records what happened and holds the line
       * that matters whatever it was: B's row is byte-identical. The second states D5's inference, that PostgreSQL
       * raises 42501 on the update path and the executor calls it `unavailable`; if the server evaluates the guard's
       * `where` before the policy check, B's row is skipped, nothing is raised, and only the second test is red: a
       * measurement that falsifies D5, with the first test's printed answer saying what the site answered instead.
       */
      interface ConflictSite {
        readonly name: string;
        readonly table: string;
        readonly keyColumn: string;
        readonly key: () => string;
        readonly send: () => Promise<unknown>;
        readonly isD5Answer: (failure: unknown) => boolean;
      }

      const sites: readonly ConflictSite[] = [
        {
          name: "price notice acknowledgement, through the executor",
          table: "design_price_notices",
          keyColumn: "design_id",
          key: () => idOf(pair.b, "design1"),
          send: () =>
            executorOf(pair.a).queryOne(
              (scope) =>
                recordAcknowledgedStatement(
                  scope,
                  acknowledgementOf(idOf(pair.b, "design1")),
                ),
              { repeat: "never" },
            ),
          isD5Answer: isUnavailableOnInsufficientPrivilege,
        },
        {
          name: "price notice acknowledgement, through the store",
          table: "design_price_notices",
          keyColumn: "design_id",
          key: () => idOf(pair.b, "design1"),
          send: () =>
            new NeonPriceNoticeStore(executorOf(pair.a)).recordAcknowledged(
              idOf(pair.b, "design1"),
              { versionId: idOf(pair.a, "version"), availabilityRevision: "0" },
            ),
          isD5Answer: (failure) =>
            failure instanceof DashboardStoreError &&
            failure.failure === "unavailable",
        },
        {
          name: "rate-limit hit, through the executor",
          table: "rate_limit_counters",
          keyColumn: "bucket_key",
          key: () => counterKey,
          send: () =>
            executorOf(pair.a).queryOne(
              (scope) =>
                upsertHitsStatement(scope, {
                  keys: [counterKey],
                  starts: [WINDOW_START],
                  ends: [WINDOW_END],
                }),
              { repeat: "never" },
            ),
          isD5Answer: isUnavailableOnInsufficientPrivilege,
        },
        {
          name: "rate-limit hit, through the store",
          table: "rate_limit_counters",
          keyColumn: "bucket_key",
          key: () => counterKey,
          send: () =>
            new NeonRateLimitStore(executorOf(pair.a)).recordHits([
              { key: counterKey, window: counterWindow() },
            ]),
          isD5Answer: (failure) => failure instanceof RateLimitStoreError,
        },
      ];

      it.each(sites.map((site) => [site.name, site] as const))(
        "%s: B's row is byte-identical, whatever the answer, and the answer is recorded",
        async (_name, site) => {
          const before = await ownerRowOf(
            site.table,
            site.keyColumn,
            site.key(),
          );

          const outcome = await outcomeOf(site.send);

          console.info(`[${LABEL}] ${site.name}: ${JSON.stringify(outcome)}`);
          expect(await ownerRowOf(site.table, site.keyColumn, site.key())).toBe(
            before,
          );
        },
        TEST_TIMEOUT_MS,
      );

      it.each(sites.map((site) => [site.name, site] as const))(
        "%s: D5 holds, the update path raises and the answer is unavailable (red means D5's inference is falsified)",
        async (_name, site) => {
          const failure = await site.send().then(
            () => undefined,
            (refusal: unknown) => refusal,
          );

          expect(site.isD5Answer(failure)).toBe(true);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "the same acknowledgement under B's own context, naming B's own design, is accepted (the control): the update path is reachable",
        async () => {
          const designId = idOf(pair.b, "design1");
          const store = new NeonPriceNoticeStore(executorOf(pair.b));

          const result = await store.recordAcknowledged(designId, {
            versionId: idOf(pair.b, "version"),
            availabilityRevision: "0",
          });

          expect(result.kind).toBe("ok");
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "the same hit under B's own context counts it (the control): B's counter rises from 7 to 8",
        async () => {
          const store = new NeonRateLimitStore(executorOf(pair.b));

          const counts = await store.recordHits([
            { key: counterKey, window: counterWindow() },
          ]);

          expect(counts).toEqual([PLANTED_HITS + 1]);
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("a targetless ON CONFLICT DO NOTHING on a global key (D5: measured once)", () => {
      it(
        "price notice first-open marker: no error, nothing inserted, B's marker byte-identical, and A is told it holds no marker",
        async () => {
          const designId = idOf(pair.b, "design1");
          const before = await ownerRowOf(
            "design_price_notices",
            "design_id",
            designId,
          );

          const [inserted, held] = await executorOf(pair.a).queryAll(
            (scope) => [
              recordIfAbsentStatement(scope, acknowledgementOf(designId)),
              isMarkerHeldStatement(scope, designId),
            ],
            { repeat: "never" },
          );

          expect(inserted).toEqual([]);
          expect(held?.[0]?.["is_marker_held"]).toBe(false);
          expect(
            await ownerRowOf("design_price_notices", "design_id", designId),
          ).toBe(before);
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("sites whose rows come from A's own designs: B's design id reaches no conflict, so there is no error and no write", () => {
      it(
        "thumbnail: A's store of a picture for B's design matches no design of A, answers not matched, and B's thumbnail is byte-identical",
        async () => {
          const designId = idOf(pair.b, "design1");
          const before = await ownerRowOf(
            "design_thumbnails",
            "design_id",
            designId,
          );

          const rows = await executorOf(pair.a).queryOne((scope) =>
            storeThumbnailStatement(scope, {
              designId,
              credential: {
                kind: "account",
                accountId: idOf(pair.a, "account"),
              },
              revision: "2",
              imageHex: "89504e470d0a1a0a",
              imageType: "image/png",
            }),
          );

          expect(rows[0]?.["is_matched"]).toBe(false);
          expect(
            await ownerRowOf("design_thumbnails", "design_id", designId),
          ).toBe(before);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "staff seen mark: with A's live operator session, B's design is not visible, nothing is marked or audited, and B's seen row is byte-identical",
        async () => {
          const designId = idOf(pair.b, "design1");
          const before = await ownerRowOf(
            "design_staff_seen",
            "design_id",
            designId,
          );
          const audit = prepareStaffAuditRecord({
            sessionTokenHash: sha256Of(pair.a, "session"),
            idleLifetimeSeconds: IDLE_LIFETIMES,
            entry: { action: "kitchen-seen", detail: {} },
            designId,
            subjectAccountId: null,
          });

          const rows = await executorOf(pair.a).queryOne(
            (scope) =>
              markSeenStatement(scope, {
                designId,
                displayedRevision: "1",
                audit,
                visibility: "sent-or-owned",
              }),
            { repeat: "never" },
          );

          expect(rows[0]).toMatchObject({
            is_session_live: true,
            is_kitchen_visible: false,
            marked_rows: 0,
            audited_rows: 0,
          });
          expect(
            await ownerRowOf("design_staff_seen", "design_id", designId),
          ).toBe(before);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "staff status save: with A's live session, B's design is refused by the statement's own kitchen check (22003), never by row security, and B's state row is byte-identical",
        async () => {
          const designId = idOf(pair.b, "design1");
          const before = await ownerRowOf(
            "design_request_states",
            "design_id",
            designId,
          );

          const failure = await failureOf(() =>
            executorOf(pair.a).queryOne(
              (scope) =>
                saveStatusStatement(scope, {
                  designId,
                  status: "contacted",
                  expectedStored: null,
                  session: {
                    sessionTokenHash: sha256Of(pair.a, "session"),
                    idleLifetimeSeconds: IDLE_LIFETIMES,
                  },
                  visibility: "sent-or-owned",
                }),
              { repeat: "never" },
            ),
          );

          expect(failure).toBeInstanceOf(ScopedExecutorError);
          expect((failure as ScopedExecutorError).failure).toBe("database");
          expect(causeCodeOf(failure)).toBe("22003");
          expect(
            await ownerRowOf("design_request_states", "design_id", designId),
          ).toBe(before);
        },
        TEST_TIMEOUT_MS,
      );
    });

    /** A's pair: the version A's own price book holds and a revision at or below A's head, so the statement is admitted. */
    function acknowledgementOf(designId: string) {
      return {
        designId,
        versionId: idOf(pair.a, "version"),
        availabilityRevision: "0",
      };
    }

    function executorOf(organization: PlantedOrganization) {
      return openScopedExecutor(
        parseOrganizationId(organization.id),
        connections.applicationUrl,
      );
    }

    /** The row as the owner reads it, which bypasses row security: the proof that nothing of B's changed. */
    async function ownerRowOf(
      table: string,
      keyColumn: string,
      key: string,
    ): Promise<string> {
      const rows = (await openDatabase(connections.ownerUrl).query(
        `select row_to_json(t)::text as row from ${table} t where ${keyColumn} = $1`,
        [key],
      )) as { row: string }[];
      expect(
        rows,
        `${table} holds exactly one row under ${keyColumn}`,
      ).toHaveLength(1);
      return String(rows[0]?.row);
    }
  },
);

async function failureOf(work: () => Promise<unknown>): Promise<unknown> {
  try {
    await work();
  } catch (failure) {
    return failure;
  }
  throw new Error("the call was accepted, though a refusal was expected");
}

/** What a send answered, in the few fields a report needs: the error class, the executor's kind and the SQLSTATE. */
async function outcomeOf(send: () => Promise<unknown>): Promise<unknown> {
  try {
    await send();
  } catch (failure) {
    return {
      refused: true,
      errorName: (failure as Error).name,
      failure: (failure as { failure?: unknown }).failure,
      code: causeCodeOf(failure),
    };
  }
  return { refused: false };
}

function counterWindow(): { startsAt: Date; endsAt: Date } {
  return { startsAt: new Date(WINDOW_START), endsAt: new Date(WINDOW_END) };
}

function causeCodeOf(failure: unknown): unknown {
  return (failure as { cause?: { code?: unknown } }).cause?.code;
}

function isUnavailableOnInsufficientPrivilege(failure: unknown): boolean {
  return (
    failure instanceof ScopedExecutorError &&
    failure.failure === "unavailable" &&
    causeCodeOf(failure) === INSUFFICIENT_PRIVILEGE
  );
}
