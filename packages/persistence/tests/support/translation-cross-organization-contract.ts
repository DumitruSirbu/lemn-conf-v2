import { describe, expect, it } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import {
  TRANSLATION_VERSION_ONE_ID,
  TranslationStoreError,
  VERSION_NOT_FOUND,
} from "../../src/translation-store.js";
import type { TranslationStoreFailure } from "../../src/translation-store.js";
import type { DashboardStaffMember } from "./dashboard-contract-support.js";
import { translationAuditOf } from "./translation-store-contract.js";
import type { TranslationWorld } from "./translation-store-contract.js";

/** A version a test planted: its minted id, the number it was given and the documents it holds. */
export interface PlantedTranslationVersion {
  readonly versionId: string;
  readonly sequenceNumber: number;
  readonly texts: unknown;
  readonly reviews: unknown;
}

/**
 * What the cross-organization contract needs of a world beyond the translation contract's: the other organization over
 * the same tables, versions planted at numbers the world chooses (each higher than the one before, over both
 * organizations, so the second organization's maximum is the higher), and a way to remove what the world planted. An
 * organization of a world holds no version and no draft until a plant gives it a version: Lemnaria's version 1 is not
 * every organization's.
 */
export interface TranslationOrganizationWorld extends TranslationWorld {
  readonly organizationId: OrganizationId;
  /** The other organization over the same tables (F-1's organization B). */
  rival(): TranslationOrganizationWorld;
  /** Plants one version of this organization, with documents that carry `label`, at the next number. */
  plantVersion(label: string): Promise<PlantedTranslationVersion>;
  /** Removes every row this world planted or signed in, by the ids it made. */
  dispose(): Promise<void>;
}

