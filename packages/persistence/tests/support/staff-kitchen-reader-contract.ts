import {
  KITCHEN_L_DESIGN,
  MAX_IDENTIFIER_LENGTH,
  MAX_PLACEMENTS,
  STAFF_KITCHEN_PAGE_SIZE,
} from "@lemnaria/configurator-domain";
import type {
  Design,
  RequestStatus,
  StaffKitchenQuery,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  NOTES_READ_LIMIT,
  StaffKitchenReaderError,
} from "../../src/staff-kitchen-reader.js";
import type {
  StaffKitchenDetail,
  StaffKitchenPage,
  StaffKitchenReader,
  StaffListedKitchen,
} from "../../src/staff-kitchen-reader.js";
import { rejectionOf } from "./rejection-of.js";
import { expectPlantRefusedBy } from "./refused-plant.js";
import type { ForbiddenState } from "./refused-plant.js";

export interface ClientAccount {
  readonly accountId: string;
  /** As typed: mixed case. The stored normal form is its lower case. */
  readonly email: string;
  readonly name: string | null;
  readonly phone: string | null;
  /** The profile's postal address as stored. */
  readonly address: string | null;
}

export interface StaffAccount {
  readonly accountId: string;
  readonly email: string;
  readonly name: string | null;
}

export interface KitchenSpec {
  readonly client: ClientAccount | null;
  /** Defaults to a fresh id. */
  readonly id?: string;
  readonly name?: string | null;
  /** Defaults to `null`: a draft. */
  readonly sentAt?: Date | null;
  readonly updatedAt: Date;
  readonly isHidden?: boolean;
  readonly isDeletedByClient?: boolean;
  /** Defaults to `readable`. */
  readonly document?: "readable" | "unreadable";
}

export interface RequestSpec {
  readonly designId: string;
  readonly createdAt: Date;
  readonly clientRequestId?: string;
  /** The design revision the request was sent at; `"1"`, where every design starts, when absent. */
  readonly designRevision?: string;
  /** The total in the request's snapshot. Absent: the snapshot stored totals nothing it names (`{}`). */
  readonly pricedTotal?: {
    readonly totalMinor: number;
    readonly currency: "MDL";
  };
  /**
   * The snapshot's `lines` member as stored, of whatever shape (a string and an object included). Absent: the snapshot
   * has no `lines` member.
   */
  readonly pricedLines?: unknown;
}

export interface SentCopySpec {
  readonly clientRequestId: string;
  readonly createdAt: Date;
  /** Sixty-four lower-case hex digits; defaults to a random one. */
  readonly tokenHash?: string;
  readonly isRevoked?: boolean;
  readonly design: Design | "unreadable";
}

export interface StatusSpec {
  readonly designId: string;
  /** The stored text, whatever it is. */
  readonly status: string;
  readonly changedBy: StaffAccount;
  readonly changedAt: Date;
}

export interface NoteSpec {
  readonly designId: string;
  readonly author: StaffAccount;
  readonly text: string;
  readonly createdAt: Date;
  readonly id?: string;
}

/**
 * What the contract needs of a reader's surroundings. The fake and the live test database each build one, so the same
 * assertions run against both. The live database is shared and other rows may sit in it, so every list assertion is
 * scoped either by `marker` (a search that only this world's accounts contain) or by an `era` (an instant later than
 * any other row's, which puts a row at the head of the segment it belongs to).
 */
export interface KitchenWorld {
  readonly reader: StaffKitchenReader;
  /** Lower-case letters and digits, in the e-mail and name of every account this world makes. */
  readonly marker: string;
  /** Twenty upper-case letters: an id ending in one more letter sorts the same under every collation. */
  readonly idPrefix: string;
  /** An instant later than every earlier call's and than any row not made by this world. */
  nextEra(): Date;
  aClient(spec?: {
    readonly name?: string | null;
    readonly phone?: string | null;
    /** Defaults to an address only this world's accounts hold; `null` stores none. */
    readonly address?: string | null;
    /** What the e-mail search reads. Defaults to the e-mail in lower case. */
    readonly emailNormalForm?: string;
  }): Promise<ClientAccount>;
  aStaffMember(): Promise<StaffAccount>;
  aKitchen(spec: KitchenSpec): Promise<string>;
  /** Returns the reference of the request, which the world makes unique. */
  aRequest(spec: RequestSpec): Promise<{
    readonly clientRequestId: string;
    readonly reference: string;
  }>;
  aSentCopy(spec: SentCopySpec): Promise<void>;
  aStatus(spec: StatusSpec): Promise<void>;
  aNote(spec: NoteSpec): Promise<string>;
  /** `count` notes, the nth (from 0) written at `firstAt` plus n minutes with the text `note n`. */
  someNotes(spec: {
    readonly designId: string;
    readonly author: StaffAccount;
    readonly count: number;
    readonly firstAt: Date;
  }): Promise<void>;
  /** Removes the account's row, as an erasure would, leaving every row that names it. */
  removeAccount(accountId: string): Promise<void>;
  /**
   * The kitchen's client saves it once more: the revision it now has, as text. A new kitchen is at revision `"1"`. No
   * test does arithmetic on a revision; the fake counts and the live database moves its own column.
   */
  saveKitchen(designId: string): Promise<string>;
  /** A staff member opens the kitchen, which records the revision the page displayed as seen (A-12). */
  markSeen(designId: string, displayedRevision: string): Promise<void>;
  /** Writes the kitchen's seen row around the store, as a holder of the application credential could: any revision. */
  plantSeenMark(designId: string, revision: string): Promise<void>;
  /** The revision `steps` saves after `revision`, asked of the database in the live world, so no test does arithmetic. */
  aRevisionAfter(revision: string, steps: number): Promise<string>;
}

export const CURRENT_DESIGN: Design = KITCHEN_L_DESIGN;
export const SENT_DESIGN: Design = {
  ...KITCHEN_L_DESIGN,
  updatedAt: "2026-09-09T09:09:09.000Z",
};
export const OLDER_SENT_DESIGN: Design = {
  ...KITCHEN_L_DESIGN,
  updatedAt: "2026-07-07T07:07:07.000Z",
};

const ONE_MINUTE_MS = 60_000;
const ROWS_ACROSS_TWO_PAGES = 27;
const PAGE_SIZE = 20;
const LAST_COUNTABLE_PAGE = Math.floor(Number.MAX_SAFE_INTEGER / PAGE_SIZE);
const INITIAL_STATUS: RequestStatus = "new";

function queryOf(
  overrides: Partial<StaffKitchenQuery> = {},
): StaffKitchenQuery {
  return { segment: "sent", status: null, search: null, page: 1, ...overrides };
}

function at(era: Date, minutes: number): Date {
  return new Date(era.getTime() + minutes * ONE_MINUTE_MS);
}

async function failureOf(
  pending: PromiseLike<unknown>,
): Promise<StaffKitchenReaderError> {
  const failure = await rejectionOf(pending);
  expect(failure).toBeInstanceOf(StaffKitchenReaderError);
  return failure as StaffKitchenReaderError;
}

async function foundKitchen(
  world: KitchenWorld,
  designId: string,
): Promise<StaffKitchenDetail> {
  const reading = await world.reader.readOne(designId, "sent-or-owned");
  if (reading.kind !== "found") throw new Error("the kitchen was not found");
  return reading.kitchen;
}

function idsOf(page: StaffKitchenPage): readonly string[] {
  return page.kitchens.map((kitchen) => kitchen.id);
}

function listedOf(page: StaffKitchenPage, id: string): StaffListedKitchen {
  const listed = page.kitchens.find((kitchen) => kitchen.id === id);
  if (listed === undefined) throw new Error("the kitchen was not listed");
  return listed;
}

