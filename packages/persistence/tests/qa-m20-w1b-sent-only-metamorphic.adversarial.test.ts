import { fc } from "@fast-check/vitest";
import {
  KITCHEN_L_DESIGN,
  STAFF_KITCHEN_PAGE_SIZE,
  STAFF_KITCHEN_SEGMENTS,
} from "@lemnaria/configurator-domain";
import type {
  RequestStatus,
  StaffKitchenQuery,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  FakeStaffKitchenReader,
  FakeStaffKitchenReaderTables,
} from "../src/fake-staff-kitchen-reader.js";
import type { PlantedStaffKitchen } from "../src/fake-staff-kitchen-reader.js";
import { parseOrganizationId } from "../src/organization-directory.js";

/**
 * M20 Q5, W1 second slice, QA of claim (a) at the reader: under `sent-only` a world that holds unsent kitchens answers
 * every list query, every one-kitchen read and the changed count exactly as the same world with those kitchens removed
 * answers them under `sent-or-owned`. That one equality holds the totals, the page cuts, the order, the search and
 * status filters, `onlyChanged` and `changedCount` together, which a list of examples cannot: an unsent kitchen that
 * leaks into any of them moves a count or a page boundary.
 */

const ORGANIZATION = parseOrganizationId(9);
const SENT_AT = new Date("2026-10-18T09:00:00.000Z");
const BASE_TIME_MS = Date.UTC(2026, 9, 1);
const MINUTE_MS = 60_000;
const MAXIMUM_KITCHENS = 70;
const CLIENT_COUNT = 4;
const STATUSES: readonly (RequestStatus | null)[] = [
  null,
  "new",
  "contacted",
  "closed",
];
const SEARCHES = [null, "ana", "client-0", "zzz-no-one"] as const;

interface KitchenMarks {
  readonly isSent: boolean;
  /** Which client owns it, or `null` for a visitor's. */
  readonly client: number | null;
  readonly isHidden: boolean;
  readonly isDeleted: boolean;
  readonly status: RequestStatus | null;
  /** A request at a revision other than the kitchen's makes a sent kitchen changed after seen. */
  readonly isChangedAfterSent: boolean;
  readonly minute: number;
}

const marksArbitrary: fc.Arbitrary<KitchenMarks> = fc.record({
  isSent: fc.boolean(),
  client: fc.option(fc.integer({ min: 0, max: CLIENT_COUNT - 1 }), {
    nil: null,
  }),
  isHidden: fc.boolean(),
  isDeleted: fc.integer({ min: 0, max: 9 }).map((roll) => roll === 0),
  status: fc.constantFrom(...STATUSES),
  isChangedAfterSent: fc.boolean(),
  minute: fc.integer({ min: 0, max: 40 }),
});

const queryArbitrary: fc.Arbitrary<StaffKitchenQuery> = fc
  .record({
    segment: fc.constantFrom(...STAFF_KITCHEN_SEGMENTS),
    status: fc.constantFrom(...STATUSES),
    search: fc.constantFrom(...SEARCHES),
    page: fc.integer({ min: 1, max: 5 }),
    onlyChanged: fc.boolean(),
  })
  .map(({ segment, status, search, page, onlyChanged }) => ({
    segment,
    status: segment === "sent" ? status : null,
    search,
    page,
    ...(onlyChanged ? { onlyChanged: true as const } : {}),
  }));

function idOf(index: number): string {
  return `K${String(index).padStart(20, "0")}`;
}

function clientIdOf(client: number): string {
  return `C${String(client).padStart(20, "0")}`;
}

function newReader(
  marks: readonly KitchenMarks[],
  isKept: (marks: KitchenMarks) => boolean,
): FakeStaffKitchenReader {
  const reader = new FakeStaffKitchenReader(
    ORGANIZATION,
    {},
    new FakeStaffKitchenReaderTables(),
  );
  for (let client = 0; client < CLIENT_COUNT; client += 1) {
    reader.plantAccount({
      id: clientIdOf(client),
      email: `client-${String(client)}@example.test`,
      name: client % 2 === 0 ? "Ana Client" : "Ion Client",
      phone: null,
      address: null,
    });
  }
  marks.forEach((mark, index) => {
    if (isKept(mark)) plantKitchen(reader, mark, index);
  });
  return reader;
}

function plantKitchen(
  reader: FakeStaffKitchenReader,
  mark: KitchenMarks,
  index: number,
): void {
  const id = idOf(index);
  const kitchen: PlantedStaffKitchen = {
    id,
    name: null,
    design: KITCHEN_L_DESIGN,
    accountId: mark.client === null ? null : clientIdOf(mark.client),
    sentAt: mark.isSent ? SENT_AT : null,
    updatedAt: new Date(BASE_TIME_MS + mark.minute * MINUTE_MS),
    isHidden: mark.isHidden,
    isDeletedByClient: mark.isDeleted,
    revision: "5",
  };
  reader.plantKitchen(kitchen);
  if (mark.status !== null && mark.isSent) {
    reader.plantStatus({
      designId: id,
      status: mark.status,
      changedByAccountId: clientIdOf(0),
      changedAt: SENT_AT,
    });
  }
  if (mark.isSent) {
    reader.plantRequest({
      clientRequestId: `R${String(index).padStart(20, "0")}`,
      designId: id,
      reference: `LM-${String(index)}`,
      createdAt: SENT_AT,
      designRevision: mark.isChangedAfterSent ? "4" : "5",
    });
  }
}

