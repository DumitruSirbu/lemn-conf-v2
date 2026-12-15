// Against the application database, as the application role, after migration 0054 (M18 W8b adversarial QA): the shape the presets restore sends, `insert into presets ... on conflict (id) do nothing returning id`, under a context, naming an id another organization holds; and the raw refusal, message included, of the guarded upserts the shipped on-conflict file judges by SQLSTATE alone. The probe inserts name only the columns the role holds INSERT on (the restore's own column list includes `sort_position`, which the role cannot insert, and would answer a missing-grant 42501 that this file must not mistake for a policy refusal). Every probe write is in a transaction that is rolled back; the planted organizations are removed by the owner at the end.
import { Client, neon } from "@neondatabase/serverless";
import type { NeonQueryFunction } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { recordAcknowledgedStatement } from "../src/price-notice-statements.js";
import { upsertHitsStatement } from "../src/rate-limit-statements.js";
import { scopedExecutorOver } from "../src/scoped-executor.js";
import {
  INSUFFICIENT_PRIVILEGE,
  ROW_SECURITY_MESSAGE,
  refusalUnderContext,
} from "./support/application-role-transactions.js";
import { idOf, sha256Of } from "./support/m18-rehearsal-plants.js";
import type { PlantedOrganization } from "./support/m18-rehearsal-plants.js";
import { plantPair, removePair } from "./support/planted-organization-pair.js";
import type { PlantedPair } from "./support/planted-organization-pair.js";
import { PROBE_ID, statementFor } from "./support/tenant-insert-probes.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";
import type { TwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] QA W8b, ON CONFLICT DO NOTHING under row-level security as the application role: DATABASE_URL, " +
      "which this file needs to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "qa-w8b-do-nothing";
const SLUG_MARKER = "w8b-qa-donothing-";
const SETUP_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 60_000;
const DO_NOTHING = "on conflict (id) do nothing returning id";
const WINDOW_START = "2001-02-03T00:00:00.000Z";
const WINDOW_END = "2001-02-03T01:00:00.000Z";

/** What one statement answered inside a transaction that was then rolled back. */
interface Attempt {
  readonly rowCount: number | undefined;
  readonly rows: Record<string, unknown>[];
  readonly code: string | undefined;
  readonly message: string | undefined;
}

