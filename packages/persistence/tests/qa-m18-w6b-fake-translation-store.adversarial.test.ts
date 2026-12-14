import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  FakeTranslationStore,
  FakeTranslationTables,
} from "../src/fake-translation-store.js";
import {
  CHANGED_MEANWHILE,
  TranslationStoreError,
  VERSION_NOT_FOUND,
} from "../src/translation-store.js";
import type { DashboardStaffMember } from "./support/dashboard-contract-support.js";
import { newFakeDashboardWorld } from "./support/fake-dashboard-world.js";
import { translationAuditOf } from "./support/translation-store-contract.js";

/**
 * QA for M18 W6b-8 and the fake's parity with Neon (D12), over two organizations on one set of tables: what the fake
 * answers for an organization that holds no draft and no version, whose session is live, while the other organization
 * holds both, which is what Postgres answers; that audit rows are stamped and separated; that a model of two
 * organizations' histories agrees with the fake after every step of a random interleaving.
 */
interface TwoOrganizations {
  readonly tables: FakeTranslationTables;
  readonly a: Side;
  readonly b: Side;
}

interface Side {
  readonly store: FakeTranslationStore;
  readonly staff: DashboardStaffMember;
}

async function twoOrganizations(
  seeded: readonly ("a" | "b")[],
): Promise<TwoOrganizations> {
  const tables = new FakeTranslationTables();
  const worldA = newFakeDashboardWorld();
  const worldB = worldA.secondOrganization();
  const storeOf = (world: typeof worldA) =>
    new FakeTranslationStore(world.organizationId, {
      sessions: world.sessions,
      now: world.database.now,
      tables,
    });
  const a = { store: storeOf(worldA), staff: await worldA.aStaffMember() };
  const b = { store: storeOf(worldB), staff: await worldB.aStaffMember() };
  if (seeded.includes("a")) a.store.seedLemnariaLikeOrganization();
  if (seeded.includes("b")) b.store.seedLemnariaLikeOrganization();
  return { tables, a, b };
}

const draftAuditOf = (staff: DashboardStaffMember, id?: string) =>
  translationAuditOf(staff, "translation-draft-changed", { locale: "ro" }, id);

interface Observed {
  readonly draftRevision: string;
  readonly newest: number;
  readonly total: number;
  readonly auditRows: number;
}

async function observe(
  side: Side,
  auditRowsOf: (side: Side) => number,
): Promise<Observed> {
  return {
    draftRevision: (await side.store.readDraft()).draftRevision,
    newest: (await side.store.readNewestVersionId()).sequenceNumber,
    total: (await side.store.listVersions({ page: 1 })).total,
    auditRows: auditRowsOf(side),
  };
}

const auditRowsOf = (side: Side) => side.store.heldAuditEvents().length;

async function failureOf(attempt: () => Promise<unknown>) {
  const error = await attempt().then(
    () => undefined,
    (rejection: unknown) => rejection,
  );
  expect(error).toBeInstanceOf(TranslationStoreError);
  return (error as TranslationStoreError).failure;
}

type Write = (side: Side, revision: string, newest: number) => Promise<unknown>;

const WRITES: readonly (readonly [string, Write])[] = [
  [
    "writeDraft",
    (side, revision) =>
      side.store.writeDraft({
        expectedDraftRevision: revision,
        changes: {},
        audit: draftAuditOf(side.staff),
      }),
  ],
  [
    "publish",
    (side, revision, newest) =>
      side.store.publish({
        expectedDraftRevision: revision,
        expectedSequenceNumber: newest,
        texts: {},
        reviews: {},
        changeCount: 1,
        audit: translationAuditOf(side.staff, "translation-published", {}),
      }),
  ],
  [
    "restoreToDraft",
    (side, revision, newest) =>
      side.store.restoreToDraft({
        expectedDraftRevision: revision,
        expectedNewestSequenceNumber: newest,
        changes: {},
        audit: translationAuditOf(
          side.staff,
          "translation-restored-to-draft",
          {},
        ),
      }),
  ],
];

describe("an organization with no draft and no version, signed in, beside one that holds both (W6b-8's fake)", () => {
  it.each(WRITES)(
    "%s holding the other organization's own revision and newest number is changed-meanwhile, and nothing moves anywhere",
    async (_name, write) => {
      const { a, b } = await twoOrganizations(["a"]);
      const before = await observe(a, auditRowsOf);

      const answer = await write(b, before.draftRevision, before.newest);

      expect(answer).toBe(CHANGED_MEANWHILE);
      expect(await observe(a, auditRowsOf)).toEqual(before);
      expect(b.store.heldAuditEvents()).toEqual([]);
      expect(await b.store.listVersions({ page: 1 })).toMatchObject({
        total: 0,
        versions: [],
      });
    },
  );

  it("reads no draft and no newest version of its own, never the other organization's", async () => {
    const { b } = await twoOrganizations(["a"]);

    expect(await failureOf(() => b.store.readDraft())).toBe(
      "unexpected-answer",
    );
    expect(await failureOf(() => b.store.readNewestVersionId())).toBe(
      "unexpected-answer",
    );
  });

  it.each(WRITES)(
    "%s under the other organization's live administrator session is not-recorded, though the organization holds a draft",
    async (_name, write) => {
      const { a, b } = await twoOrganizations(["a", "b"]);
      const before = await observe(a, auditRowsOf);
      const foreign: Side = { store: a.store, staff: b.staff };

      expect(
        await failureOf(() =>
          write(foreign, before.draftRevision, before.newest),
        ),
      ).toBe("not-recorded");
      expect(await observe(a, auditRowsOf)).toEqual(before);
      expect(b.store.heldAuditEvents()).toEqual([]);
    },
  );
});