const isSent = (mark: KitchenMarks): boolean => mark.isSent;
const isAnything = (): boolean => true;

describe("sent-only equals the world without the unsent kitchens", () => {
  it("answers every list query as the world holding only the sent kitchens does, whatever the kitchens, segment, filter or page", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(marksArbitrary, { maxLength: MAXIMUM_KITCHENS }),
        fc.array(queryArbitrary, { minLength: 1, maxLength: 6 }),
        async (marks, queries) => {
          const everything = newReader(marks, isAnything);
          const sentOnly = newReader(marks, isSent);

          for (const query of queries) {
            const seen = await everything.listPage(query, "sent-only");
            const expected = await sentOnly.listPage(query, "sent-or-owned");

            expect(seen).toEqual(expected);
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it("reads every kitchen as the world holding only the sent kitchens does, and an unsent one as none", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(marksArbitrary, { maxLength: 30 }),
        async (marks) => {
          const everything = newReader(marks, isAnything);
          const sentOnly = newReader(marks, isSent);

          for (let index = 0; index < marks.length; index += 1) {
            const seen = await everything.readOne(idOf(index), "sent-only");
            const expected = await sentOnly.readOne(
              idOf(index),
              "sent-or-owned",
            );

            expect(seen).toEqual(expected);
            if (marks[index]?.isSent !== true) {
              expect(seen).toEqual({ kind: "none" });
            }
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  it("counts the changed kitchens as the world holding only the sent kitchens does", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(marksArbitrary, { maxLength: MAXIMUM_KITCHENS }),
        async (marks) => {
          const everything = newReader(marks, isAnything);
          const sentOnly = newReader(marks, isSent);

          expect(await everything.countChanged()).toBe(
            await sentOnly.countChanged(),
          );
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe("sent-only, on cases a generator is unlikely to land", () => {
  function plantedWorld(unsentCount: number, sentCount: number) {
    const marks: KitchenMarks[] = [
      ...Array.from({ length: unsentCount }, (_, index) => ({
        isSent: false,
        client: 0,
        isHidden: false,
        isDeleted: false,
        status: null,
        isChangedAfterSent: false,
        minute: index,
      })),
      ...Array.from({ length: sentCount }, (_, index) => ({
        isSent: true,
        client: 1,
        isHidden: false,
        isDeleted: false,
        status: null,
        isChangedAfterSent: true,
        minute: index,
      })),
    ];
    return { marks, reader: newReader(marks, isAnything) };
  }

  it("pages through more than a page of sent kitchens interleaved with more than a page of unsent ones, seeing each sent kitchen once and no unsent one", async () => {
    const { marks, reader } = plantedWorld(
      STAFF_KITCHEN_PAGE_SIZE + 5,
      STAFF_KITCHEN_PAGE_SIZE * 2 + 3,
    );
    const sentIds = new Set(
      marks.flatMap((mark, index) => (mark.isSent ? [idOf(index)] : [])),
    );
    const listed: string[] = [];

    for (let page = 1; page <= 4; page += 1) {
      const answer = await reader.listPage(
        { segment: "all", status: null, search: null, page },
        "sent-only",
      );
      expect(answer.total).toBe(sentIds.size);
      listed.push(...answer.kitchens.map((kitchen) => kitchen.id));
    }

    expect(new Set(listed)).toEqual(sentIds);
    expect(listed).toHaveLength(sentIds.size);
  });

  it("finds a client who has only unsent kitchens by a search, in no segment", async () => {
    const { reader } = plantedWorld(3, 2);

    for (const segment of STAFF_KITCHEN_SEGMENTS) {
      const answer = await reader.listPage(
        { segment, status: null, search: "client-0", page: 1 },
        "sent-only",
      );

      expect([segment, answer.total, answer.kitchens]).toEqual([
        segment,
        0,
        [],
      ]);
    }
  });

  it("answers a world of unsent kitchens only as an empty one: no total, no page, no changed count", async () => {
    const { reader } = plantedWorld(25, 0);

    const answer = await reader.listPage(
      { segment: "all", status: null, search: null, page: 1 },
      "sent-only",
    );

    expect(answer).toEqual({
      total: 0,
      changedCount: 0,
      kitchens: [],
      page: 1,
      pageSize: STAFF_KITCHEN_PAGE_SIZE,
    });
  });

  it("still lists the unsent owned kitchens under sent-or-owned, so the manufacturer's list is what it was", async () => {
    const { reader } = plantedWorld(6, 2);

    const answer = await reader.listPage(
      { segment: "all", status: null, search: null, page: 1 },
      "sent-or-owned",
    );

    expect(answer.total).toBe(8);
  });
});