export function describeStaffKitchenReaderContract(
  suiteName: string,
  newWorld: () => Promise<KitchenWorld>,
): void {
  describe(`${suiteName}: sent-only visibility`, () => {
    it("lists a sent kitchen and no unsent one under any segment, and counts only the sent one", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const sent = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      await world.aKitchen({ client, updatedAt: at(era, 2) });
      const scope = { search: world.marker };

      const pages = await Promise.all(
        (["sent", "drafts", "all"] as const).map((segment) =>
          world.reader.listPage(queryOf({ ...scope, segment }), "sent-only"),
        ),
      );

      expect(pages.map((page) => [page.total, idsOf(page)])).toEqual([
        [1, [sent]],
        [0, []],
        [1, [sent]],
      ]);
    });

    it("reads a sent kitchen, and answers none for an unsent one that an account owns", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const sent = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const unsent = await world.aKitchen({ client, updatedAt: at(era, 2) });

      expect((await world.reader.readOne(sent, "sent-only")).kind).toBe(
        "found",
      );
      expect(await world.reader.readOne(unsent, "sent-only")).toEqual({
        kind: "none",
      });
      expect((await world.reader.readOne(unsent, "sent-or-owned")).kind).toBe(
        "found",
      );
    });

    it("pages twenty-seven sent kitchens as twenty and seven with the same total, however many unsent ones the same client holds between them, and shows no unsent one on either page", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const sent: string[] = [];
      const unsent: string[] = [];
      for (let minute = 0; minute < ROWS_ACROSS_TWO_PAGES; minute += 1) {
        sent.push(
          await world.aKitchen({
            client,
            sentAt: at(era, minute * 2),
            updatedAt: at(era, minute * 2),
          }),
        );
        if (minute % 3 === 0) {
          unsent.push(
            await world.aKitchen({
              client,
              updatedAt: at(era, minute * 2 + 1),
            }),
          );
        }
      }
      const query = queryOf({ segment: "all", search: world.marker });

      const first = await world.reader.listPage(
        { ...query, page: 1 },
        "sent-only",
      );
      const second = await world.reader.listPage(
        { ...query, page: 2 },
        "sent-only",
      );
      const third = await world.reader.listPage(
        { ...query, page: 3 },
        "sent-only",
      );

      expect([first.total, second.total, third.total]).toEqual([27, 27, 27]);
      expect([
        first.kitchens.length,
        second.kitchens.length,
        third.kitchens.length,
      ]).toEqual([20, 7, 0]);
      expect([...idsOf(first), ...idsOf(second)]).toEqual([...sent].reverse());
      for (const id of unsent) {
        expect([...idsOf(first), ...idsOf(second)]).not.toContain(id);
      }
    });

    it("lists, under the all segment with the changed-only filter, the sent kitchens that changed and none that an unsent kitchen of the same client changed", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const unchangedSent = await aSentKitchen(world, client, at(era, 1));
      const changedSent = await aSentKitchen(world, client, at(era, 2));
      const changedUnsent = await world.aKitchen({
        client,
        updatedAt: at(era, 4),
      });
      await world.saveKitchen(changedSent);
      await world.saveKitchen(changedUnsent);

      const changed = await world.reader.listPage(
        queryOf({
          search: world.marker,
          segment: "all",
          onlyChanged: true,
        }),
        "sent-only",
      );

      expect([idsOf(changed), changed.total]).toEqual([[changedSent], 1]);
      expect(idsOf(changed)).not.toContain(unchangedSent);
    });

    it("counts the changed kitchens alike under both visibilities, since a kitchen that was never sent is never counted", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const sent = await aSentKitchen(world, client, at(era, 1));
      const unsent = await world.aKitchen({ client, updatedAt: at(era, 2) });
      await world.saveKitchen(sent);
      await world.saveKitchen(unsent);
      const scope = queryOf({ search: world.marker, segment: "all" });

      const forSentOnly = await world.reader.listPage(scope, "sent-only");
      const forOwned = await world.reader.listPage(scope, "sent-or-owned");

      expect(forSentOnly.changedCount).toBe(forOwned.changedCount);
      expect(forSentOnly.changedCount).toBeGreaterThanOrEqual(1);
    });

    it("reads a visitor's sent kitchen, one no account owns, and a hidden sent one, and answers none for a hidden unsent one that is not listed", async () => {
      const world = await newWorld();
      const era = world.nextEra();
      const visitorsSent = await world.aKitchen({
        client: null,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const client = await world.aClient();
      const hiddenUnsent = await world.aKitchen({
        client,
        isHidden: true,
        updatedAt: at(era, 2),
      });
      const hiddenSent = await world.aKitchen({
        client,
        isHidden: true,
        sentAt: at(era, 3),
        updatedAt: at(era, 3),
      });

      const reads = [
        (await world.reader.readOne(visitorsSent, "sent-only")).kind,
        (await world.reader.readOne(hiddenUnsent, "sent-only")).kind,
        (await world.reader.readOne(hiddenSent, "sent-only")).kind,
      ];
      const page = await world.reader.listPage(
        queryOf({ search: world.marker, segment: "all" }),
        "sent-only",
      );

      expect(reads).toEqual(["found", "none", "found"]);
      expect(idsOf(page)).toEqual([hiddenSent]);
    });

    it("returns none for an unsent kitchen that holds notes, a request and a stored status, as for an unknown id", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const unsent = await world.aKitchen({ client, updatedAt: at(era, 1) });
      await world.aNote({
        designId: unsent,
        author: staff,
        text: "a note on a kitchen nobody sent",
        createdAt: at(era, 2),
      });
      await world.aRequest({ designId: unsent, createdAt: at(era, 3) });
      await world.aStatus({
        designId: unsent,
        status: "closed",
        changedBy: staff,
        changedAt: at(era, 4),
      });

      const reading = await world.reader.readOne(unsent, "sent-only");
      const unknown = await world.reader.readOne(
        `${world.idPrefix}Z`,
        "sent-only",
      );

      expect(reading).toEqual({ kind: "none" });
      expect(reading).toEqual(unknown);
    });
  });

  describe(`${suiteName}: segments`, () => {
    it("lists a sent kitchen under sent and all, and a draft under drafts and all", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const sent = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const draft = await world.aKitchen({ client, updatedAt: at(era, 2) });
      const scope = { search: world.marker };

      const inSent = idsOf(
        await world.reader.listPage(
          queryOf({ ...scope, segment: "sent" }),
          "sent-or-owned",
        ),
      );
      const inDrafts = idsOf(
        await world.reader.listPage(
          queryOf({ ...scope, segment: "drafts" }),
          "sent-or-owned",
        ),
      );
      const inAll = idsOf(
        await world.reader.listPage(
          queryOf({ ...scope, segment: "all" }),
          "sent-or-owned",
        ),
      );

      expect(inSent).toEqual([sent]);
      expect(inDrafts).toEqual([draft]);
      expect(inAll).toEqual([draft, sent]);
    });

    it("lists a sent kitchen no account owns under sent and all, and never under drafts", async () => {
      const world = await newWorld();
      const era = world.nextEra();
      const lead = await world.aKitchen({
        client: null,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });

      const inSent = await world.reader.listPage(
        queryOf({ segment: "sent" }),
        "sent-or-owned",
      );
      const inAll = await world.reader.listPage(
        queryOf({ segment: "all" }),
        "sent-or-owned",
      );
      const inDrafts = await world.reader.listPage(
        queryOf({ segment: "drafts" }),
        "sent-or-owned",
      );

      expect(listedOf(inSent, lead).client).toBeNull();
      expect(listedOf(inAll, lead).isSent).toBe(true);
      expect(idsOf(inDrafts)).not.toContain(lead);
    });

    it("lists a visitor's unsent draft under no segment", async () => {
      const world = await newWorld();
      const era = world.nextEra();
      const visitorDraft = await world.aKitchen({
        client: null,
        updatedAt: at(era, 1),
      });

      const pages = await Promise.all(
        (["sent", "drafts", "all"] as const).map((segment) =>
          world.reader.listPage(queryOf({ segment }), "sent-or-owned"),
        ),
      );

      for (const page of pages) expect(idsOf(page)).not.toContain(visitorDraft);
    });

    it("lists a kitchen its client hid under every segment it belongs to, marked hidden", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const hiddenSent = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
        isHidden: true,
      });
      const scope = { search: world.marker };

      const inSent = await world.reader.listPage(
        queryOf({ ...scope, segment: "sent" }),
        "sent-or-owned",
      );
      const inAll = await world.reader.listPage(
        queryOf({ ...scope, segment: "all" }),
        "sent-or-owned",
      );

      expect(listedOf(inSent, hiddenSent).isHidden).toBe(true);
      expect(idsOf(inAll)).toEqual([hiddenSent]);
    });

    it("lists a kitchen its client deleted under no segment, sent or not", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
        isDeletedByClient: true,
      });
      await world.aKitchen({
        client,
        updatedAt: at(era, 2),
        isDeletedByClient: true,
      });

      for (const segment of ["sent", "drafts", "all"] as const) {
        const page = await world.reader.listPage(
          queryOf({ segment, search: world.marker }),
          "sent-or-owned",
        );
        expect(page.kitchens).toEqual([]);
        expect(page.total).toBe(0);
      }
    });
  });

  describe(`${suiteName}: order`, () => {
    it("orders the sent segment by sent time and the others by change time, newest first", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const sentFirstChangedLast = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 9),
      });
      const sentLastChangedFirst = await world.aKitchen({
        client,
        sentAt: at(era, 5),
        updatedAt: at(era, 2),
      });
      const scope = { search: world.marker };

      const inSent = idsOf(
        await world.reader.listPage(
          queryOf({ ...scope, segment: "sent" }),
          "sent-or-owned",
        ),
      );
      const inAll = idsOf(
        await world.reader.listPage(
          queryOf({ ...scope, segment: "all" }),
          "sent-or-owned",
        ),
      );

      expect(inSent).toEqual([sentLastChangedFirst, sentFirstChangedLast]);
      expect(inAll).toEqual([sentFirstChangedLast, sentLastChangedFirst]);
    });

    it("breaks a tie in time by id, larger first, in the sent segment", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const instant = at(world.nextEra(), 1);
      const ids = ["A", "C", "B"].map((letter) => `${world.idPrefix}${letter}`);
      for (const id of ids) {
        await world.aKitchen({
          client,
          id,
          sentAt: instant,
          updatedAt: instant,
        });
      }

      const page = await world.reader.listPage(
        queryOf({ search: world.marker }),
        "sent-or-owned",
      );

      expect(idsOf(page)).toEqual([
        `${world.idPrefix}C`,
        `${world.idPrefix}B`,
        `${world.idPrefix}A`,
      ]);
    });

    it("breaks a tie in time by id, larger first, in the drafts and all segments", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const instant = at(world.nextEra(), 1);
      const ids = ["B", "A", "C"].map((letter) => `${world.idPrefix}${letter}`);
      for (const id of ids)
        await world.aKitchen({ client, id, updatedAt: instant });
      const expected = [
        `${world.idPrefix}C`,
        `${world.idPrefix}B`,
        `${world.idPrefix}A`,
      ];

      for (const segment of ["drafts", "all"] as const) {
        const page = await world.reader.listPage(
          queryOf({ segment, search: world.marker }),
          "sent-or-owned",
        );
        expect(idsOf(page)).toEqual(expected);
      }
    });
  });

  describe(`${suiteName}: pages`, () => {
    it("puts the larger ids on the first page when twenty-two kitchens share one time", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const instant = at(world.nextEra(), 1);
      const letters = "ABCDEFGHIJKLMNOPQRSTUV".split("");
      for (const letter of letters) {
        await world.aKitchen({
          client,
          id: `${world.idPrefix}${letter}`,
          updatedAt: instant,
        });
      }
      const descending = [...letters]
        .reverse()
        .map((letter) => `${world.idPrefix}${letter}`);
      const query = queryOf({ segment: "drafts", search: world.marker });

      const first = await world.reader.listPage(
        { ...query, page: 1 },
        "sent-or-owned",
      );
      const second = await world.reader.listPage(
        { ...query, page: 2 },
        "sent-or-owned",
      );

      expect(idsOf(first)).toEqual(descending.slice(0, PAGE_SIZE));
      expect(idsOf(second)).toEqual(descending.slice(PAGE_SIZE));
    });

    it("splits twenty-seven kitchens into pages of twenty and seven with the same total on each, no kitchen twice or missing", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const planted: string[] = [];
      for (let minute = 0; minute < ROWS_ACROSS_TWO_PAGES; minute += 1) {
        planted.push(
          await world.aKitchen({ client, updatedAt: at(era, minute) }),
        );
      }
      const query = queryOf({ segment: "drafts", search: world.marker });

      const first = await world.reader.listPage(
        { ...query, page: 1 },
        "sent-or-owned",
      );
      const second = await world.reader.listPage(
        { ...query, page: 2 },
        "sent-or-owned",
      );
      const third = await world.reader.listPage(
        { ...query, page: 3 },
        "sent-or-owned",
      );

      expect([
        first.kitchens.length,
        second.kitchens.length,
        third.kitchens.length,
      ]).toEqual([20, 7, 0]);
      expect([first.total, second.total, third.total]).toEqual([27, 27, 27]);
      expect([...idsOf(first), ...idsOf(second)]).toEqual(
        [...planted].reverse(),
      );
      expect([first.page, first.pageSize]).toEqual([1, PAGE_SIZE]);
    });

    it("answers a page past the last with no kitchens and the total, and the last countable page without failing", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      await world.aKitchen({ client, updatedAt: world.nextEra() });

      const far = await world.reader.listPage(
        queryOf({
          segment: "drafts",
          search: world.marker,
          page: LAST_COUNTABLE_PAGE,
        }),
        "sent-or-owned",
      );

      expect(far.kitchens).toEqual([]);
      expect(far.total).toBe(1);
    });

    it("refuses a page of zero, a status outside the sent segment and a search over a hundred code points before any read", async () => {
      const world = await newWorld();
      const refused: readonly StaffKitchenQuery[] = [
        queryOf({ page: 0 }),
        queryOf({ page: 1.5 }),
        queryOf({ segment: "drafts", status: "closed" }),
        queryOf({ segment: "all", status: "new" }),
        queryOf({ search: "a".repeat(101) }),
        queryOf({ search: "a\u0000b" }),
        queryOf({ segment: "everything" as StaffKitchenQuery["segment"] }),
      ];

      for (const query of refused) {
        const failure = await failureOf(
          world.reader.listPage(query, "sent-or-owned"),
        );
        expect(failure.failure).toBe("invalid-query");
      }
    });
  });

  describe(`${suiteName}: search and status filter`, () => {
    it("matches the client's e-mail and name in any letter case", async () => {
      const world = await newWorld();
      const byName = await world.aClient({ name: `Maria Pop ${world.marker}` });
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client: byName,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });

      const byEmailUpper = await world.reader.listPage(
        queryOf({ search: byName.email.toUpperCase() }),
        "sent-or-owned",
      );
      const byNameMixed = await world.reader.listPage(
        queryOf({ search: `mARIA pOP ${world.marker}` }),
        "sent-or-owned",
      );
      const byPartOfEmail = await world.reader.listPage(
        queryOf({ search: world.marker.slice(1, -1) }),
        "sent-or-owned",
      );

      expect(idsOf(byEmailUpper)).toEqual([kitchen]);
      expect(idsOf(byNameMixed)).toEqual([kitchen]);
      expect(idsOf(byPartOfEmail)).toContain(kitchen);
    });

    it("does not fold accents", async () => {
      const world = await newWorld();
      const client = await world.aClient({
        name: `\u0218tefan Ionescu ${world.marker}`,
      });
      const era = world.nextEra();
      await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });

      const page = await world.reader.listPage(
        queryOf({ search: `Stefan Ionescu ${world.marker}` }),
        "sent-or-owned",
      );

      expect(page.kitchens).toEqual([]);
    });

    it.each([
      ["a percent sign", "a%b", "axyb"],
      ["an underscore", "a_b", "axb"],
      ["a backslash", "a\\b", "ab"],
    ])(
      "reads %s in the search as that character and not as a pattern",
      async (_label, literal, lookalike) => {
        const world = await newWorld();
        const holdsLiteral = await world.aClient({
          name: `${world.marker}${literal}`,
        });
        const holdsLookalike = await world.aClient({
          name: `${world.marker}${lookalike}`,
        });
        const era = world.nextEra();
        const literalKitchen = await world.aKitchen({
          client: holdsLiteral,
          sentAt: at(era, 1),
          updatedAt: at(era, 1),
        });
        await world.aKitchen({
          client: holdsLookalike,
          sentAt: at(era, 2),
          updatedAt: at(era, 2),
        });

        const page = await world.reader.listPage(
          queryOf({ search: `${world.marker}${literal}` }),
          "sent-or-owned",
        );

        expect(idsOf(page)).toEqual([literalKitchen]);
      },
    );

    it("matches no kitchen by its own name, and none that no account owns", async () => {
      const world = await newWorld();
      const era = world.nextEra();
      const client = await world.aClient({ name: "Someone Else" });
      await world.aKitchen({
        client,
        name: `Cucina ${world.marker}`,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      await world.aKitchen({
        client: null,
        name: `Lead ${world.marker}`,
        sentAt: at(era, 2),
        updatedAt: at(era, 2),
      });

      const page = await world.reader.listPage(
        queryOf({ search: `Cucina ${world.marker}` }),
        "sent-or-owned",
      );
      const leadPage = await world.reader.listPage(
        queryOf({ search: `Lead ${world.marker}` }),
        "sent-or-owned",
      );

      expect(page.kitchens).toEqual([]);
      expect(leadPage.kitchens).toEqual([]);
    });

    it("filters by status, counting a sent kitchen with no saved status as new and never a status outside the list", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const untouched = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const saidNew = await world.aKitchen({
        client,
        sentAt: at(era, 2),
        updatedAt: at(era, 2),
      });
      const contacted = await world.aKitchen({
        client,
        sentAt: at(era, 3),
        updatedAt: at(era, 3),
      });
      const strange = await world.aKitchen({
        client,
        sentAt: at(era, 4),
        updatedAt: at(era, 4),
      });
      const when = at(era, 10);
      await world.aStatus({
        designId: saidNew,
        status: "new",
        changedBy: staff,
        changedAt: when,
      });
      await world.aStatus({
        designId: contacted,
        status: "contacted",
        changedBy: staff,
        changedAt: when,
      });
      await world.aStatus({
        designId: strange,
        status: "from-a-later-build",
        changedBy: staff,
        changedAt: when,
      });
      const scope = { search: world.marker };

      const asNew = idsOf(
        await world.reader.listPage(
          queryOf({ ...scope, status: INITIAL_STATUS }),
          "sent-or-owned",
        ),
      );
      const asContacted = idsOf(
        await world.reader.listPage(
          queryOf({ ...scope, status: "contacted" }),
          "sent-or-owned",
        ),
      );
      const asClosed = idsOf(
        await world.reader.listPage(
          queryOf({ ...scope, status: "closed" }),
          "sent-or-owned",
        ),
      );

      expect(asNew).toEqual([saidNew, untouched]);
      expect(asContacted).toEqual([contacted]);
      expect(asClosed).toEqual([]);
    });
  });

  describe(`${suiteName}: Romanian letters in the search`, () => {
    const S_COMMA_BELOW = String.fromCodePoint(0x218);
    const S_COMMA_BELOW_LOWER = String.fromCodePoint(0x219);
    const S_CEDILLA = String.fromCodePoint(0x15e);
    const S_CEDILLA_LOWER = String.fromCodePoint(0x15f);
    const T_COMMA_BELOW = String.fromCodePoint(0x21a);
    const T_CEDILLA = String.fromCodePoint(0x162);
    const T_CEDILLA_LOWER = String.fromCodePoint(0x163);
    const A_BREVE = String.fromCodePoint(0x103);
    const I_CIRCUMFLEX = String.fromCodePoint(0xee);

    it.each([
      [
        "a stored comma-below S, typed as a cedilla S",
        `${S_COMMA_BELOW}tefan`,
        `${S_CEDILLA}tefan`,
      ],
      [
        "a stored cedilla S, typed as a comma-below S",
        `${S_CEDILLA}tefan`,
        `${S_COMMA_BELOW}tefan`,
      ],
      [
        "a stored lower-case comma-below s, typed as a lower-case cedilla s",
        `Ma${S_COMMA_BELOW_LOWER}ina`,
        `MA${S_CEDILLA_LOWER}ina`,
      ],
      [
        "a stored cedilla t, typed as a comma-below T",
        `Ro${T_CEDILLA_LOWER}u`,
        `RO${T_COMMA_BELOW}U`,
      ],
      [
        "a stored comma-below T, typed as a cedilla t",
        `${T_COMMA_BELOW}ara`,
        `${T_CEDILLA_LOWER}ara`,
      ],
    ])("finds %s", async (_label, stored, typed) => {
      const world = await newWorld();
      const client = await world.aClient({ name: `${stored} ${world.marker}` });
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });

      const page = await world.reader.listPage(
        queryOf({ search: `${typed} ${world.marker}` }),
        "sent-or-owned",
      );

      expect(idsOf(page)).toEqual([kitchen]);
    });

    it.each([
      ["S for a comma-below S", "Stefan", `${S_COMMA_BELOW}tefan`],
      ["T for a cedilla T", "Tara", `${T_CEDILLA}ara`],
      ["a for a breve a", `Pa${A_BREVE}un`, "Paun"],
      ["i for a circumflex i", `Ro${I_CIRCUMFLEX}u`, "Roiu"],
    ])("keeps %s distinct", async (_label, typedLetter, storedLetter) => {
      const world = await newWorld();
      const client = await world.aClient({
        name: `${storedLetter} ${world.marker}`,
      });
      const era = world.nextEra();
      await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });

      const page = await world.reader.listPage(
        queryOf({ search: `${typedLetter} ${world.marker}` }),
        "sent-or-owned",
      );

      expect(page.kitchens).toEqual([]);
    });

    it("searches the stored e-mail normal form and not the e-mail as typed", async () => {
      const world = await newWorld();
      const client = await world.aClient({
        emailNormalForm: `normal-${world.marker}@example.invalid`,
      });
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });

      const byNormalForm = await world.reader.listPage(
        queryOf({ search: `normal-${world.marker}` }),
        "sent-or-owned",
      );
      const byTypedForm = await world.reader.listPage(
        queryOf({ search: client.email.slice(0, client.email.indexOf("@")) }),
        "sent-or-owned",
      );

      expect(idsOf(byNormalForm)).toEqual([kitchen]);
      expect(idsOf(byTypedForm).includes(kitchen)).toBe(false);
    });
  });

  describe(`${suiteName}: the document of a listed kitchen`, () => {
    it("is the stored design, and null where this build cannot read it", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const readable = await world.aKitchen({ client, updatedAt: at(era, 1) });
      const unreadable = await world.aKitchen({
        client,
        updatedAt: at(era, 2),
        document: "unreadable",
      });

      const page = await world.reader.listPage(
        queryOf({ segment: "drafts", search: world.marker }),
        "sent-or-owned",
      );

      expect(listedOf(page, readable).design?.createdAt).toBe(
        CURRENT_DESIGN.createdAt,
      );
      expect(listedOf(page, unreadable).design).toBeNull();
    });
  });

  describe(`${suiteName}: the status a row shows`, () => {
    it("shows null for a draft, new for a sent kitchen with no saved status, the saved status, and unrecognised for a stored text outside the list", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const draft = await world.aKitchen({ client, updatedAt: at(era, 1) });
      const draftWithStrayRow = await world.aKitchen({
        client,
        updatedAt: at(era, 2),
      });
      const untouched = await world.aKitchen({
        client,
        sentAt: at(era, 3),
        updatedAt: at(era, 3),
      });
      const offered = await world.aKitchen({
        client,
        sentAt: at(era, 4),
        updatedAt: at(era, 4),
      });
      const strange = await world.aKitchen({
        client,
        sentAt: at(era, 5),
        updatedAt: at(era, 5),
      });
      const when = at(era, 10);
      await world.aStatus({
        designId: draftWithStrayRow,
        status: "closed",
        changedBy: staff,
        changedAt: when,
      });
      await world.aStatus({
        designId: offered,
        status: "offer-sent",
        changedBy: staff,
        changedAt: when,
      });
      await world.aStatus({
        designId: strange,
        status: "from-a-later-build",
        changedBy: staff,
        changedAt: when,
      });

      const page = await world.reader.listPage(
        queryOf({ segment: "all", search: world.marker }),
        "sent-or-owned",
      );

      expect(listedOf(page, draft).sentAt).toBeNull();
      expect(listedOf(page, untouched).sentAt?.getTime()).toBe(
        at(era, 3).getTime(),
      );
      expect(listedOf(page, draft).requestStatus).toBeNull();
      expect(listedOf(page, draftWithStrayRow).requestStatus).toBeNull();
      expect(listedOf(page, untouched).requestStatus).toBe("new");
      expect(listedOf(page, offered).requestStatus).toBe("offer-sent");
      expect(listedOf(page, strange).requestStatus).toBe("unrecognised");
    });
  });

  describe(`${suiteName}: a row's client`, () => {
    it("carries the client's e-mail as typed, name and phone, and null for a kitchen no account owns", async () => {
      const world = await newWorld();
      const client = await world.aClient({
        name: `Ana ${world.marker}`,
        phone: "+37360111222",
      });
      const era = world.nextEra();
      const owned = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });

      const page = await world.reader.listPage(
        queryOf({ search: world.marker }),
        "sent-or-owned",
      );

      expect(listedOf(page, owned).client).toEqual({
        id: client.accountId,
        email: client.email,
        name: `Ana ${world.marker}`,
        phone: "+37360111222",
      });
    });

    it("carries no postal address on a list row, whether the profile holds one or not", async () => {
      const world = await newWorld();
      const withAddress = await world.aClient({
        address: `Strada ${world.marker} 9`,
      });
      const withoutAddress = await world.aClient({ address: null });
      const era = world.nextEra();
      const first = await world.aKitchen({
        client: withAddress,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const second = await world.aKitchen({
        client: withoutAddress,
        sentAt: at(era, 2),
        updatedAt: at(era, 2),
      });

      const page = await world.reader.listPage(
        queryOf({ search: world.marker }),
        "sent-or-owned",
      );

      for (const kitchen of [first, second]) {
        expect(
          Object.keys(listedOf(page, kitchen).client ?? {}).sort(),
        ).toEqual(["email", "id", "name", "phone"]);
      }
      expect(JSON.stringify(page)).not.toContain(`Strada ${world.marker} 9`);
    });

    it("keeps a kitchen whose account no longer resolves, with no client", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const orphan = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      await world.removeAccount(client.accountId);

      const page = await world.reader.listPage(
        queryOf({ segment: "sent" }),
        "sent-or-owned",
      );

      expect(listedOf(page, orphan).client).toBeNull();
    });
  });

  describe(`${suiteName}: reading one kitchen`, () => {
    it("answers an unknown id, a malformed id, a kitchen its client deleted and a visitor's unsent draft with the same nothing", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const deletedSent = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
        isDeletedByClient: true,
      });
      const deletedDraft = await world.aKitchen({
        client,
        updatedAt: at(era, 2),
        isDeletedByClient: true,
      });
      const visitorDraft = await world.aKitchen({
        client: null,
        updatedAt: at(era, 3),
      });
      const unknown = `${world.idPrefix}Z`;
      const malformed = ["", "a/b", "a b", "x".repeat(65), "a\u0000b", "é"];

      const readings = await Promise.all(
        [deletedSent, deletedDraft, visitorDraft, unknown, ...malformed].map(
          (id) => world.reader.readOne(id, "sent-or-owned"),
        ),
      );

      for (const reading of readings)
        expect(reading).toStrictEqual({ kind: "none" });
    });

    it("reads a kitchen its client hid, a draft, and a sent kitchen no account owns", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const hidden = await world.aKitchen({
        client,
        name: "Hidden",
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
        isHidden: true,
      });
      const draft = await world.aKitchen({ client, updatedAt: at(era, 2) });
      const lead = await world.aKitchen({
        client: null,
        sentAt: at(era, 3),
        updatedAt: at(era, 3),
      });

      const hiddenDetail = await foundKitchen(world, hidden);
      const draftDetail = await foundKitchen(world, draft);
      const leadDetail = await foundKitchen(world, lead);

      expect([
        hiddenDetail.isHidden,
        hiddenDetail.isSent,
        hiddenDetail.name,
      ]).toEqual([true, true, "Hidden"]);
      expect([
        draftDetail.isSent,
        draftDetail.sentAt,
        draftDetail.client?.id,
      ]).toEqual([false, null, client.accountId]);
      expect([leadDetail.client, leadDetail.isSent]).toEqual([null, true]);
      expect(hiddenDetail.sentAt?.getTime()).toBe(at(era, 1).getTime());
      expect(hiddenDetail.updatedAt.getTime()).toBe(at(era, 1).getTime());
    });

    it("carries the document, and null in its place when this build cannot read it", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const readable = await world.aKitchen({ client, updatedAt: at(era, 1) });
      const unreadable = await world.aKitchen({
        client,
        updatedAt: at(era, 2),
        document: "unreadable",
      });

      const readableDetail = await foundKitchen(world, readable);
      const unreadableDetail = await foundKitchen(world, unreadable);

      expect(readableDetail.design?.createdAt).toBe(CURRENT_DESIGN.createdAt);
      expect(unreadableDetail.design).toBeNull();
      expect(unreadableDetail.id).toBe(unreadable);
    });

    it("carries the client's e-mail, name, phone and postal address exactly as stored", async () => {
      const world = await newWorld();
      const client = await world.aClient({
        name: "Ion Client",
        phone: "+37360123456",
        address: `Strada Florilor 4, ap. 2 ${world.marker}`,
      });
      const kitchen = await world.aKitchen({
        client,
        updatedAt: world.nextEra(),
      });

      const detail = await foundKitchen(world, kitchen);

      expect(detail.client).toEqual({
        id: client.accountId,
        email: client.email,
        name: "Ion Client",
        phone: "+37360123456",
        address: `Strada Florilor 4, ap. 2 ${world.marker}`,
      });
    });

    it("carries a null address for a profile that holds none, and no client for a kitchen no account owns", async () => {
      const world = await newWorld();
      const client = await world.aClient({ address: null });
      const owned = await world.aKitchen({
        client,
        updatedAt: world.nextEra(),
      });
      const unowned = await world.aKitchen({
        client: null,
        sentAt: at(world.nextEra(), 1),
        updatedAt: world.nextEra(),
      });

      expect((await foundKitchen(world, owned)).client?.address).toBeNull();
      expect((await foundKitchen(world, unowned)).client).toBeNull();
    });
  });

  describe(`${suiteName}: the latest request and the kitchen as sent`, () => {
    it("shows the date of the newest request only, and no reference", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      await world.aRequest({ designId: kitchen, createdAt: at(era, 1) });
      await world.aRequest({ designId: kitchen, createdAt: at(era, 5) });
      await world.aRequest({
        designId: await world.aKitchen({ client, updatedAt: at(era, 9) }),
        createdAt: at(era, 9),
      });

      const detail = await foundKitchen(world, kitchen);

      expect(detail.request).toEqual({ sentAt: at(era, 5) });
      expect(Object.keys(detail.request ?? {})).toEqual(["sentAt"]);
    });

    it("breaks a tie between two requests of one time by request id, larger first", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const instant = at(era, 3);
      await world.aRequest({
        designId: kitchen,
        createdAt: instant,
        clientRequestId: `${world.idPrefix}AAAAAA`,
        pricedTotal: { totalMinor: 100_000, currency: "MDL" },
      });
      await world.aRequest({
        designId: kitchen,
        createdAt: instant,
        clientRequestId: `${world.idPrefix}BBBBBB`,
        pricedTotal: { totalMinor: 200_000, currency: "MDL" },
      });

      const detail = await foundKitchen(world, kitchen);

      expect(detail.sentTotal).toEqual({
        totalMinor: 200_000,
        currency: "MDL",
      });
    });

    it("has no request for a kitchen nobody asked about", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const kitchen = await world.aKitchen({
        client,
        updatedAt: world.nextEra(),
      });

      expect((await foundKitchen(world, kitchen)).request).toBeNull();
    });

    it("shows the newest unrevoked copy of the latest request, and falls back to nothing when the copies are revoked or belong to an older request", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const withCopies = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const olderRequest = await world.aRequest({
        designId: withCopies,
        createdAt: at(era, 1),
      });
      const latestRequest = await world.aRequest({
        designId: withCopies,
        createdAt: at(era, 5),
      });
      await world.aSentCopy({
        clientRequestId: olderRequest.clientRequestId,
        createdAt: at(era, 2),
        design: OLDER_SENT_DESIGN,
      });
      await world.aSentCopy({
        clientRequestId: latestRequest.clientRequestId,
        createdAt: at(era, 6),
        design: OLDER_SENT_DESIGN,
      });
      await world.aSentCopy({
        clientRequestId: latestRequest.clientRequestId,
        createdAt: at(era, 7),
        design: SENT_DESIGN,
      });
      await world.aSentCopy({
        clientRequestId: latestRequest.clientRequestId,
        createdAt: at(era, 8),
        design: CURRENT_DESIGN,
        isRevoked: true,
      });
      const copyOfOlderOnly = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 2),
      });
      const first = await world.aRequest({
        designId: copyOfOlderOnly,
        createdAt: at(era, 1),
      });
      await world.aRequest({
        designId: copyOfOlderOnly,
        createdAt: at(era, 4),
      });
      await world.aSentCopy({
        clientRequestId: first.clientRequestId,
        createdAt: at(era, 2),
        design: SENT_DESIGN,
      });
      const allRevoked = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 3),
      });
      const only = await world.aRequest({
        designId: allRevoked,
        createdAt: at(era, 1),
      });
      await world.aSentCopy({
        clientRequestId: only.clientRequestId,
        createdAt: at(era, 2),
        design: SENT_DESIGN,
        isRevoked: true,
      });

      const shown = await foundKitchen(world, withCopies);
      const onlyOlder = await foundKitchen(world, copyOfOlderOnly);
      const revoked = await foundKitchen(world, allRevoked);

      expect(shown.asSent?.updatedAt).toBe(SENT_DESIGN.updatedAt);
      expect(shown.design?.updatedAt).toBe(CURRENT_DESIGN.updatedAt);
      expect(onlyOlder.asSent).toBeNull();
      expect(revoked.asSent).toBeNull();
    });

    it("reads a copy this build cannot read as none", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const request = await world.aRequest({
        designId: kitchen,
        createdAt: at(era, 1),
      });
      await world.aSentCopy({
        clientRequestId: request.clientRequestId,
        createdAt: at(era, 2),
        design: "unreadable",
      });

      expect((await foundKitchen(world, kitchen)).asSent).toBeNull();
    });
  });

  describe(`${suiteName}: two copies of one request made at the same time`, () => {
    const HASHES = ["1", "7", "8", "9"].map((digit) => digit.repeat(64));
    const [HASH_1, HASH_7, HASH_8, HASH_9] = HASHES as [
      string,
      string,
      string,
      string,
    ];

    it("shows the copy with the larger token hash, whichever was stored first", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const instant = at(era, 5);
      const storedSmallerFirst = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const storedLargerFirst = await world.aKitchen({
        client,
        sentAt: at(era, 2),
        updatedAt: at(era, 2),
      });
      const first = await world.aRequest({
        designId: storedSmallerFirst,
        createdAt: at(era, 3),
      });
      const second = await world.aRequest({
        designId: storedLargerFirst,
        createdAt: at(era, 3),
      });
      await world.aSentCopy({
        clientRequestId: first.clientRequestId,
        createdAt: instant,
        tokenHash: HASH_1,
        design: OLDER_SENT_DESIGN,
      });
      await world.aSentCopy({
        clientRequestId: first.clientRequestId,
        createdAt: instant,
        tokenHash: HASH_9,
        design: SENT_DESIGN,
      });
      await world.aSentCopy({
        clientRequestId: second.clientRequestId,
        createdAt: instant,
        tokenHash: HASH_8,
        design: SENT_DESIGN,
      });
      await world.aSentCopy({
        clientRequestId: second.clientRequestId,
        createdAt: instant,
        tokenHash: HASH_7,
        design: OLDER_SENT_DESIGN,
      });

      const smallerFirst = await foundKitchen(world, storedSmallerFirst);
      const largerFirst = await foundKitchen(world, storedLargerFirst);

      expect(smallerFirst.asSent?.updatedAt).toBe(SENT_DESIGN.updatedAt);
      expect(largerFirst.asSent?.updatedAt).toBe(SENT_DESIGN.updatedAt);
    });
  });

  describe(`${suiteName}: the status of one kitchen`, () => {
    it("is null for a draft, even with a stray row, and new with no change for a sent kitchen with none saved", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const draftWithStrayRow = await world.aKitchen({
        client,
        updatedAt: at(era, 1),
      });
      const untouched = await world.aKitchen({
        client,
        sentAt: at(era, 2),
        updatedAt: at(era, 2),
      });
      await world.aStatus({
        designId: draftWithStrayRow,
        status: "closed",
        changedBy: staff,
        changedAt: at(era, 3),
      });

      expect((await foundKitchen(world, draftWithStrayRow)).status).toBeNull();
      expect((await foundKitchen(world, untouched)).status).toEqual({
        value: "new",
        change: null,
      });
    });

    it("carries the saved status, who changed it and when", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      await world.aStatus({
        designId: kitchen,
        status: "offer-sent",
        changedBy: staff,
        changedAt: at(era, 4),
      });

      const detail = await foundKitchen(world, kitchen);

      expect(detail.status).toEqual({
        value: "offer-sent",
        change: {
          by: { id: staff.accountId, email: staff.email, name: staff.name },
          at: at(era, 4),
        },
      });
    });

    it("marks a stored status outside the list as unrecognised and does not read it as new", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      await world.aStatus({
        designId: kitchen,
        status: "from-a-later-build",
        changedBy: staff,
        changedAt: at(era, 4),
      });

      const detail = await foundKitchen(world, kitchen);

      expect(detail.status?.value).toBe("unrecognised");
      expect(detail.status?.change?.by.id).toBe(staff.accountId);
    });

    it("names the account that changed it with no e-mail or name once that account is gone", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      await world.aStatus({
        designId: kitchen,
        status: "closed",
        changedBy: staff,
        changedAt: at(era, 4),
      });
      await world.removeAccount(staff.accountId);

      const detail = await foundKitchen(world, kitchen);

      expect(detail.status?.change?.by).toEqual({
        id: staff.accountId,
        email: null,
        name: null,
      });
    });
  });

  describe(`${suiteName}: the notes of one kitchen`, () => {
    it("lists this kitchen's notes only, newest first, a tie in time broken by id with the larger first", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const kitchen = await world.aKitchen({ client, updatedAt: at(era, 1) });
      const other = await world.aKitchen({ client, updatedAt: at(era, 2) });
      const oldest = await world.aNote({
        designId: kitchen,
        author: staff,
        text: "oldest",
        createdAt: at(era, 1),
      });
      const tieSmaller = await world.aNote({
        designId: kitchen,
        author: staff,
        text: "tie small",
        createdAt: at(era, 3),
        id: `${world.idPrefix}A`,
      });
      const tieLarger = await world.aNote({
        designId: kitchen,
        author: staff,
        text: "tie large",
        createdAt: at(era, 3),
        id: `${world.idPrefix}B`,
      });
      const newest = await world.aNote({
        designId: kitchen,
        author: staff,
        text: "newest\nwith a line break",
        createdAt: at(era, 5),
      });
      await world.aNote({
        designId: other,
        author: staff,
        text: "someone else's",
        createdAt: at(era, 9),
      });

      const detail = await foundKitchen(world, kitchen);

      expect(detail.notes.map((note) => note.id)).toEqual([
        newest,
        tieLarger,
        tieSmaller,
        oldest,
      ]);
      expect(detail.notes[0]).toEqual({
        id: newest,
        text: "newest\nwith a line break",
        createdAt: at(era, 5),
        author: { id: staff.accountId, email: staff.email, name: staff.name },
      });
    });

    it("has no notes for a kitchen nobody wrote about, and names a gone author by id alone", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const quiet = await world.aKitchen({ client, updatedAt: at(era, 1) });
      const noted = await world.aKitchen({ client, updatedAt: at(era, 2) });
      await world.aNote({
        designId: noted,
        author: staff,
        text: "kept",
        createdAt: at(era, 3),
      });
      await world.removeAccount(staff.accountId);

      const quietDetail = await foundKitchen(world, quiet);
      const notedDetail = await foundKitchen(world, noted);

      expect(quietDetail.notes).toEqual([]);
      expect(notedDetail.notes[0]?.author).toEqual({
        id: staff.accountId,
        email: null,
        name: null,
      });
    });

    it("returns the newest hundred notes and says so when there are more, and all of them when there are not", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const exactly = await world.aKitchen({ client, updatedAt: at(era, 1) });
      const over = await world.aKitchen({ client, updatedAt: at(era, 2) });
      await world.someNotes({
        designId: exactly,
        author: staff,
        count: NOTES_READ_LIMIT,
        firstAt: at(era, 10),
      });
      await world.someNotes({
        designId: over,
        author: staff,
        count: NOTES_READ_LIMIT + 1,
        firstAt: at(era, 10),
      });

      const exactDetail = await foundKitchen(world, exactly);
      const overDetail = await foundKitchen(world, over);

      expect(exactDetail.notes).toHaveLength(NOTES_READ_LIMIT);
      expect(exactDetail.notesTruncated).toBe(false);
      expect(overDetail.notes).toHaveLength(NOTES_READ_LIMIT);
      expect(overDetail.notesTruncated).toBe(true);
      expect(overDetail.notes[0]?.text).toBe(
        `note ${String(NOTES_READ_LIMIT)}`,
      );
      expect(overDetail.notes.at(-1)?.text).toBe("note 1");
    });

    it("reads the notes of a kitchen its client hid", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const staff = await world.aStaffMember();
      const era = world.nextEra();
      const hidden = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
        isHidden: true,
      });
      await world.aNote({
        designId: hidden,
        author: staff,
        text: "still here",
        createdAt: at(era, 2),
      });

      expect((await foundKitchen(world, hidden)).notes).toHaveLength(1);
    });
  });

  describeChangedAfterSeen(suiteName, newWorld);
  describeTheChangedCount(suiteName, newWorld);
  describeTheTotalSent(suiteName, newWorld);
  describeTheCabinetLinesSent(suiteName, newWorld);
}