describe("two seeded organizations on one set of tables", () => {
  it("each publishes at its own number from the same expectations, and neither sees the other's version", async () => {
    const { a, b, tables } = await twoOrganizations(["a", "b"]);

    const publishedByA = await a.store.publish({
      expectedDraftRevision: "0",
      expectedSequenceNumber: 1,
      texts: {},
      reviews: {},
      changeCount: 1,
      audit: translationAuditOf(a.staff, "translation-published", {}),
    });
    const publishedByB = await b.store.publish({
      expectedDraftRevision: "0",
      expectedSequenceNumber: 1,
      texts: {},
      reviews: {},
      changeCount: 1,
      audit: translationAuditOf(b.staff, "translation-published", {}),
    });

    expect(publishedByA).toMatchObject({ kind: "ok", sequenceNumber: 2 });
    expect(publishedByB).toMatchObject({ kind: "ok", sequenceNumber: 2 });
    if (publishedByA.kind !== "ok" || publishedByB.kind !== "ok") return;
    expect(publishedByA.versionId).not.toBe(publishedByB.versionId);
    expect(await a.store.readVersion(publishedByB.versionId)).toBe(
      VERSION_NOT_FOUND,
    );
    expect(await b.store.readVersion(publishedByA.versionId)).toBe(
      VERSION_NOT_FOUND,
    );
    expect(tables.versionsOf(a.store.organizationId)).toHaveLength(2);
    expect(tables.versionsOf(b.store.organizationId)).toHaveLength(2);
  });

  it("stamps each audit row with its own organization and shows each store its own rows alone", async () => {
    const { a, b, tables } = await twoOrganizations(["a", "b"]);
    await a.store.writeDraft({
      expectedDraftRevision: "0",
      changes: {},
      audit: draftAuditOf(a.staff),
    });
    await b.store.writeDraft({
      expectedDraftRevision: "0",
      changes: {},
      audit: draftAuditOf(b.staff),
    });

    const stamped = tables
      .rawAuditEvents()
      .map(({ organizationId, actorAccountId }) => [
        organizationId,
        actorAccountId,
      ]);

    expect(stamped).toEqual([
      [a.store.organizationId, a.staff.accountId],
      [b.store.organizationId, b.staff.accountId],
    ]);
    expect(a.store.heldAuditEvents().map((row) => row.actorAccountId)).toEqual([
      a.staff.accountId,
    ]);
    expect(b.store.heldAuditEvents().map((row) => row.actorAccountId)).toEqual([
      b.staff.accountId,
    ]);
  });

  it("refuses an audit id the other organization holds, as the table's global primary key does, and writes nothing", async () => {
    const { a, b } = await twoOrganizations(["a", "b"]);
    const SHARED_AUDIT_ID = "S".repeat(21);
    await a.store.writeDraft({
      expectedDraftRevision: "0",
      changes: {},
      audit: draftAuditOf(a.staff, SHARED_AUDIT_ID),
    });
    const before = await observe(b, auditRowsOf);

    const failure = await failureOf(() =>
      b.store.writeDraft({
        expectedDraftRevision: before.draftRevision,
        changes: {},
        audit: draftAuditOf(b.staff, SHARED_AUDIT_ID),
      }),
    );

    expect(failure).toBe("database");
    expect(await observe(b, auditRowsOf)).toEqual(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

interface Step {
  readonly side: "a" | "b";
  readonly write: 0 | 1 | 2;
  readonly isStale: boolean;
}

const anyStep: fc.Arbitrary<Step> = fc.record({
  side: fc.constantFrom("a" as const, "b" as const),
  write: fc.constantFrom(0 as const, 1 as const, 2 as const),
  isStale: fc.boolean(),
});

interface Model {
  newest: number;
  total: number;
  auditRows: number;
}

describe("a random interleaving of two organizations' writes", () => {
  it("leaves each organization exactly where its own history puts it, and the other where it was", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(anyStep, { maxLength: 24 }), async (steps) => {
        const world = await twoOrganizations(["a", "b"]);
        const sides = { a: world.a, b: world.b };
        const models: Record<"a" | "b", Model> = {
          a: { newest: 1, total: 1, auditRows: 0 },
          b: { newest: 1, total: 1, auditRows: 0 },
        };

        for (const { side, write, isStale } of steps) {
          const other = side === "a" ? "b" : "a";
          const otherBefore = await observe(sides[other], auditRowsOf);
          const current = await observe(sides[side], auditRowsOf);
          const revision = isStale
            ? String(Number(current.draftRevision) + 7)
            : current.draftRevision;

          const answer = await (WRITES[write]?.[1] ?? failTest)(
            sides[side],
            revision,
            current.newest,
          ).catch((rejection: unknown) => rejection);

          if (isStale) {
            expect(answer).toBe(CHANGED_MEANWHILE);
          } else {
            expect(answer).toMatchObject({ kind: "ok" });
            models[side].auditRows += 1;
            if (write === 1) {
              models[side].newest += 1;
              models[side].total += 1;
            }
          }
          const after = await observe(sides[side], auditRowsOf);
          expect(after).toMatchObject(models[side]);
          expect(await observe(sides[other], auditRowsOf)).toEqual(otherBefore);
        }
      }),
      { seed: 20261215, numRuns: 80 },
    );
  });
});

function failTest(): Promise<never> {
  return Promise.reject(new Error("no such write"));
}