/** The two keys a reader of the documents tells one version's from another's by. */
export function documentsLabelled(label: string): {
  readonly texts: unknown;
  readonly reviews: unknown;
} {
  return {
    texts: { ro: { "contract.labelled.key": { text: label, base: label } } },
    reviews: { "contract.labelled.key": { ro: label, ru: null } },
  };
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

async function inTwoOrganizations(
  newWorld: () => Promise<TranslationOrganizationWorld>,
  run: (
    own: TranslationOrganizationWorld,
    rival: TranslationOrganizationWorld,
  ) => Promise<void>,
): Promise<void> {
  const own = await newWorld();
  const rival = own.rival();
  try {
    await run(own, rival);
  } finally {
    await rival.dispose();
    await own.dispose();
  }
}

/** A's two versions are planted first and B's two after them, so B's newest number is the higher of the four. */
async function plantedInBoth(
  own: TranslationOrganizationWorld,
  rival: TranslationOrganizationWorld,
) {
  const ownFirst = await own.plantVersion("A one");
  const ownNewest = await own.plantVersion("A two");
  const rivalFirst = await rival.plantVersion("B one");
  const rivalNewest = await rival.plantVersion("B two");
  expect(rivalNewest.sequenceNumber).toBeGreaterThan(ownNewest.sequenceNumber);
  return { ownFirst, ownNewest, rivalFirst, rivalNewest };
}

/**
 * M18 W6b-7 (F-1 for the translation reads) and W6b-2 (the staff actor of the translation writes), run against the
 * fake and against the live test database. Every case is its own world over two organizations and removes what it
 * planted, so a case sees an organization with no version as the first one does.
 */
export function describeTranslationCrossOrganizationContract(
  suiteName: string,
  newWorld: () => Promise<TranslationOrganizationWorld>,
): void {
  describeReadsUnderTwoOrganizations(suiteName, newWorld);
  describeAnOrganizationWithNoVersion(suiteName, newWorld);
  describeWritesUnderTheOtherOrganizationsSession(suiteName, newWorld);
}

function describeReadsUnderTwoOrganizations(
  suiteName: string,
  newWorld: () => Promise<TranslationOrganizationWorld>,
): void {
  describe(`${suiteName}: reading with two organizations' versions planted`, () => {
    it("names the organization's own newest version, though the other organization's number is higher", async () => {
      await inTwoOrganizations(newWorld, async (own, rival) => {
        const planted = await plantedInBoth(own, rival);

        expect(await own.store.readNewestVersionId()).toEqual({
          versionId: planted.ownNewest.versionId,
          sequenceNumber: planted.ownNewest.sequenceNumber,
        });
        expect(await rival.store.readNewestVersionId()).toEqual({
          versionId: planted.rivalNewest.versionId,
          sequenceNumber: planted.rivalNewest.sequenceNumber,
        });
      });
    });

    it("marks the organization's own newest version as the newest, and no other", async () => {
      await inTwoOrganizations(newWorld, async (own, rival) => {
        const planted = await plantedInBoth(own, rival);

        const newest = await own.store.readVersion(planted.ownNewest.versionId);
        const first = await own.store.readVersion(planted.ownFirst.versionId);

        expect(newest).toMatchObject({
          kind: "found",
          version: { isNewest: true },
        });
        expect(first).toMatchObject({
          kind: "found",
          version: { isNewest: false },
        });
      });
    });

    it("lists the organization's own versions and its own total, the newest first and alone as the newest", async () => {
      await inTwoOrganizations(newWorld, async (own, rival) => {
        const planted = await plantedInBoth(own, rival);

        const page = await own.store.listVersions({ page: 1 });

        expect(page.total).toBe(2);
        expect(page.versions.map(({ versionId }) => versionId)).toEqual([
          planted.ownNewest.versionId,
          planted.ownFirst.versionId,
        ]);
        expect(page.versions.map(({ isNewest }) => isNewest)).toEqual([
          true,
          false,
        ]);
      });
    });

    it("reads the texts, the reviews and the version of the organization's own ids, with the documents planted", async () => {
      await inTwoOrganizations(newWorld, async (own, rival) => {
        const planted = await plantedInBoth(own, rival);
        const { ownNewest } = planted;

        expect(await own.store.readTexts(ownNewest.versionId)).toEqual({
          kind: "found",
          texts: ownNewest.texts,
        });
        expect(await own.store.readReviews(ownNewest.versionId)).toEqual({
          kind: "found",
          reviews: ownNewest.reviews,
        });
        expect(await own.store.readVersion(ownNewest.versionId)).toMatchObject({
          kind: "found",
          version: {
            versionId: ownNewest.versionId,
            sequenceNumber: ownNewest.sequenceNumber,
            texts: ownNewest.texts,
            reviews: ownNewest.reviews,
          },
        });
      });
    });

    it("knows no version, texts or reviews of the other organization's ids, in either direction", async () => {
      await inTwoOrganizations(newWorld, async (own, rival) => {
        const planted = await plantedInBoth(own, rival);

        for (const { versionId } of [planted.rivalFirst, planted.rivalNewest]) {
          expect(await own.store.readTexts(versionId)).toBe(VERSION_NOT_FOUND);
          expect(await own.store.readReviews(versionId)).toBe(
            VERSION_NOT_FOUND,
          );
          expect(await own.store.readVersion(versionId)).toBe(
            VERSION_NOT_FOUND,
          );
        }
        for (const { versionId } of [planted.ownFirst, planted.ownNewest]) {
          expect(await rival.store.readTexts(versionId)).toBe(
            VERSION_NOT_FOUND,
          );
          expect(await rival.store.readVersion(versionId)).toBe(
            VERSION_NOT_FOUND,
          );
        }
      });
    });
  });
}

function describeAnOrganizationWithNoVersion(
  suiteName: string,
  newWorld: () => Promise<TranslationOrganizationWorld>,
): void {
  describe(`${suiteName}: an organization that holds no version and no draft`, () => {
    it("answers as an empty table does: no newest version and no draft to read, a total of nothing", async () => {
      await inTwoOrganizations(newWorld, async (own, rival) => {
        await rival.plantVersion("B one");
        await rival.plantVersion("B two");

        expect(await failureOf(() => own.store.readNewestVersionId())).toBe(
          "unexpected-answer",
        );
        expect(await failureOf(() => own.store.readDraft())).toBe(
          "unexpected-answer",
        );
        expect(await own.store.listVersions({ page: 1 })).toMatchObject({
          total: 0,
          versions: [],
        });
      });
    });

    it("never holds version 1, which is Lemnaria's and no other organization's", async () => {
      await inTwoOrganizations(newWorld, async (own, rival) => {
        await rival.plantVersion("B one");

        expect(await own.store.readVersion(TRANSLATION_VERSION_ONE_ID)).toBe(
          VERSION_NOT_FOUND,
        );
        expect(await own.store.readTexts(TRANSLATION_VERSION_ONE_ID)).toBe(
          VERSION_NOT_FOUND,
        );
        expect(await own.store.readReviews(TRANSLATION_VERSION_ONE_ID)).toBe(
          VERSION_NOT_FOUND,
        );
      });
    });
  });
}

type Write = readonly [
  string,
  (
    world: TranslationOrganizationWorld,
    staff: DashboardStaffMember,
  ) => Promise<unknown>,
];

const WRITES: readonly Write[] = [
  [
    "a draft write",
    (world, staff) =>
      world.store.writeDraft({
        expectedDraftRevision: "0",
        changes: {},
        audit: translationAuditOf(staff, "translation-draft-changed", {
          locale: "ro",
          kind: "set",
          key: "contract.labelled.key",
        }),
      }),
  ],
  [
    "a publish",
    (world, staff) =>
      world.store.publish({
        expectedDraftRevision: "0",
        expectedSequenceNumber: 1,
        texts: {},
        reviews: {},
        changeCount: 1,
        audit: translationAuditOf(staff, "translation-published", {
          sequenceNumber: 2,
          changeCount: 1,
        }),
      }),
  ],
  [
    "a restore",
    (world, staff) =>
      world.store.restoreToDraft({
        expectedDraftRevision: "0",
        expectedNewestSequenceNumber: 1,
        changes: {},
        audit: translationAuditOf(staff, "translation-restored-to-draft", {
          fromSequenceNumber: 1,
        }),
      }),
  ],
];

function describeWritesUnderTheOtherOrganizationsSession(
  suiteName: string,
  newWorld: () => Promise<TranslationOrganizationWorld>,
): void {
  describe.each(WRITES)(
    `${suiteName}: %s under one organization with the live administrator session of the other`,
    (_name, write) => {
      it("is refused as not-recorded, and writes no version and no audit row anywhere", async () => {
        await inTwoOrganizations(newWorld, async (own, rival) => {
          await plantedInBoth(own, rival);
          const rivalStaff = await rival.aStaffMember();
          const before = {
            own: (await own.store.listVersions({ page: 1 })).total,
            rival: (await rival.store.listVersions({ page: 1 })).total,
            audited: await own.auditEventsOf(rivalStaff.accountId),
          };
          expect(before.own).toBe(2);
          expect(before.rival).toBe(2);

          const failure = await failureOf(() => write(own, rivalStaff));

          expect(failure).toBe("not-recorded");
          expect(await own.store.listVersions({ page: 1 })).toMatchObject({
            total: before.own,
          });
          expect(await rival.store.listVersions({ page: 1 })).toMatchObject({
            total: before.rival,
          });
          expect(await own.auditEventsOf(rivalStaff.accountId)).toEqual(
            before.audited,
          );
          expect(before.audited).toEqual([]);
        });
      });
    },
  );
}
