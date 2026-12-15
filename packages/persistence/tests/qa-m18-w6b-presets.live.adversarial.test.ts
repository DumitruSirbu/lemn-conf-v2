import { presetRoomOf } from "@lemnaria/configurator-domain";
import { Client, neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { STAFF_PRESET_LIST_CEILING } from "../src/staff-preset-store.js";
import type { StaffPresetStore } from "../src/staff-preset-store.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  newNeonStaffPresetWorld,
  removeStaffSuiteRows,
  staffRowsLeftOver,
} from "./support/neon-staff-preset-world.js";
import type {
  NeonStaffWorld,
  StaffSuiteRows,
} from "./support/neon-staff-preset-world.js";
import { A_PNG, designInRoomOf } from "./support/staff-preset-fixtures.js";
import { failureOf, liveOrder } from "./support/staff-preset-store-contract.js";
import { LIVE_TEST_TIMEOUT_MS } from "./support/staff-preset-live-world.js";
import { createTestOrganizations } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: moves and deletes renumber positions 1..n, and the lock arm holds a lock on every live row of an organization.
holdExclusiveTestSchemaLock();

const SUITE_NAME =
  "M18 W6b adversarial QA, staff presets over two organizations (live test database)";
if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Adversarial pass over W6b-1, W6b-2, W6b-3 and the lock (owner credential). It adds what the implementer's contract does
 * not plant: a session whose row and account name different organizations (a CTE scoped on one table alone passes the
 * implementer's pair), a sort position the other organization already holds (the key is per organization since `0050`, so the move and the
 * delete settle and leave the other organization's rows byte-identical), a delete beside another organization's row lock, bindings that cross organizations, and a library
 * ceiling that is one organization's own. Every row it plants is removed by id before its organizations go.
 */
const SLUG_MARKER = "w6b-qa-presets-live-";
const BOUND_MS = 20_000;

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let rows: StaffSuiteRows;
  const newWorld = (): NeonStaffWorld =>
    newNeonStaffPresetWorld(rows, rows.organizations.a);

  beforeAll(async () => {
    await removeStaffSuiteRows(liveTestDatabaseUrl, SLUG_MARKER);
    rows = {
      connectionUrl: liveTestDatabaseUrl,
      organizations: await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      ),
    };
  }, LIVE_TEST_TIMEOUT_MS);

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    const leftOver = await staffRowsLeftOver(rows);
    await removeStaffSuiteRows(rows.connectionUrl, SLUG_MARKER);
    expect(leftOver).toBe(0);
  }, LIVE_TEST_TIMEOUT_MS);

  async function inTwoOrganizations(
    run: (own: NeonStaffWorld, rival: NeonStaffWorld) => Promise<void>,
  ): Promise<void> {
    const own = newWorld();
    const rival = own.rival() as NeonStaffWorld;
    try {
      await run(own, rival);
    } finally {
      await rival.dispose();
      await own.dispose();
    }
  }

  function aKitchenPreset() {
    const design = designInRoomOf("L");
    const { shape, walls, heightMm } = presetRoomOf(design);
    return {
      shape,
      walls,
      heightMm,
      design,
      thumbnail: A_PNG,
      thumbnailType: "image/png" as const,
    };
  }

  async function snapshotOf(
    world: NeonStaffWorld,
    presetIds: readonly string[],
    accountIds: readonly string[],
    designId: string,
  ): Promise<string> {
    const presets = await Promise.all(
      presetIds.map((id) => world.rawPresetRow(id)),
    );
    const audits = await Promise.all(
      accountIds.map((id) => world.auditOrganizationsOf(id)),
    );
    return JSON.stringify({
      presets,
      audits,
      binding: (await world.rawBindingRow(designId)) ?? null,
      positions: [...(await world.storedPositions()).entries()].sort(),
    });
  }

  /** The refusal the database gives a session row of one organization that names the other organization's account. */
  async function refusalOfPlantedSession(
    sessionOrganization: number,
    accountId: string,
    tokenHash: string,
  ): Promise<{ code?: string; constraint?: string }> {
    try {
      await neon(liveTestDatabaseUrl)`
        insert into account_sessions (organization_id, token_hash, account_id, absolute_expires_at)
        values (${sessionOrganization}::bigint, ${tokenHash}, ${accountId}, now() + interval '30 days')
      `;
    } catch (failure) {
      return failure as { code?: string; constraint?: string };
    }
    throw new Error("the session row was expected to be refused and was not");
  }

  it(
    "refuses a session row of one organization that names the other organization's account (23503, since 0051), and answers every write under those tokens as no session",
    async () => {
      await inTwoOrganizations(async (own, rival) => {
        const ownStaff = await own.aStaffMember();
        const rivalStaff = await rival.aStaffMember();
        const ownIds = [
          await own.aPreset({ ageRank: 1 }),
          await own.aPreset({ ageRank: 2 }),
        ];
        const rivalIds = [await rival.aPreset({ ageRank: 3 })];
        const designId = own.aDesignId();
        // The control: the staff member's own session works, so the refusals below are not an empty world's.
        expect(
          await own.store.bindWorkingCopy({
            session: ownStaff.session,
            designId: own.aDesignId(),
            presetId: ownIds[0] ?? "",
          }),
        ).toEqual({ kind: "bound" });

        const hybridOwnSession = "1".repeat(64);
        const hybridRivalSession = "2".repeat(64);
        const refusals = [
          await refusalOfPlantedSession(
            own.organizationId,
            rivalStaff.accountId,
            hybridOwnSession,
          ),
          await refusalOfPlantedSession(
            rival.organizationId,
            ownStaff.accountId,
            hybridRivalSession,
          ),
        ];
        for (const refusal of refusals) {
          expect(refusal).toMatchObject({
            code: "23503",
            constraint: "account_sessions_organization_account_fkey",
          });
        }
        const everyPreset = [...ownIds, ...rivalIds];
        const accounts = [ownStaff.accountId, rivalStaff.accountId];
        const before = [
          await snapshotOf(own, everyPreset, accounts, designId),
          await snapshotOf(rival, everyPreset, accounts, designId),
        ];
        const order = await liveOrder(own.store);

        for (const tokenHash of [hybridOwnSession, hybridRivalSession]) {
          const session = {
            sessionTokenHash: tokenHash,
            idleLifetimeSeconds: ownStaff.session.idleLifetimeSeconds,
          };
          for (const [arm, store] of [
            ["A", own.store],
            ["B", rival.store],
          ] as const satisfies readonly (readonly [
            string,
            StaffPresetStore,
          ])[]) {
            const targetId =
              arm === "A" ? (ownIds[0] ?? "") : (rivalIds[0] ?? "");
            const targetOrder = arm === "A" ? order : [targetId];
            const attempts: readonly (readonly [
              string,
              () => Promise<unknown>,
            ])[] = [
              [
                "setVisibility",
                () =>
                  store.setVisibility({
                    session,
                    presetId: targetId,
                    status: "hidden",
                  }),
              ],
              [
                "moveTo",
                () =>
                  store.moveTo({
                    session,
                    presetId: targetOrder[0] ?? "",
                    toPosition: targetOrder.length,
                    expectedOrder: targetOrder,
                  }),
              ],
              [
                "deletePreset",
                () =>
                  store.deletePreset({
                    session,
                    presetId: targetId,
                    expectedOrder: targetOrder,
                  }),
              ],
              [
                "replaceContent",
                () =>
                  store.replaceContent({
                    session,
                    presetId: targetId,
                    expectedRevision: 1,
                    design: designInRoomOf("L"),
                    thumbnail: A_PNG,
                    thumbnailType: "image/png",
                  }),
              ],
              [
                "recordPresetFromKitchen",
                () =>
                  store.recordPresetFromKitchen({
                    session,
                    preset: aKitchenPreset(),
                    kitchen: {
                      designId: own.aDesignId(),
                      subjectAccountId: null,
                    },
                  }),
              ],
              [
                "bindWorkingCopy",
                () =>
                  store.bindWorkingCopy({
                    session,
                    designId,
                    presetId: targetId,
                  }),
              ],
            ];
            for (const [name, attempt] of attempts) {
              const failure = await failureOf(attempt());
              expect(failure.failure, `${arm} ${name}`).toBe("not-recorded");
            }
          }
        }

        expect([
          await snapshotOf(own, everyPreset, accounts, designId),
          await snapshotOf(rival, everyPreset, accounts, designId),
        ]).toEqual(before);
      });
    },
    LIVE_TEST_TIMEOUT_MS,
  );

  describe("a sort position the other organization already holds (a per-organization key since 0050)", () => {
    async function worldsWhereTheRivalHoldsOneToThree(
      run: (own: NeonStaffWorld, rival: NeonStaffWorld) => Promise<void>,
    ): Promise<void> {
      await inTwoOrganizations(async (own, rival) => {
        const rivalStaff = await rival.aStaffMember();
        await rival.aPreset({ ageRank: 1 });
        await rival.aPreset({ ageRank: 2 });
        await rival.aPreset({ ageRank: 3 });
        const rivalOrder = await liveOrder(rival.store);
        const settled = await rival.store.moveTo({
          session: rivalStaff.session,
          presetId: rivalOrder[2] ?? "",
          toPosition: 1,
          expectedOrder: rivalOrder,
        });
        expect(settled.kind).toBe("moved");
        expect([...(await rival.storedPositions()).values()].sort()).toEqual([
          1, 2, 3,
        ]);
        await run(own, rival);
      });
    }

    async function rivalSnapshot(rival: NeonStaffWorld): Promise<string> {
      return snapshotOf(
        rival,
        [...(await rival.storedPositions()).keys()],
        [],
        "x",
      );
    }

    it(
      "settles a move onto positions the other organization holds, and leaves that organization's rows byte-identical",
      async () => {
        await worldsWhereTheRivalHoldsOneToThree(async (own, rival) => {
          const staff = await own.aStaffMember();
          await own.aPreset({ ageRank: 1 });
          await own.aPreset({ ageRank: 2 });
          const order = await liveOrder(own.store);
          const rivalBefore = await rivalSnapshot(rival);

          const answer = await own.store.moveTo({
            session: staff.session,
            presetId: order[1] ?? "",
            toPosition: 1,
            expectedOrder: order,
          });

          expect(answer.kind).toBe("moved");
          expect([...(await own.storedPositions()).values()].sort()).toEqual([
            1, 2,
          ]);
          expect(await rivalSnapshot(rival)).toEqual(rivalBefore);
        });
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "settles a delete onto positions the other organization holds, and leaves that organization's rows byte-identical",
      async () => {
        await worldsWhereTheRivalHoldsOneToThree(async (own, rival) => {
          const staff = await own.aStaffMember();
          for (const ageRank of [1, 2, 3]) await own.aPreset({ ageRank });
          const order = await liveOrder(own.store);
          const rivalBefore = await rivalSnapshot(rival);

          const answer = await own.store.deletePreset({
            session: staff.session,
            presetId: order[0] ?? "",
            expectedOrder: order,
          });

          expect(answer.kind).toBe("deleted");
          expect(await own.liveCount()).toBe(2);
          expect([...(await own.storedPositions()).values()].sort()).toEqual([
            1, 2,
          ]);
          expect(await rivalSnapshot(rival)).toEqual(rivalBefore);
        });
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });

  describe("the lock of a delete", () => {
    it(
      "completes for one organization while a second connection holds the lock on every live row of the other",
      async () => {
        await inTwoOrganizations(async (own, rival) => {
          const staff = await own.aStaffMember();
          await own.aPreset({ ageRank: 1 });
          await own.aPreset({ ageRank: 2 });
          const rivalIds = await rival.plant(3);
          expect(rivalIds).toHaveLength(3);
          const order = await liveOrder(own.store);
          const holder = new Client(liveTestDatabaseUrl);
          await holder.connect();
          try {
            await holder.query("begin isolation level read committed");
            const held = await holder.query(
              `select id from presets where organization_id = $1::bigint
               and status in ('published','hidden') order by id for update`,
              [rival.organizationId],
            );
            expect(held.rows).toHaveLength(3);

            const outcome = await Promise.race([
              own.store.deletePreset({
                session: staff.session,
                presetId: order[0] ?? "",
                expectedOrder: order,
              }),
              new Promise<"waiting">((resolve) => {
                setTimeout(() => {
                  resolve("waiting");
                }, BOUND_MS);
              }),
            ]);

            expect(outcome).not.toBe("waiting");
            expect(outcome).toMatchObject({ kind: "deleted" });
          } finally {
            await holder.query("rollback").catch(() => undefined);
            await holder.end();
          }
        });
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });

  describe("bindings and the list across organizations", () => {
    it(
      "reads no binding whose row names one organization and whose preset belongs to the other, from either side",
      async () => {
        await inTwoOrganizations(async (own, rival) => {
          const ownStaff = await own.aStaffMember();
          const ownPreset = await own.aPreset({ ageRank: 1 });
          const rivalPreset = await rival.aPreset({ ageRank: 2 });
          const crossesToRival = own.aDesignId();
          const crossesToOwn = rival.aDesignId();
          const honest = own.aDesignId();
          const sql = neon(liveTestDatabaseUrl);
          await sql`
            insert into preset_working_copies (organization_id, design_id, preset_id, created_by_account_id)
            values
              (${own.organizationId}::bigint, ${crossesToRival}, ${rivalPreset}, ${ownStaff.accountId}),
              (${rival.organizationId}::bigint, ${crossesToOwn}, ${ownPreset}, ${ownStaff.accountId}),
              (${own.organizationId}::bigint, ${honest}, ${ownPreset}, ${ownStaff.accountId})
          `;

          expect(await own.store.bindingOf(honest)).toEqual({
            kind: "bound",
            presetId: ownPreset,
          });
          for (const designId of [crossesToRival, crossesToOwn]) {
            expect(await own.store.bindingOf(designId)).toEqual({
              kind: "none",
            });
            expect(await rival.store.bindingOf(designId)).toEqual({
              kind: "none",
            });
          }
          expect(await rival.store.bindingOf(honest)).toEqual({ kind: "none" });
        });
      },
      LIVE_TEST_TIMEOUT_MS,
    );

    it(
      "lists an organization's library while the other holds more than the list's ceiling, and still reports the other as too many",
      async () => {
        await inTwoOrganizations(async (own, rival) => {
          await own.aPreset({ ageRank: 1 });
          await own.aPreset({ ageRank: 2 });
          const planted = await rival.plant(STAFF_PRESET_LIST_CEILING + 1);
          expect(planted).toHaveLength(STAFF_PRESET_LIST_CEILING + 1);
          expect(await rival.liveCount()).toBe(STAFF_PRESET_LIST_CEILING + 1);

          const own_ = await own.store.listLive();
          const theirs = await rival.store.listLive();

          expect(own_.kind).toBe("listed");
          expect(own_.kind === "listed" ? own_.presets : []).toHaveLength(2);
          expect(theirs).toEqual({ kind: "too-many" });
        });
      },
      LIVE_TEST_TIMEOUT_MS,
    );
  });
});