/** A sent kitchen of the world's client, with the request it was sent by at revision 1: not changed. */
async function aSentKitchen(
  world: KitchenWorld,
  client: ClientAccount,
  sentAt: Date,
): Promise<string> {
  const kitchen = await world.aKitchen({
    client,
    sentAt,
    updatedAt: sentAt,
  });
  await world.aRequest({ designId: kitchen, createdAt: sentAt });
  return kitchen;
}

function describeChangedAfterSeen(
  suiteName: string,
  newWorld: () => Promise<KitchenWorld>,
): void {
  describe(`${suiteName}: changed after seen (ADR 0178 A-12)`, () => {
    it("shows a sent kitchen as not changed at the revision it was sent at, and as changed once it is saved again, on the list and on the page", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const kitchen = await aSentKitchen(world, client, at(world.nextEra(), 1));
      const scope = queryOf({ search: world.marker });

      const before = listedOf(
        await world.reader.listPage(scope, "sent-or-owned"),
        kitchen,
      );
      const detailBefore = await foundKitchen(world, kitchen);
      const saved = await world.saveKitchen(kitchen);
      const after = listedOf(
        await world.reader.listPage(scope, "sent-or-owned"),
        kitchen,
      );
      const detailAfter = await foundKitchen(world, kitchen);

      expect([
        before.isChangedSinceSeen,
        detailBefore.isChangedSinceSeen,
      ]).toEqual([false, false]);
      expect([
        after.isChangedSinceSeen,
        detailAfter.isChangedSinceSeen,
      ]).toEqual([true, true]);
      expect(detailBefore.revision).toBe("1");
      expect(detailAfter.revision).toBe(saved);
      expect(saved).not.toBe("1");
    });

    it("takes the revision of the kitchen's latest request as the one staff last saw until they open it: a kitchen sent again at its current revision is not changed", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const kitchen = await aSentKitchen(world, client, at(era, 1));
      const saved = await world.saveKitchen(kitchen);
      await world.aRequest({
        designId: kitchen,
        createdAt: at(era, 5),
        designRevision: saved,
      });
      const scope = queryOf({ search: world.marker });

      const sentAgain = listedOf(
        await world.reader.listPage(scope, "sent-or-owned"),
        kitchen,
      );
      await world.saveKitchen(kitchen);
      const savedAfter = listedOf(
        await world.reader.listPage(scope, "sent-or-owned"),
        kitchen,
      );

      expect(sentAgain.isChangedSinceSeen).toBe(false);
      expect(savedAfter.isChangedSinceSeen).toBe(true);
    });

    it("stops showing it changed once staff open the revision displayed, shows it again after the next save, and leaves a stale mark's older revision to the newer", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const kitchen = await aSentKitchen(world, client, at(world.nextEra(), 1));
      const scope = queryOf({ search: world.marker });
      const isChanged = async () =>
        listedOf(await world.reader.listPage(scope, "sent-or-owned"), kitchen)
          .isChangedSinceSeen;
      const second = await world.saveKitchen(kitchen);

      await world.markSeen(kitchen, second);
      const afterOpening = await isChanged();
      const third = await world.saveKitchen(kitchen);
      const afterNextSave = await isChanged();
      await world.markSeen(kitchen, "1");
      const afterStaleMark = await isChanged();
      const detailAfterStaleMark = await foundKitchen(world, kitchen);

      expect([
        afterOpening,
        afterNextSave,
        afterStaleMark,
        detailAfterStaleMark.isChangedSinceSeen,
      ]).toEqual([false, true, true, true]);
      // The page displays the kitchen's own revision, not the one staff last saw: it is what the next mark sends back.
      expect(detailAfterStaleMark.revision).toBe(third);
    });

    it("takes the greater of the mark and the latest request's revision as the one staff last saw: a first mark below the revision the kitchen was sent at does not make it changed", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const kitchen = await aSentKitchen(world, client, at(era, 1));
      await world.saveKitchen(kitchen);
      const third = await world.saveKitchen(kitchen);
      await world.aRequest({
        designId: kitchen,
        createdAt: at(era, 5),
        designRevision: third,
      });
      const scope = queryOf({ search: world.marker });

      await world.markSeen(kitchen, "1");

      const listed = listedOf(
        await world.reader.listPage(scope, "sent-or-owned"),
        kitchen,
      );
      const detail = await foundKitchen(world, kitchen);
      const onlyChanged = await world.reader.listPage(
        {
          ...scope,
          onlyChanged: true,
        },
        "sent-or-owned",
      );
      expect([listed.isChangedSinceSeen, detail.isChangedSinceSeen]).toEqual([
        false,
        false,
      ]);
      expect(idsOf(onlyChanged)).toEqual([]);
    });

    it("ignores a seen row written above the kitchen's revision, which the store never writes, and reads one at it as a real mark", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const kitchen = await aSentKitchen(world, client, at(world.nextEra(), 1));
      const scope = queryOf({ search: world.marker });
      const isChanged = async () => ({
        listed: listedOf(
          await world.reader.listPage(scope, "sent-or-owned"),
          kitchen,
        ).isChangedSinceSeen,
        detail: (await foundKitchen(world, kitchen)).isChangedSinceSeen,
      });

      await world.plantSeenMark(kitchen, await world.aRevisionAfter("1", 1));
      const aheadOfTheKitchen = await isChanged();
      await world.plantSeenMark(kitchen, "1");
      const atTheKitchen = await isChanged();
      await world.saveKitchen(kitchen);
      const afterTheNextSave = await isChanged();

      expect(aheadOfTheKitchen).toEqual({ listed: false, detail: false });
      expect(atTheKitchen).toEqual({ listed: false, detail: false });
      expect(afterTheNextSave).toEqual({ listed: true, detail: true });
    });

    it("tells when staff last saw a kitchen: nothing before a mark, an instant once one counts, the same instant after an older mark, and nothing for a mark above the kitchen's revision", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const kitchen = await aSentKitchen(world, client, at(world.nextEra(), 1));
      const ahead = await aSentKitchen(world, client, at(world.nextEra(), 2));
      const scope = queryOf({ search: world.marker });
      const seenAt = async (designId: string) =>
        listedOf(await world.reader.listPage(scope, "sent-or-owned"), designId)
          .seenAt;
      const second = await world.saveKitchen(kitchen);

      const beforeAnyMark = await seenAt(kitchen);
      await world.markSeen(kitchen, second);
      const afterTheMark = await seenAt(kitchen);
      await world.markSeen(kitchen, "1");
      const afterAnOlderMark = await seenAt(kitchen);
      await world.plantSeenMark(ahead, await world.aRevisionAfter("1", 1));
      const aboveTheRevision = await seenAt(ahead);

      expect(beforeAnyMark).toBeNull();
      expect(afterTheMark).toBeInstanceOf(Date);
      expect(afterAnOlderMark?.getTime()).toBe(afterTheMark?.getTime());
      expect(aboveTheRevision).toBeNull();
    });

    it("never shows a draft an account holds as changed, however often it is saved or opened", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const draft = await world.aKitchen({
        client,
        updatedAt: at(world.nextEra(), 1),
      });
      const scope = queryOf({ search: world.marker, segment: "drafts" });
      await world.saveKitchen(draft);
      await world.saveKitchen(draft);
      await world.markSeen(draft, "1");
      await world.saveKitchen(draft);

      const listed = listedOf(
        await world.reader.listPage(scope, "sent-or-owned"),
        draft,
      );
      const detail = await foundKitchen(world, draft);

      expect([listed.isChangedSinceSeen, detail.isChangedSinceSeen]).toEqual([
        false,
        false,
      ]);
    });

    it("lists the changed kitchens alone when asked, under the sent and the all segments, and counts them whatever the query narrows to", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const changedNewer = await aSentKitchen(world, client, at(era, 5));
      const unchanged = await aSentKitchen(world, client, at(era, 9));
      const changedOlder = await aSentKitchen(world, client, at(era, 1));
      await world.saveKitchen(changedNewer);
      await world.saveKitchen(changedOlder);
      const scope = { search: world.marker };

      const onlyChangedInSent = await world.reader.listPage(
        queryOf({ ...scope, onlyChanged: true }),
        "sent-or-owned",
      );
      const onlyChangedInAll = await world.reader.listPage(
        queryOf({ ...scope, segment: "all", onlyChanged: true }),
        "sent-or-owned",
      );
      const everything = await world.reader.listPage(
        queryOf(scope),
        "sent-or-owned",
      );

      expect(idsOf(onlyChangedInSent)).toEqual([changedNewer, changedOlder]);
      expect(idsOf(onlyChangedInAll)).toEqual([changedNewer, changedOlder]);
      expect(onlyChangedInSent.total).toBe(2);
      expect(
        onlyChangedInSent.kitchens.every((row) => row.isChangedSinceSeen),
      ).toBe(true);
      expect(idsOf(everything)).toContain(unchanged);
      for (const page of [onlyChangedInSent, onlyChangedInAll, everything]) {
        expect(page.changedCount).toBeGreaterThanOrEqual(2);
      }
    });

    it("counts, in one snapshot with the page, exactly the kitchens that asking for the changed ones alone returns, over all its pages, however many other kitchens its client deleted or never sent", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const kitchen = await aSentKitchen(world, client, at(era, 1));
      await world.saveKitchen(kitchen);
      const deleted = await world.aKitchen({
        client,
        sentAt: at(era, 2),
        updatedAt: at(era, 2),
        isDeletedByClient: true,
      });
      await world.aRequest({ designId: deleted, createdAt: at(era, 2) });
      await world.saveKitchen(deleted);
      const draft = await world.aKitchen({ client, updatedAt: at(era, 3) });
      await world.saveKitchen(draft);

      for (const segment of ["sent", "all"] as const) {
        const page = await world.reader.listPage(
          queryOf({ segment, onlyChanged: true }),
          "sent-or-owned",
        );
        expect(page.changedCount, segment).toBe(page.total);
        expect(page.total, segment).toBeGreaterThanOrEqual(1);
      }
    });

    it("counts the changed kitchens even when the query matches none of them: the count is the menu's and not the search's", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const kitchen = await aSentKitchen(world, client, at(world.nextEra(), 1));
      await world.saveKitchen(kitchen);

      const page = await world.reader.listPage(
        queryOf({ search: `${world.marker}-no-such-client` }),
        "sent-or-owned",
      );

      expect(page.total).toBe(0);
      expect(page.kitchens).toEqual([]);
      expect(page.changedCount).toBeGreaterThanOrEqual(1);
    });

    it("puts the changed kitchens first, then each group in the segment's own order, and keeps that order across pages", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const unchangedNewest = await aSentKitchen(world, client, at(era, 9));
      const changedMiddle = await aSentKitchen(world, client, at(era, 5));
      const unchangedOldest = await aSentKitchen(world, client, at(era, 1));
      const changedOldest = await aSentKitchen(world, client, at(era, 2));
      await world.saveKitchen(changedMiddle);
      await world.saveKitchen(changedOldest);

      const page = await world.reader.listPage(
        queryOf({ search: world.marker }),
        "sent-or-owned",
      );

      expect(idsOf(page)).toEqual([
        changedMiddle,
        changedOldest,
        unchangedNewest,
        unchangedOldest,
      ]);
    });

    it("brings a changed kitchen onto the first page ahead of a full page of newer unchanged ones: the order decides which rows a page holds, not only how they sit", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const changedOldest = await aSentKitchen(world, client, at(era, 1));
      await world.saveKitchen(changedOldest);
      const newer: string[] = [];
      for (let minute = 2; minute <= 21; minute += 1) {
        newer.push(await aSentKitchen(world, client, at(era, minute)));
      }
      const scope = queryOf({ search: world.marker });

      const first = await world.reader.listPage(scope, "sent-or-owned");
      const second = await world.reader.listPage(
        { ...scope, page: 2 },
        "sent-or-owned",
      );

      expect(first.kitchens).toHaveLength(20);
      expect(first.total).toBe(21);
      expect(idsOf(first)[0]).toBe(changedOldest);
      expect(idsOf(second)).toEqual([newer[0]]);
    });

    it("counts neither a kitchen its client deleted nor a draft, and lists neither under the changed kitchens", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const deleted = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
        isDeletedByClient: true,
      });
      await world.aRequest({ designId: deleted, createdAt: at(era, 1) });
      const draft = await world.aKitchen({ client, updatedAt: at(era, 2) });
      await world.saveKitchen(deleted);
      await world.saveKitchen(draft);

      for (const segment of ["sent", "drafts", "all"] as const) {
        const page = await world.reader.listPage(
          queryOf({ segment, search: world.marker, onlyChanged: true }),
          "sent-or-owned",
        );
        expect(page.kitchens, segment).toEqual([]);
        expect(page.total, segment).toBe(0);
      }
    });

    it("counts the changed kitchens without a page, as the list's count of any query is, and over all the pages that asking for the changed ones alone returns", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const changed = await aSentKitchen(world, client, at(era, 1));
      await aSentKitchen(world, client, at(era, 2));
      await world.saveKitchen(changed);

      const counted = await world.reader.countChanged();
      const unfiltered = await world.reader.listPage(
        queryOf(),
        "sent-or-owned",
      );
      const narrowed = await world.reader.listPage(
        queryOf({ search: `${world.marker}-no-such-client` }),
        "sent-or-owned",
      );
      const changedAlone = await world.reader.listPage(
        queryOf({ onlyChanged: true }),
        "sent-or-owned",
      );

      expect(counted).toBe(unfiltered.changedCount);
      expect(counted).toBe(narrowed.changedCount);
      expect(counted).toBe(changedAlone.total);
      expect(counted).toBeGreaterThanOrEqual(1);
    });

    it("moves the count with a save and with a mark of the displayed revision, and counts neither a deleted kitchen nor a draft", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const kitchen = await aSentKitchen(world, client, at(era, 1));
      const deleted = await world.aKitchen({
        client,
        sentAt: at(era, 2),
        updatedAt: at(era, 2),
        isDeletedByClient: true,
      });
      await world.aRequest({ designId: deleted, createdAt: at(era, 2) });
      const draft = await world.aKitchen({ client, updatedAt: at(era, 3) });
      const baseline = await world.reader.countChanged();

      const saved = await world.saveKitchen(kitchen);
      const afterSave = await world.reader.countChanged();
      await world.markSeen(kitchen, saved);
      const afterMark = await world.reader.countChanged();
      await world.saveKitchen(deleted);
      await world.saveKitchen(draft);
      const afterOthers = await world.reader.countChanged();

      expect([afterSave, afterMark, afterOthers]).toEqual([
        baseline + 1,
        baseline,
        baseline,
      ]);
    });

    it("refuses a flag that is not a boolean before any statement", async () => {
      const world = await newWorld();

      const failure = await failureOf(
        world.reader.listPage(
          {
            ...queryOf(),
            onlyChanged: "true" as never,
          },
          "sent-or-owned",
        ),
      );

      expect(failure.failure).toBe("invalid-query");
    });
  });
}