describe.skipIf(!hasLiveDatabase)(
  "QA W8b: ON CONFLICT DO NOTHING and the guarded upserts under row-level security (application database)",
  () => {
    let connections: TwoRoleConnections;
    let pair: PlantedPair;
    let session: Client;
    let counterKey: string;
    let ownerUrlToClean: string | undefined;

    beforeAll(async () => {
      connections = await requireTwoRoleConnections(LABEL);
      await refuseUnlessMigration0054IsApplied(connections.ownerUrl);
      ownerUrlToClean = connections.ownerUrl;
      // Ordinals 2 and 3 are also the rehearsal's (`plantOrganizations`, `m18-rehearsal-plants.ts:51-53`, used by
      // `migration-0048-0053-rehearsal.live.test.ts`), the only users of them; every ordinal from 1 to 9 is taken by some
      // file, and a leftover of either would fail this plant on a primary key and name it, never pass it silently.
      pair = await plantPair(connections.ownerUrl, SLUG_MARKER, { a: 2, b: 3 });
      counterKey = sha256Of(pair.b, "qa-counter");
      await neon(connections.ownerUrl).query(
        `insert into rate_limit_counters (organization_id, bucket_key, window_start, window_end, hits)
         values ($1, $2, $3, $4, 7)`,
        [pair.b.id, counterKey, WINDOW_START, WINDOW_END],
      );
      session = new Client(connections.applicationUrl);
      session.on("error", () => undefined);
      await session.connect();
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      await session.end().catch(() => undefined);
      if (ownerUrlToClean !== undefined) {
        await removePair(ownerUrlToClean, SLUG_MARKER);
      }
    }, SETUP_TIMEOUT_MS);

    describe("targeted `on conflict (id) do nothing` on presets, the presets restore's shape", () => {
      it(
        "control: under A's context a fresh id is inserted (so the statement is granted and well formed, and a later refusal is the policy's)",
        async () => {
          const attempt = await attemptUnder(
            String(pair.a.id),
            presetInsert(pair.a, PROBE_ID),
          );

          expect(attempt.code, attempt.message).toBeUndefined();
          expect(attempt.rowCount).toBe(1);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "under A's context, naming A's own existing preset id, writes nothing and raises nothing",
        async () => {
          const attempt = await attemptUnder(
            String(pair.a.id),
            presetInsert(pair.a, idOf(pair.a, "preset")),
          );

          expect(attempt.code, attempt.message).toBeUndefined();
          expect(attempt.rowCount).toBe(0);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "under A's context, naming B's preset id with A's organization: whatever the answer, B's preset is byte-identical and A holds no row under that id (the answer is recorded)",
        async () => {
          const bPreset = idOf(pair.b, "preset");
          const before = await ownerPresetOf(bPreset);

          const attempt = await attemptUnder(
            String(pair.a.id),
            presetInsert(pair.a, bPreset),
          );

          console.info(
            `[${LABEL}] targeted do nothing naming B's id: ${JSON.stringify({ code: attempt.code, rowCount: attempt.rowCount, message: attempt.message })}`,
          );
          expect(await ownerPresetOf(bPreset)).toBe(before);
          expect(await ownerCountOfPreset(bPreset, pair.a.id)).toBe(0);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "the same statement raises nothing and returns no row: the skip the presets restore's holder lookup depends on (red means the inference is falsified, and the previous test's printed answer says what happened instead)",
        async () => {
          const attempt = await attemptUnder(
            String(pair.a.id),
            presetInsert(pair.a, idOf(pair.b, "preset")),
          );

          expect(attempt.code, attempt.message).toBeUndefined();
          expect(attempt.rowCount).toBe(0);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "the holder lookup that follows it, under A's context, reads B's id as no row and A's own id as A's, so the restore refuses the first and counts the second present",
        async () => {
          const holder = (id: string): string =>
            `select organization_id::text as organization_id from presets where id = '${id}'`;

          const ofB = await attemptUnder(
            String(pair.a.id),
            holder(idOf(pair.b, "preset")),
          );
          const ofA = await attemptUnder(
            String(pair.a.id),
            holder(idOf(pair.a, "preset")),
          );

          expect(ofB.code, ofB.message).toBeUndefined();
          expect(ofB.rows).toEqual([]);
          expect(ofA.rows).toEqual([{ organization_id: String(pair.a.id) }]);
        },
        TEST_TIMEOUT_MS,
      );

      it.each([
        ["no context", undefined],
        ["an empty context", ""],
      ] as const)(
        "under %s, a fresh id and B's own id are each refused 42501 by row-level security, not by a missing grant (a fresh HTTP transaction each: the setting was never set on its connection)",
        async (_label, context) => {
          for (const id of [PROBE_ID, idOf(pair.b, "preset")]) {
            const refusal = await refusalUnderContext(
              connections.applicationUrl,
              context,
              presetInsert(pair.a, id),
            );

            expect(refusal.code, id).toBe(INSUFFICIENT_PRIVILEGE);
            expect(refusal.message, id).toMatch(ROW_SECURITY_MESSAGE);
          }
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "under A's context, a row naming organization B is refused 42501 by row-level security, whether its id is fresh or B's own",
        async () => {
          for (const id of [PROBE_ID, idOf(pair.b, "preset")]) {
            const attempt = await attemptUnder(
              String(pair.a.id),
              presetInsert(pair.b, id),
            );

            expect(attempt.code, id).toBe(INSUFFICIENT_PRIVILEGE);
            expect(attempt.message, id).toMatch(ROW_SECURITY_MESSAGE);
          }
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "left nothing behind: no probe id is held by A, and B's preset is still B's alone",
        async () => {
          expect(await ownerCountOfPreset(PROBE_ID, pair.a.id)).toBe(0);
          expect(
            await ownerCountOfPreset(idOf(pair.b, "preset"), pair.b.id),
          ).toBe(1);
        },
        TEST_TIMEOUT_MS,
      );
    });

    describe("the guarded upserts of the shipped on-conflict file, with the refusal's own message read", () => {
      it(
        "the rate-limit hit naming B's counter key is refused 42501 by row-level security, not by a missing grant",
        async () => {
          const { executor, captured } = capturingExecutorOf(pair.a);

          const failure = await executor
            .queryOne(
              (scope) =>
                upsertHitsStatement(scope, {
                  keys: [counterKey],
                  starts: [WINDOW_START],
                  ends: [WINDOW_END],
                }),
              { repeat: "never" },
            )
            .then(
              () => undefined,
              (refusal: unknown) => refusal,
            );

          expect(failure, "the upsert was refused").toBeDefined();
          expect(rawCodeOf(captured.error)).toBe(INSUFFICIENT_PRIVILEGE);
          expect(rawMessageOf(captured.error)).toMatch(ROW_SECURITY_MESSAGE);
        },
        TEST_TIMEOUT_MS,
      );

      it(
        "the price-notice acknowledgement naming B's design is refused 42501 by row-level security, not by a missing grant",
        async () => {
          const { executor, captured } = capturingExecutorOf(pair.a);

          const failure = await executor
            .queryOne(
              (scope) =>
                recordAcknowledgedStatement(scope, {
                  designId: idOf(pair.b, "design1"),
                  versionId: idOf(pair.a, "version"),
                  availabilityRevision: "0",
                }),
              { repeat: "never" },
            )
            .then(
              () => undefined,
              (refusal: unknown) => refusal,
            );

          expect(failure, "the upsert was refused").toBeDefined();
          expect(rawCodeOf(captured.error)).toBe(INSUFFICIENT_PRIVILEGE);
          expect(rawMessageOf(captured.error)).toMatch(ROW_SECURITY_MESSAGE);
        },
        TEST_TIMEOUT_MS,
      );
    });

    /** The presets insert the role is granted, naming `organization` and `id`, as the restore's `do nothing` form. */
    function presetInsert(
      organization: PlantedOrganization,
      id: string,
    ): string {
      return `${statementFor("presets", String(organization.id)).replaceAll(PROBE_ID, id)} ${DO_NOTHING}`;
    }

    /** Sends `statement` after an optional context, in one transaction that is always rolled back. */
    async function attemptUnder(
      context: string | undefined,
      statement: string,
    ): Promise<Attempt> {
      await session.query("begin");
      try {
        if (context !== undefined) {
          await session.query("select set_config('app.org_id', $1, true)", [
            context,
          ]);
        }
        const reply = await session.query(statement);
        return {
          rowCount: reply.rowCount ?? undefined,
          rows: reply.rows as Record<string, unknown>[],
          code: undefined,
          message: undefined,
        };
      } catch (failure) {
        const { code, message } = failure as {
          code?: string;
          message?: string;
        };
        return { rowCount: undefined, rows: [], code, message };
      } finally {
        await session.query("rollback");
      }
    }

    async function ownerPresetOf(id: string): Promise<string> {
      const rows = (await neon(connections.ownerUrl).query(
        `select row_to_json(t)::text as row from presets t where id = $1`,
        [id],
      )) as { row: string }[];
      expect(rows, `presets holds exactly one row under ${id}`).toHaveLength(1);
      return String(rows[0]?.row);
    }

    async function ownerCountOfPreset(
      id: string,
      organizationId: number,
    ): Promise<number> {
      const [row] = (await neon(connections.ownerUrl).query(
        `select count(*)::int as n from presets where id = $1 and organization_id = $2`,
        [id, organizationId],
      )) as { n: number }[];
      return Number(row?.n);
    }

    /** The scoped executor over the application role, with the raw error of a failed transaction kept before it is reduced. */
    function capturingExecutorOf(organization: PlantedOrganization) {
      const real = neon(connections.applicationUrl);
      const captured: { error?: unknown } = {};
      const sql = Object.assign(
        (strings: TemplateStringsArray, ...values: unknown[]) =>
          real(strings, ...values),
        {
          transaction: async (
            statements: Parameters<typeof real.transaction>[0],
            mode?: Parameters<typeof real.transaction>[1],
          ) => {
            try {
              return await real.transaction(statements, mode);
            } catch (failure) {
              captured.error = failure;
              throw failure;
            }
          },
        },
      ) as unknown as NeonQueryFunction<false, false>;
      return {
        executor: scopedExecutorOver(parseOrganizationId(organization.id), sql),
        captured,
      };
    }
  },
);

function rawCodeOf(failure: unknown): unknown {
  return (failure as { code?: unknown } | undefined)?.code;
}

function rawMessageOf(failure: unknown): string {
  return String((failure as { message?: unknown } | undefined)?.message);
}

/** The database must already hold 0054: this file applies nothing and commits plants that mean nothing without it. */
async function refuseUnlessMigration0054IsApplied(
  ownerUrl: string,
): Promise<void> {
  const [row] = (await neon(ownerUrl).query(
    "select max(version)::int as latest from schema_migrations",
  )) as { latest: number | null }[];
  if (Number(row?.latest) < 54) {
    throw new Error(
      `Refusing to run ${LABEL}: the ledger of this database ends at ${String(row?.latest)}, below 54. Nothing was written.`,
    );
  }
}
