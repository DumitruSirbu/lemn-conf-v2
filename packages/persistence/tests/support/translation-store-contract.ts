import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { PREPARED_RECORD } from "../../src/staff-audit-store.js";
import type { PreparedStaffAuditRecord } from "../../src/staff-audit-store.js";
import {
  CHANGED_MEANWHILE,
  MAX_TRANSLATION_DOCUMENT_BYTES,
  MAX_TRANSLATION_SEQUENCE_NUMBER,
  TRANSLATION_AUDIT_ACTIONS,
  TRANSLATION_VERSION_ONE_ID,
  TRANSLATION_VERSION_PAGE_SIZE,
  TranslationStoreError,
  VERSION_NOT_FOUND,
} from "../../src/translation-store.js";
import type {
  TranslationStore,
  TranslationStoreFailure,
} from "../../src/translation-store.js";
import type {
  DashboardStaffMember,
  DashboardStaffWorld,
} from "./dashboard-contract-support.js";

// The translation store's contract (M14 plan, W2: A2-2, A2-4, A2-6, A2-8, with S1 and S9), run against the fake and against
// the live test database. The live database is shared and append-only, so every test asserts what a step changed from a
// read taken before it, never what the tables held to begin with.

export interface TranslationWorld extends DashboardStaffWorld {
  readonly store: TranslationStore;
}

/** A document no deployed key is in, so a published one never reaches a rendered text. */
const A_TEXTS = {
  ro: { "contract.never.a.deployed.key": { text: "Text", base: "Baza" } },
};
const A_REVIEWS = { "contract.never.a.deployed.key": { ro: "Text", ru: null } };
const A_DRAFT = {
  texts: {
    ro: {
      "contract.never.a.deployed.key": {
        kind: "set",
        text: "Text",
        base: "Baza",
      },
    },
  },
};

/**
 * An audit row as `prepareStaffAuditRecord` would build it. The domain refuses the `translation-*` actions until W4 adds
 * them, so the contract builds the prepared record by hand, as the package's hostile-record tests do.
 */
export function translationAuditOf(
  staff: DashboardStaffMember,
  action: string,
  detail: Readonly<Record<string, unknown>>,
  id: string = nanoid(),
): PreparedStaffAuditRecord {
  return Object.freeze({
    [PREPARED_RECORD]: true as const,
    id,
    sessionTokenHash: staff.session.sessionTokenHash,
    idleLifetimeSeconds: staff.session.idleLifetimeSeconds,
    entry: { action, detail } as never,
    designId: null,
    subjectAccountId: null,
  });
}

const draftChangedBy = (staff: DashboardStaffMember, id?: string) =>
  translationAuditOf(
    staff,
    TRANSLATION_AUDIT_ACTIONS.draftChanged,
    { locale: "ro", kind: "set", key: "contract.never.a.deployed.key" },
    id,
  );

const publishedBy = (
  staff: DashboardStaffMember,
  sequenceNumber: number,
  id?: string,
) =>
  translationAuditOf(
    staff,
    TRANSLATION_AUDIT_ACTIONS.published,
    { sequenceNumber, changeCount: 1 },
    id,
  );

const restoredBy = (staff: DashboardStaffMember, id?: string) =>
  translationAuditOf(
    staff,
    TRANSLATION_AUDIT_ACTIONS.restoredToDraft,
    { fromSequenceNumber: 1 },
    id,
  );

export function describeTranslationStoreContract(
  suiteName: string,
  newWorld: () => Promise<TranslationWorld>,
): void {
  describeReading(suiteName, newWorld);
  describeDraft(suiteName, newWorld);
  describePublish(suiteName, newWorld);
  describeRestore(suiteName, newWorld);
  describeWhoMayWrite(suiteName, newWorld);
}

/** Everything a refused call must leave as it found it. */
async function stateOf(world: TranslationWorld, staff: DashboardStaffMember) {
  return {
    draft: await world.store.readDraft(),
    newest: await world.store.readNewestVersionId(),
    versions: (await world.store.listVersions({ page: 1 })).total,
    audited: await world.auditEventsOf(staff.accountId),
  };
}

async function newestSequenceOf(world: TranslationWorld): Promise<number> {
  return (await world.store.readNewestVersionId()).sequenceNumber;
}