/**
 * The poll's count states the list's judgement without a page, so each scenario that moves a kitchen between changed and
 * not is asked of both. The database is shared, so a count is read against the count before the world's own rows.
 */
function describeTheChangedCount(
  suiteName: string,
  newWorld: () => Promise<KitchenWorld>,
): void {
  describe(`${suiteName}: the changed count`, () => {
    async function countsAgree(world: KitchenWorld): Promise<number> {
      const counted = await world.reader.countChanged();
      const listed = await world.reader.listPage(queryOf(), "sent-or-owned");
      expect(counted).toBe(listed.changedCount);
      return counted;
    }

    it("counts every changed kitchen over a page's worth, not only the first page's", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const baseline = await world.reader.countChanged();
      const changedKitchens = STAFF_KITCHEN_PAGE_SIZE + 1;
      for (let minute = 1; minute <= changedKitchens; minute += 1) {
        const kitchen = await aSentKitchen(world, client, at(era, minute));
        await world.saveKitchen(kitchen);
      }

      const counted = await world.reader.countChanged();
      const changedAlone = await world.reader.listPage(
        queryOf({ search: world.marker, onlyChanged: true }),
        "sent-or-owned",
      );

      expect(counted - baseline).toBe(changedKitchens);
      expect(changedAlone.total).toBe(changedKitchens);
      expect(changedAlone.kitchens).toHaveLength(STAFF_KITCHEN_PAGE_SIZE);
    });

    it("takes the latest request's revision as seen when it is above a first mark, and leaves the count where it was", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const baseline = await world.reader.countChanged();
      const kitchen = await aSentKitchen(world, client, at(era, 1));
      await world.saveKitchen(kitchen);
      const third = await world.saveKitchen(kitchen);
      await world.aRequest({
        designId: kitchen,
        createdAt: at(era, 5),
        designRevision: third,
      });

      const beforeAnyMark = await countsAgree(world);
      await world.markSeen(kitchen, "1");
      const afterAStaleFirstMark = await countsAgree(world);

      expect([beforeAnyMark, afterAStaleFirstMark]).toEqual([
        baseline,
        baseline,
      ]);
    });

    it("judges by the newest of a kitchen's requests alone, not by an older one sent at a lower revision", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const baseline = await world.reader.countChanged();
      const kitchen = await aSentKitchen(world, client, at(era, 1));
      const second = await world.saveKitchen(kitchen);
      await world.aRequest({
        designId: kitchen,
        createdAt: at(era, 2),
        designRevision: second,
      });

      const unchanged = await countsAgree(world);
      await world.saveKitchen(kitchen);
      const changed = await countsAgree(world);

      expect([unchanged, changed]).toEqual([baseline, baseline + 1]);
    });

    it("never lets a stale mark raise the count after a newer one cleared it", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const baseline = await world.reader.countChanged();
      const kitchen = await aSentKitchen(world, client, at(world.nextEra(), 1));
      await world.saveKitchen(kitchen);
      const current = await world.saveKitchen(kitchen);
      const changed = await countsAgree(world);

      await world.markSeen(kitchen, current);
      const cleared = await countsAgree(world);
      await world.markSeen(kitchen, "1");
      const afterTheStaleMark = await countsAgree(world);

      expect([changed, cleared, afterTheStaleMark]).toEqual([
        baseline + 1,
        baseline,
        baseline,
      ]);
    });

    it("does not count a seen row written above the kitchen's revision, and counts the kitchen once it is saved past a mark at it", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const baseline = await world.reader.countChanged();
      const kitchen = await aSentKitchen(world, client, at(world.nextEra(), 1));

      await world.plantSeenMark(kitchen, await world.aRevisionAfter("1", 1));
      const aheadOfTheKitchen = await countsAgree(world);
      await world.plantSeenMark(kitchen, "1");
      await world.saveKitchen(kitchen);
      const afterTheNextSave = await countsAgree(world);

      expect([aheadOfTheKitchen, afterTheNextSave]).toEqual([
        baseline,
        baseline + 1,
      ]);
    });

    it("counts a changed kitchen its client hid, as the list does", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const baseline = await world.reader.countChanged();
      const sentAt = at(world.nextEra(), 1);
      const hidden = await world.aKitchen({
        client,
        sentAt,
        updatedAt: sentAt,
        isHidden: true,
      });
      await world.aRequest({ designId: hidden, createdAt: sentAt });
      await world.saveKitchen(hidden);

      const counted = await countsAgree(world);

      expect(counted).toBe(baseline + 1);
    });
  });
}