async function draftRevisionOf(world: TranslationWorld): Promise<string> {
  return (await world.store.readDraft()).draftRevision;
}

async function failureOf(
  attempt: () => Promise<unknown>,
): Promise<TranslationStoreFailure> {
  const error = await attempt().then(
    () => undefined,
    (rejection: unknown) => rejection,
  );
  expect(error).toBeInstanceOf(TranslationStoreError);
  return (error as TranslationStoreError).failure;
}

/** A publish that is right in every respect but those `overrides` name. */
async function publish(
  world: TranslationWorld,
  staff: DashboardStaffMember,
  overrides: Partial<Parameters<TranslationStore["publish"]>[0]> = {},
) {
  const expectedSequenceNumber = await newestSequenceOf(world);
  return world.store.publish({
    expectedDraftRevision: await draftRevisionOf(world),
    expectedSequenceNumber,
    texts: A_TEXTS,
    reviews: A_REVIEWS,
    changeCount: 1,
    audit: publishedBy(staff, expectedSequenceNumber + 1),
    ...overrides,
  });
}

function describeReading(
  suiteName: string,
  newWorld: () => Promise<TranslationWorld>,
): void {
  describe(`${suiteName}: reading`, () => {
    it("knows version 1 as the empty overlay with no publisher, which nothing ever changes (A2-2)", async () => {
      const world = await newWorld();

      const found = await world.store.readVersion(TRANSLATION_VERSION_ONE_ID);

      expect(found).toMatchObject({
        kind: "found",
        version: {
          versionId: TRANSLATION_VERSION_ONE_ID,
          sequenceNumber: 1,
          texts: {},
          reviews: {},
          changeCount: 0,
        },
      });
      if (found.kind !== "found") return;
      expect(found.version).not.toHaveProperty("publishedByAccountId");
      expect(await world.store.readTexts(TRANSLATION_VERSION_ONE_ID)).toEqual({
        kind: "found",
        texts: {},
      });
      expect(await world.store.readReviews(TRANSLATION_VERSION_ONE_ID)).toEqual(
        { kind: "found", reviews: {} },
      );
    });

    it("knows no version by an id it is handed, whatever the id", async () => {
      const world = await newWorld();

      for (const versionId of ["A".repeat(21), "", "not an id", "1"]) {
        expect(await world.store.readVersion(versionId)).toBe(
          VERSION_NOT_FOUND,
        );
        expect(await world.store.readTexts(versionId)).toBe(VERSION_NOT_FOUND);
        expect(await world.store.readReviews(versionId)).toBe(
          VERSION_NOT_FOUND,
        );
      }
    });

    it("names the newest version by its id and number, and lists it first and alone as the newest", async () => {
      const world = await newWorld();
      const newest = await world.store.readNewestVersionId();

      const page = await world.store.listVersions({ page: 1 });

      expect(page.pageSize).toBe(TRANSLATION_VERSION_PAGE_SIZE);
      expect(page.versions[0]).toMatchObject({
        versionId: newest.versionId,
        sequenceNumber: newest.sequenceNumber,
        isNewest: true,
      });
      expect(page.versions.filter((version) => version.isNewest)).toHaveLength(
        1,
      );
      for (const version of page.versions) {
        expect(version).not.toHaveProperty("texts");
        expect(version).not.toHaveProperty("reviews");
      }
    });

    it("refuses a page no table can answer", async () => {
      const world = await newWorld();

      for (const page of [0, -1, 1.5, Number.NaN, 100_001]) {
        expect(await failureOf(() => world.store.listVersions({ page }))).toBe(
          "invalid-request",
        );
      }
    });
  });
}

function describeDraft(
  suiteName: string,
  newWorld: () => Promise<TranslationWorld>,
): void {
  describe(`${suiteName}: writeDraft`, () => {
    it("stores the changes as given at a new revision, and writes the audit row for the account of the session", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const revisionBefore = await draftRevisionOf(world);

      const result = await world.store.writeDraft({
        expectedDraftRevision: revisionBefore,
        changes: A_DRAFT,
        audit: draftChangedBy(staff),
      });

      const draft = await world.store.readDraft();
      expect(result).toEqual({
        kind: "ok",
        draftRevision: draft.draftRevision,
      });
      expect(draft.draftRevision).not.toBe(revisionBefore);
      expect(draft.changes).toEqual(A_DRAFT);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([
        {
          action: "translation-draft-changed",
          designId: undefined,
          detail: {
            locale: "ro",
            kind: "set",
            key: "contract.never.a.deployed.key",
          },
        },
      ]);
    });

    it("changes nothing and writes no audit row when the revision is not the stored one (the compare-and-set)", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const staleRevision = await draftRevisionOf(world);
      await world.store.writeDraft({
        expectedDraftRevision: staleRevision,
        changes: {},
        audit: draftChangedBy(await world.aStaffMember()),
      });
      const before = await stateOf(world, staff);

      const result = await world.store.writeDraft({
        expectedDraftRevision: staleRevision,
        changes: A_DRAFT,
        audit: draftChangedBy(staff),
      });

      expect(result).toBe(CHANGED_MEANWHILE);
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("leaves the draft as it was when the audit row cannot be written, because the id is taken", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const takenId = nanoid();
      await world.store.writeDraft({
        expectedDraftRevision: await draftRevisionOf(world),
        changes: {},
        audit: draftChangedBy(staff, takenId),
      });
      const before = await stateOf(world, staff);

      const failure = await failureOf(async () =>
        world.store.writeDraft({
          expectedDraftRevision: before.draft.draftRevision,
          changes: A_DRAFT,
          audit: draftChangedBy(staff, takenId),
        }),
      );

      expect(failure).toBe("database");
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("refuses before any statement what no table would hold or what is not a draft write", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = await stateOf(world, staff);
      const revision = before.draft.draftRevision;
      const write = (
        overrides: Partial<Parameters<TranslationStore["writeDraft"]>[0]>,
      ) =>
        world.store.writeDraft({
          expectedDraftRevision: revision,
          changes: A_DRAFT,
          audit: draftChangedBy(staff),
          ...overrides,
        });

      expect(await failureOf(() => write({ changes: [] }))).toBe(
        "invalid-request",
      );
      expect(await failureOf(() => write({ changes: "text" }))).toBe(
        "invalid-request",
      );
      expect(await failureOf(() => write({ changes: { fraction: 1.5 } }))).toBe(
        "invalid-request",
      );
      expect(
        await failureOf(() => write({ expectedDraftRevision: "-1" })),
      ).toBe("invalid-request");
      expect(
        await failureOf(() => write({ audit: publishedBy(staff, 2) })),
      ).toBe("invalid-request");
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("refuses a document over 2 MiB of compact JSON as too-large, before any statement (A2-6)", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = await stateOf(world, staff);
      const oversized = {
        texts: { ro: { key: "x".repeat(MAX_TRANSLATION_DOCUMENT_BYTES) } },
      };

      const failure = await failureOf(() =>
        world.store.writeDraft({
          expectedDraftRevision: before.draft.draftRevision,
          changes: oversized,
          audit: draftChangedBy(staff),
        }),
      );

      expect(failure).toBe("too-large");
      expect(await stateOf(world, staff)).toEqual(before);
    });
  });
}

function describePublish(
  suiteName: string,
  newWorld: () => Promise<TranslationWorld>,
): void {
  describe(`${suiteName}: publish`, () => {
    it("inserts the next version with the complete documents, empties the draft once, and stamps the audit row from the version (A2-4)", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      await world.store.writeDraft({
        expectedDraftRevision: await draftRevisionOf(world),
        changes: A_DRAFT,
        audit: draftChangedBy(staff),
      });
      const previous = await world.store.readNewestVersionId();
      const revisionBefore = await draftRevisionOf(world);
      const versionsBefore = (await world.store.listVersions({ page: 1 }))
        .total;

      const result = await world.store.publish({
        expectedDraftRevision: revisionBefore,
        expectedSequenceNumber: previous.sequenceNumber,
        texts: A_TEXTS,
        reviews: A_REVIEWS,
        changeCount: 1,
        // A caller's prediction the table's row contradicts: the stored detail is the row's, not this.
        audit: publishedBy(staff, 999_999),
      });

      expect(result).toMatchObject({
        kind: "ok",
        sequenceNumber: previous.sequenceNumber + 1,
      });
      if (result.kind !== "ok") return;
      expect(await world.store.readVersion(result.versionId)).toMatchObject({
        kind: "found",
        version: {
          sequenceNumber: previous.sequenceNumber + 1,
          texts: A_TEXTS,
          reviews: A_REVIEWS,
          changeCount: 1,
          publishedByAccountId: staff.accountId,
          isNewest: true,
        },
      });
      expect(await world.store.readNewestVersionId()).toEqual({
        versionId: result.versionId,
        sequenceNumber: previous.sequenceNumber + 1,
      });
      const draft = await world.store.readDraft();
      expect(draft.changes).toEqual({});
      expect(draft.draftRevision).not.toBe(revisionBefore);
      expect(draft.baseSequenceNumber).toBe(previous.sequenceNumber + 1);
      expect((await world.store.listVersions({ page: 1 })).total).toBe(
        versionsBefore + 1,
      );
      const published = (await world.auditEventsOf(staff.accountId)).filter(
        (event) => event.action === "translation-published",
      );
      expect(published).toEqual([
        {
          action: "translation-published",
          designId: undefined,
          detail: {
            sequenceNumber: previous.sequenceNumber + 1,
            changeCount: 1,
          },
        },
      ]);
    });

    it("never edits the version it follows: its documents and its place in history stay as they were", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const first = await publish(world, staff);
      if (first.kind !== "ok") throw new Error("the first publish must land");
      const firstStored = await world.store.readVersion(first.versionId);

      const second = await publish(world, staff, {
        texts: {
          ru: { "contract.never.a.deployed.key": { text: "Т", base: null } },
        },
      });

      expect(second.kind).toBe("ok");
      const after = await world.store.readVersion(first.versionId);
      if (after.kind !== "found" || firstStored.kind !== "found") {
        throw new Error("the first version must stay readable");
      }
      expect(after.version.isNewest).toBe(false);
      expect(after.version.texts).toEqual(firstStored.version.texts);
      expect(after.version.reviews).toEqual(firstStored.version.reviews);
    });

    it("is changed-meanwhile, with no version, no draft change and no audit row, when a draft write landed after the dialog's read (S1, A2-4 race arm)", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const shownRevision = await draftRevisionOf(world);
      const newestShown = await newestSequenceOf(world);
      await world.store.writeDraft({
        expectedDraftRevision: shownRevision,
        changes: A_DRAFT,
        audit: draftChangedBy(await world.aStaffMember()),
      });
      const before = await stateOf(world, staff);

      const result = await world.store.publish({
        expectedDraftRevision: shownRevision,
        expectedSequenceNumber: newestShown,
        texts: A_TEXTS,
        reviews: A_REVIEWS,
        changeCount: 1,
        audit: publishedBy(staff, newestShown + 1),
      });

      expect(result).toBe(CHANGED_MEANWHILE);
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("is changed-meanwhile when the newest version is no longer the one it was shown, whatever the draft", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const shown = await newestSequenceOf(world);
      await publish(world, staff);
      const before = await stateOf(world, staff);

      const result = await world.store.publish({
        expectedDraftRevision: before.draft.draftRevision,
        expectedSequenceNumber: shown,
        texts: A_TEXTS,
        reviews: A_REVIEWS,
        changeCount: 1,
        audit: publishedBy(staff, shown + 1),
      });

      expect(result).toBe(CHANGED_MEANWHILE);
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("gives exactly one version and one changed-meanwhile to two publishes at one expected sequence, and resets the draft once (A2-4)", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const other = await world.aStaffMember();
      const revision = await draftRevisionOf(world);
      const shown = await newestSequenceOf(world);
      const versionsBefore = (await world.store.listVersions({ page: 1 }))
        .total;
      const request = (by: DashboardStaffMember) => ({
        expectedDraftRevision: revision,
        expectedSequenceNumber: shown,
        texts: A_TEXTS,
        reviews: A_REVIEWS,
        changeCount: 1,
        audit: publishedBy(by, shown + 1),
      });

      const answers = await Promise.all([
        world.store.publish(request(staff)),
        world.store.publish(request(other)),
      ]);

      expect(answers.filter((answer) => answer.kind === "ok")).toHaveLength(1);
      expect(
        answers.filter((answer) => answer === CHANGED_MEANWHILE),
      ).toHaveLength(1);
      expect((await world.store.listVersions({ page: 1 })).total).toBe(
        versionsBefore + 1,
      );
      expect(await newestSequenceOf(world)).toBe(shown + 1);
      const audited = [
        ...(await world.auditEventsOf(staff.accountId)),
        ...(await world.auditEventsOf(other.accountId)),
      ].filter((event) => event.action === "translation-published");
      expect(audited).toHaveLength(1);
    });

    it("leaves no version and the draft untouched when the audit row cannot be written, because the id is taken (A2-4)", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const takenId = nanoid();
      await world.store.writeDraft({
        expectedDraftRevision: await draftRevisionOf(world),
        changes: A_DRAFT,
        audit: draftChangedBy(staff, takenId),
      });
      const before = await stateOf(world, staff);

      const failure = await failureOf(async () =>
        world.store.publish({
          expectedDraftRevision: before.draft.draftRevision,
          expectedSequenceNumber: before.newest.sequenceNumber,
          texts: A_TEXTS,
          reviews: A_REVIEWS,
          changeCount: 1,
          audit: publishedBy(staff, before.newest.sequenceNumber + 1, takenId),
        }),
      );

      expect(failure).toBe("database");
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("refuses, before any statement, a request no table would hold, a number at the bound, or a document over 2 MiB (A2-6, N4)", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = await stateOf(world, staff);

      const refusals = await Promise.all([
        failureOf(() => publish(world, staff, { texts: [] })),
        failureOf(() => publish(world, staff, { reviews: "text" })),
        failureOf(() => publish(world, staff, { changeCount: -1 })),
        failureOf(() => publish(world, staff, { changeCount: 1.5 })),
        failureOf(() => publish(world, staff, { expectedSequenceNumber: 0 })),
        failureOf(() =>
          publish(world, staff, {
            expectedSequenceNumber: MAX_TRANSLATION_SEQUENCE_NUMBER,
          }),
        ),
        failureOf(() => publish(world, staff, { expectedDraftRevision: "01" })),
        failureOf(() =>
          publish(world, staff, {
            texts: { ro: { key: "x".repeat(MAX_TRANSLATION_DOCUMENT_BYTES) } },
          }),
        ),
        failureOf(() =>
          publish(world, staff, { audit: draftChangedBy(staff) }),
        ),
      ]);

      expect(refusals).toEqual([
        "invalid-request",
        "invalid-request",
        "invalid-request",
        "invalid-request",
        "invalid-request",
        "invalid-request",
        "invalid-request",
        "too-large",
        "invalid-request",
      ]);
      expect(await stateOf(world, staff)).toEqual(before);
    });
  });
}