function describeTheTotalSent(
  suiteName: string,
  newWorld: () => Promise<KitchenWorld>,
): void {
  describe(`${suiteName}: the total a request was sent at`, () => {
    it("is the stored total and currency of the newest request, never summed and never priced again, and null where the request stored none", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const priced = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const unpriced = await world.aKitchen({
        client,
        sentAt: at(era, 2),
        updatedAt: at(era, 2),
      });
      const never = await world.aKitchen({ client, updatedAt: at(era, 3) });
      await world.aRequest({
        designId: priced,
        createdAt: at(era, 1),
        pricedTotal: { totalMinor: 100_000, currency: "MDL" },
      });
      await world.aRequest({
        designId: priced,
        createdAt: at(era, 5),
        pricedTotal: { totalMinor: 123_450, currency: "MDL" },
      });
      await world.aRequest({ designId: unpriced, createdAt: at(era, 2) });

      expect((await foundKitchen(world, priced)).sentTotal).toEqual({
        totalMinor: 123_450,
        currency: "MDL",
      });
      expect((await foundKitchen(world, unpriced)).sentTotal).toBeNull();
      expect((await foundKitchen(world, never)).sentTotal).toBeNull();
    });

    it("is zero for a snapshot that totals nothing, which is a total and not an absence", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const kitchen = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      await world.aRequest({
        designId: kitchen,
        createdAt: at(era, 1),
        pricedTotal: { totalMinor: 0, currency: "MDL" },
      });

      expect((await foundKitchen(world, kitchen)).sentTotal).toEqual({
        totalMinor: 0,
        currency: "MDL",
      });
    });
  });
}