function describeRestore(
  suiteName: string,
  newWorld: () => Promise<TranslationWorld>,
): void {
  describe(`${suiteName}: restoreToDraft`, () => {
    it("puts the changes in the draft at a new revision and the shown newest version as its base, writes one audit row, and publishes nothing", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const revisionBefore = await draftRevisionOf(world);
      const newest = await world.store.readNewestVersionId();
      const versionsBefore = (await world.store.listVersions({ page: 1 }))
        .total;

      const result = await world.store.restoreToDraft({
        expectedDraftRevision: revisionBefore,
        expectedNewestSequenceNumber: newest.sequenceNumber,
        changes: A_DRAFT,
        audit: restoredBy(staff),
      });

      const draft = await world.store.readDraft();
      expect(result).toEqual({
        kind: "ok",
        draftRevision: draft.draftRevision,
      });
      expect(draft.draftRevision).not.toBe(revisionBefore);
      expect(draft.changes).toEqual(A_DRAFT);
      expect(draft.baseSequenceNumber).toBe(newest.sequenceNumber);
      expect((await world.store.listVersions({ page: 1 })).total).toBe(
        versionsBefore,
      );
      expect(await world.store.readNewestVersionId()).toEqual(newest);
      expect(await world.auditEventsOf(staff.accountId)).toEqual([
        {
          action: "translation-restored-to-draft",
          designId: undefined,
          detail: { fromSequenceNumber: 1 },
        },
      ]);
    });

    it("changes nothing when the draft revision it was shown no longer holds (S1)", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const shownRevision = await draftRevisionOf(world);
      const shownNewest = await newestSequenceOf(world);
      await world.store.writeDraft({
        expectedDraftRevision: shownRevision,
        changes: A_DRAFT,
        audit: draftChangedBy(await world.aStaffMember()),
      });
      const before = await stateOf(world, staff);

      const result = await world.store.restoreToDraft({
        expectedDraftRevision: shownRevision,
        expectedNewestSequenceNumber: shownNewest,
        changes: {},
        audit: restoredBy(staff),
      });

      expect(result).toBe(CHANGED_MEANWHILE);
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("changes nothing when the newest version is no longer the one it was shown (S1)", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const shownNewest = await newestSequenceOf(world);
      await publish(world, await world.aStaffMember());
      const before = await stateOf(world, staff);

      const result = await world.store.restoreToDraft({
        expectedDraftRevision: before.draft.draftRevision,
        expectedNewestSequenceNumber: shownNewest,
        changes: {},
        audit: restoredBy(staff),
      });

      expect(result).toBe(CHANGED_MEANWHILE);
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("refuses before any statement a change set that is not a document, and one over 2 MiB", async () => {
      const world = await newWorld();
      const staff = await world.aStaffMember();
      const before = await stateOf(world, staff);
      const restore = (changes: unknown) =>
        world.store.restoreToDraft({
          expectedDraftRevision: before.draft.draftRevision,
          expectedNewestSequenceNumber: before.newest.sequenceNumber,
          changes,
          audit: restoredBy(staff),
        });

      expect(await failureOf(() => restore([]))).toBe("invalid-request");
      expect(
        await failureOf(() =>
          restore({ texts: "x".repeat(MAX_TRANSLATION_DOCUMENT_BYTES) }),
        ),
      ).toBe("too-large");
      expect(await stateOf(world, staff)).toEqual(before);
    });
  });
}

/**
 * S9 (A2-8): the live-session test is in the statement, so a session that stopped being a live administrator's between the
 * request's own check and the write changes nothing and writes no audit row. The world signs each kind of actor in and
 * out; what the store sees is the session as it stands when the write arrives.
 */
function describeWhoMayWrite(
  suiteName: string,
  newWorld: () => Promise<TranslationWorld>,
): void {
  const actors = [
    [
      "a revoked session",
      (world: TranslationWorld) => world.aStaffMemberWhoseSessionIsRevoked(),
    ],
    [
      "an operator's session",
      (world: TranslationWorld) => world.aStaffMemberWhoIsNotAnAdministrator(),
    ],
    [
      "a client's session",
      (world: TranslationWorld) => world.aClientWithALiveSession(),
    ],
    [
      "an administrator's session after a demotion",
      (world: TranslationWorld) => world.aStaffMemberDemotedAfterSigningIn(),
    ],
  ] as const;

  describe.each(actors)(`${suiteName}: with %s`, (_name, actor) => {
    it("refuses a draft write as not-recorded, and changes nothing", async () => {
      const world = await newWorld();
      const staff = await actor(world);
      const before = await stateOf(world, staff);

      const failure = await failureOf(() =>
        world.store.writeDraft({
          expectedDraftRevision: before.draft.draftRevision,
          changes: A_DRAFT,
          audit: draftChangedBy(staff),
        }),
      );

      expect(failure).toBe("not-recorded");
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("refuses a publish as not-recorded, with no version and no audit row", async () => {
      const world = await newWorld();
      const staff = await actor(world);
      const before = await stateOf(world, staff);

      const failure = await failureOf(() => publish(world, staff));

      expect(failure).toBe("not-recorded");
      expect(await stateOf(world, staff)).toEqual(before);
    });

    it("refuses a restore as not-recorded, and changes nothing", async () => {
      const world = await newWorld();
      const staff = await actor(world);
      const before = await stateOf(world, staff);

      const failure = await failureOf(() =>
        world.store.restoreToDraft({
          expectedDraftRevision: before.draft.draftRevision,
          expectedNewestSequenceNumber: before.newest.sequenceNumber,
          changes: A_DRAFT,
          audit: restoredBy(staff),
        }),
      );

      expect(failure).toBe("not-recorded");
      expect(await stateOf(world, staff)).toEqual(before);
    });
  });
}