const PLACED_LINE = { kind: "cabinet" } as const;

function cabinetLine(placementId: unknown, amountMinor: unknown): unknown {
  return { ...PLACED_LINE, placementId, amountMinor };
}

async function sentLinesOf(
  world: KitchenWorld,
  pricedLines: unknown,
): Promise<StaffKitchenDetail["sentCabinetLines"]> {
  const client = await world.aClient();
  const era = world.nextEra();
  const kitchen = await world.aKitchen({
    client,
    sentAt: at(era, 1),
    updatedAt: at(era, 1),
  });
  await world.aRequest({
    designId: kitchen,
    createdAt: at(era, 1),
    pricedTotal: { totalMinor: 1_000_000, currency: "MDL" },
    ...(pricedLines === undefined ? {} : { pricedLines }),
  });
  return (await foundKitchen(world, kitchen)).sentCabinetLines;
}

function describeTheCabinetLinesSent(
  suiteName: string,
  newWorld: () => Promise<KitchenWorld>,
): void {
  describe(`${suiteName}: the cabinet lines a request was sent with`, () => {
    it("are the placement id and amount of the stored cabinet lines in the snapshot's order, and of no other kind of line", async () => {
      const world = await newWorld();

      const lines = await sentLinesOf(world, [
        { kind: "material", placementId: "wall-1", amountMinor: 7 },
        cabinetLine("base-1", 150_000),
        { kind: "depth", placementId: "base-1", amountMinor: 9_000 },
        { kind: "accessory", placementId: "base-2", amountMinor: 11 },
        cabinetLine("wall-1", 0),
        cabinetLine("base-2", 99_990),
      ]);

      expect(lines).toEqual([
        { placementId: "base-1", amountMinor: 150_000 },
        { placementId: "wall-1", amountMinor: 0 },
        { placementId: "base-2", amountMinor: 99_990 },
      ]);
      expect(lines.map((line) => Object.keys(line).sort())).toEqual([
        ["amountMinor", "placementId"],
        ["amountMinor", "placementId"],
        ["amountMinor", "placementId"],
      ]);
    });

    it("are those of the newest request, and none for a kitchen with no request or a snapshot with no lines", async () => {
      const world = await newWorld();
      const client = await world.aClient();
      const era = world.nextEra();
      const resent = await world.aKitchen({
        client,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const unasked = await world.aKitchen({ client, updatedAt: at(era, 2) });
      await world.aRequest({
        designId: resent,
        createdAt: at(era, 1),
        pricedLines: [cabinetLine("old", 1)],
      });
      await world.aRequest({
        designId: resent,
        createdAt: at(era, 5),
        pricedLines: [cabinetLine("new", 2)],
      });

      expect((await foundKitchen(world, resent)).sentCabinetLines).toEqual([
        { placementId: "new", amountMinor: 2 },
      ]);
      expect((await foundKitchen(world, unasked)).sentCabinetLines).toEqual([]);
      expect(await sentLinesOf(world, undefined)).toEqual([]);
    });

    it("are at most MAX_PLACEMENTS, counted after the other kinds of line are set aside, the first ones in the snapshot's order", async () => {
      const world = await newWorld();
      const others = Array.from({ length: 5 }, (_, index) => ({
        kind: "depth",
        placementId: `depth-${String(index)}`,
        amountMinor: 1,
      }));
      const cabinets = Array.from({ length: MAX_PLACEMENTS + 5 }, (_, index) =>
        cabinetLine(`p${String(index)}`, index * 10),
      );

      const lines = await sentLinesOf(world, [...others, ...cabinets]);

      expect(lines).toHaveLength(MAX_PLACEMENTS);
      expect(lines[0]).toEqual({ placementId: "p0", amountMinor: 0 });
      expect(lines.at(-1)).toEqual({
        placementId: `p${String(MAX_PLACEMENTS - 1)}`,
        amountMinor: (MAX_PLACEMENTS - 1) * 10,
      });
    });

    it("leave out a line whose id is not a string of at most MAX_IDENTIFIER_LENGTH or whose amount is not a safe integer, and keep its neighbours", async () => {
      const world = await newWorld();

      const lines = await sentLinesOf(world, [
        cabinetLine("x".repeat(MAX_IDENTIFIER_LENGTH), 1),
        cabinetLine("x".repeat(MAX_IDENTIFIER_LENGTH + 1), 2),
        cabinetLine(42, 3),
        cabinetLine(null, 4),
        cabinetLine("string-amount", "500"),
        cabinetLine("float-amount", 1.5),
        cabinetLine("past-safe", 2 ** 53),
        cabinetLine("negative", -1),
        cabinetLine("null-amount", null),
        { kind: "cabinet", placementId: "no-amount" },
        { kind: "cabinet", amountMinor: 8 },
        cabinetLine("kept", 5),
      ]);

      expect(lines).toEqual([
        { placementId: "x".repeat(MAX_IDENTIFIER_LENGTH), amountMinor: 1 },
        { placementId: "kept", amountMinor: 5 },
      ]);
    });

    it("read as no lines when the snapshot's lines member is a string, an object, a number, a null or an array holding no object", async () => {
      const world = await newWorld();

      for (const stored of [
        "cabinet",
        { kind: "cabinet", placementId: "a", amountMinor: 1 },
        7,
        null,
        [1, "cabinet", null, [cabinetLine("nested", 1)]],
      ]) {
        expect(await sentLinesOf(world, stored)).toEqual([]);
      }
    });

    it("carry an id such as __proto__ or constructor as a plain string, changing no other line and no prototype", async () => {
      const world = await newWorld();

      const lines = await sentLinesOf(world, [
        cabinetLine("__proto__", 1),
        cabinetLine("constructor", 2),
        cabinetLine("toString", 3),
        cabinetLine("base-1", 4),
      ]);

      expect(lines).toEqual([
        { placementId: "__proto__", amountMinor: 1 },
        { placementId: "constructor", amountMinor: 2 },
        { placementId: "toString", amountMinor: 3 },
        { placementId: "base-1", amountMinor: 4 },
      ]);
      expect(Object.getPrototypeOf(lines[0])).toBe(Object.prototype);
      expect(Object.prototype).not.toHaveProperty("placementId");
    });
  });
}

/** A sent kitchen of the client that the client has saved since it was sent: changed after seen. */
async function aChangedKitchen(
  world: KitchenWorld,
  client: ClientAccount,
  sentAt: Date,
): Promise<string> {
  const kitchen = await aSentKitchen(world, client, sentAt);
  await world.saveKitchen(kitchen);
  return kitchen;
}

function sortedIdsOf(page: StaffKitchenPage): readonly string[] {
  return [...idsOf(page)].sort();
}

/**
 * The two-organization arm of the contract (M18 W5 plan, F-1 and F-5): one database, two organizations, each with its
 * own reader and a world of its own that is empty when the case starts, so a list, a count and a total are whole-
 * organization figures. Every case plants the rows of the other organization under the design ids of this one, which
 * are global keys: the statement rule is what keeps them apart. A case that fails names a table whose organization
 * conjunct is missing, or one placed in a `where` on a left-joined table.
 *
 * `copyOfOthersRequest` is whether the arm can hold a sent copy of one organization that names a request of the other.
 * The database refuses it since `0052` (`contact_submission_views_organization_request_fkey`); the fake keeps it, to
 * pin the join (plan D12). The caller states it.
 */
export function describeStaffKitchenReaderTwoOrganizationContract(
  suiteName: string,
  newWorlds: () => Promise<{
    readonly a: KitchenWorld;
    readonly b: KitchenWorld;
  }>,
  copyOfOthersRequest: ForbiddenState,
): void {
  describe(`${suiteName}: two organizations`, () => {
    it("lists, counts and reads only the kitchens of its own organization, and keeps a sent kitchen no account owns", async () => {
      const { a, b } = await newWorlds();
      const era = a.nextEra();
      const clientA = await a.aClient();
      const clientB = await b.aClient();
      const ownedByA = await a.aKitchen({
        client: clientA,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      const leadOfA = await a.aKitchen({
        client: null,
        sentAt: at(era, 2),
        updatedAt: at(era, 2),
      });
      const ownedByB = await b.aKitchen({
        client: clientB,
        sentAt: at(era, 3),
        updatedAt: at(era, 3),
      });
      const leadOfB = await b.aKitchen({
        client: null,
        sentAt: at(era, 4),
        updatedAt: at(era, 4),
      });

      const pageOfA = await a.reader.listPage(
        queryOf({ segment: "all" }),
        "sent-or-owned",
      );
      const pageOfB = await b.reader.listPage(
        queryOf({ segment: "all" }),
        "sent-or-owned",
      );

      expect(sortedIdsOf(pageOfA)).toEqual([ownedByA, leadOfA].sort());
      expect(sortedIdsOf(pageOfB)).toEqual([ownedByB, leadOfB].sort());
      expect([pageOfA.total, pageOfB.total]).toEqual([2, 2]);
      expect(listedOf(pageOfA, leadOfA).client).toBeNull();
      expect(await a.reader.readOne(ownedByB, "sent-or-owned")).toStrictEqual({
        kind: "none",
      });
      expect(await a.reader.readOne(leadOfB, "sent-or-owned")).toStrictEqual({
        kind: "none",
      });
      expect((await foundKitchen(a, leadOfA)).client).toBeNull();
      expect((await foundKitchen(b, ownedByB)).client?.id).toBe(
        clientB.accountId,
      );
    });

    it("counts only the changed kitchens of its own organization, in the menu's count and in the page's", async () => {
      const { a, b } = await newWorlds();
      const era = a.nextEra();
      const clientA = await a.aClient();
      const clientB = await b.aClient();
      const changedInA = await aChangedKitchen(a, clientA, at(era, 1));
      await aSentKitchen(a, clientA, at(era, 2));
      await aChangedKitchen(b, clientB, at(era, 3));
      await aChangedKitchen(b, clientB, at(era, 4));

      const pageOfA = await a.reader.listPage(
        queryOf({ segment: "all", onlyChanged: true }),
        "sent-or-owned",
      );
      const pageOfB = await b.reader.listPage(
        queryOf({ segment: "all" }),
        "sent-or-owned",
      );

      expect([
        await a.reader.countChanged(),
        await b.reader.countChanged(),
      ]).toEqual([1, 2]);
      expect([pageOfA.changedCount, pageOfB.changedCount]).toEqual([1, 2]);
      expect(idsOf(pageOfA)).toEqual([changedInA]);
    });

    const otherOrganizationsRowsTitle =
      copyOfOthersRequest === "is-refused"
        ? "does not read the status, the notes, the requests, the copies or the seen mark the other organization holds for its kitchen, and refuses a copy of B's that names A's request (23503 on contact_submission_views_organization_request_fkey)"
        : "does not read the status, the notes, the requests, the copies or the seen mark the other organization holds for its kitchen (a copy of B's naming A's request is a state the database refuses since 0052; the fake keeps it to pin the join)";

    it(otherOrganizationsRowsTitle, async () => {
      const { a, b } = await newWorlds();
      const era = a.nextEra();
      const clientA = await a.aClient();
      const staffB = await b.aStaffMember();
      const kitchen = await aChangedKitchen(a, clientA, at(era, 1));
      const own = await foundKitchen(a, kitchen);
      const ownRequestId = (
        await a.aRequest({
          designId: kitchen,
          createdAt: at(era, 2),
          designRevision: own.revision,
        })
      ).clientRequestId;
      const foreignRequest = await b.aRequest({
        designId: kitchen,
        createdAt: at(era, 9),
        designRevision: await b.aRevisionAfter(own.revision, 1),
        pricedTotal: { totalMinor: 999_000, currency: "MDL" },
        pricedLines: [
          { kind: "cabinet", placementId: "foreign", amountMinor: 1 },
        ],
      });
      const copyOfAsRequest = b.aSentCopy({
        clientRequestId: ownRequestId,
        createdAt: at(era, 9),
        design: SENT_DESIGN,
      });
      if (copyOfOthersRequest === "is-refused") {
        await expectPlantRefusedBy(
          copyOfAsRequest,
          "contact_submission_views_organization_request_fkey",
        );
      } else {
        await copyOfAsRequest;
      }
      await b.aSentCopy({
        clientRequestId: foreignRequest.clientRequestId,
        createdAt: at(era, 9),
        design: SENT_DESIGN,
      });
      await b.aStatus({
        designId: kitchen,
        status: "closed",
        changedBy: staffB,
        changedAt: at(era, 9),
      });
      await b.aNote({
        designId: kitchen,
        author: staffB,
        text: "a note of the other organization",
        createdAt: at(era, 9),
      });
      await b.plantSeenMark(kitchen, own.revision);

      const detail = await foundKitchen(a, kitchen);
      const page = await a.reader.listPage(
        queryOf({ segment: "all" }),
        "sent-or-owned",
      );
      const closed = await a.reader.listPage(
        queryOf({ status: "closed" }),
        "sent-or-owned",
      );

      expect(detail.status).toEqual({ value: "new", change: null });
      expect(detail.notes).toEqual([]);
      expect(detail.request).toEqual({ sentAt: at(era, 2) });
      expect(detail.sentTotal).toBeNull();
      expect(detail.sentCabinetLines).toEqual([]);
      expect(detail.asSent).toBeNull();
      expect(detail.isChangedSinceSeen).toBe(false);
      expect(listedOf(page, kitchen)).toMatchObject({
        requestStatus: "new",
        isChangedSinceSeen: false,
        seenAt: null,
      });
      expect(closed.kitchens).toEqual([]);
    });

    it("keeps a kitchen changed after seen when only the other organization holds a mark for it", async () => {
      const { a, b } = await newWorlds();
      const clientA = await a.aClient();
      const kitchen = await aChangedKitchen(a, clientA, at(a.nextEra(), 1));
      const revision = (await foundKitchen(a, kitchen)).revision;

      await b.plantSeenMark(kitchen, revision);

      expect((await foundKitchen(a, kitchen)).isChangedSinceSeen).toBe(true);
      expect(await a.reader.countChanged()).toBe(1);
      expect(
        listedOf(await a.reader.listPage(queryOf(), "sent-or-owned"), kitchen),
      ).toMatchObject({ isChangedSinceSeen: true, seenAt: null });
    });

    it("keeps a kitchen whose account, status author or note author belongs to the other organization, naming no client and each person by id alone", async () => {
      const { a, b } = await newWorlds();
      const era = a.nextEra();
      const clientB = await b.aClient();
      const staffB = await b.aStaffMember();
      const kitchen = await a.aKitchen({
        client: clientB,
        sentAt: at(era, 1),
        updatedAt: at(era, 1),
      });
      await a.aStatus({
        designId: kitchen,
        status: "contacted",
        changedBy: staffB,
        changedAt: at(era, 2),
      });
      await a.aNote({
        designId: kitchen,
        author: staffB,
        text: "a note by someone this organization does not hold",
        createdAt: at(era, 3),
      });

      const page = await a.reader.listPage(
        queryOf({ segment: "all" }),
        "sent-or-owned",
      );
      const detail = await foundKitchen(a, kitchen);

      expect(idsOf(page)).toEqual([kitchen]);
      expect(listedOf(page, kitchen).client).toBeNull();
      expect(detail.client).toBeNull();
      const gone = { id: staffB.accountId, email: null, name: null };
      expect(detail.status?.change?.by).toEqual(gone);
      expect(detail.notes[0]?.author).toEqual(gone);
      expect(
        sortedIdsOf(
          await b.reader.listPage(queryOf({ segment: "all" }), "sent-or-owned"),
        ),
      ).toEqual([]);
    });
  });
}
