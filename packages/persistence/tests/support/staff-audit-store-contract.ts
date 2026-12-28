import {
  STAFF_AUDIT_ACTIONS,
  auditActionNamesDesign,
} from "@lemnaria/configurator-domain";
import type {
  DashboardAuditEntry,
  PresetAuditEntry,
  StaffAuditEntry,
} from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import {
  MAX_STAFF_AUDIT_IDLE_LIFETIME_SECONDS,
  MAX_STAFF_AUDIT_PAGE,
  STAFF_AUDIT_PAGE_SIZE,
  StaffAuditStoreError,
} from "../../src/staff-audit-store.js";
import type {
  StaffAuditPageRequest,
  StaffAuditPageRow,
  StaffAuditStore,
  StaffAuditStoreFailure,
} from "../../src/staff-audit-store.js";
import { rejectionOf } from "./rejection-of.js";

/** A staff member the world has signed in: the account, and the session the store takes the actor from. */
export interface StaffMember {
  readonly accountId: string;
  readonly email: string;
  readonly name: string;
  readonly sessionTokenHash: string;
  readonly idleLifetimeSeconds: {
    client: number;
    operator: number;
    administrator: number;
  };
}

export interface ClientAccount {
  readonly accountId: string;
  readonly email: string;
}

export interface Kitchen {
  readonly designId: string;
  readonly name: string | null;
  readonly client: ClientAccount | null;
}

export interface PlantedEvent {
  readonly occurredAt: Date;
  readonly actorAccountId: string;
  readonly action: string;
  readonly designId?: string | null;
  readonly subjectAccountId?: string | null;
  /** What the column holds: `null` is SQL null. */
  readonly detail?: Readonly<Record<string, unknown>> | null;
  /** Defaults to a fresh id. */
  readonly id?: string;
}

/** A row as stored, read around the store. */
export interface StoredEvent {
  readonly id: string;
  readonly actorAccountId: string;
  readonly action: string;
  readonly designId: string | null;
  readonly subjectAccountId: string | null;
  readonly isDetailSqlNull: boolean;
  readonly detail: unknown;
}

/**
 * What the contract needs of a store's surroundings. The fake and the live test database each build one, so the same
 * assertions run against both and a difference between the two is a failing test, not a footnote.
 */
export interface AuditWorld {
  readonly store: StaffAuditStore;
  aStaffMember(): Promise<StaffMember>;
  aStaffMemberWhoseSessionIsRevoked(): Promise<StaffMember>;
  aClient(): Promise<ClientAccount>;
  /**
   * A kitchen, owned by `client` or by no account; `isDeletedByClient` marks it deleted by its client; `isSent`
   * (default: never sent) sets `sent_at`.
   */
  aKitchen(spec: {
    readonly client: ClientAccount | null;
    readonly name: string | null;
    readonly isDeletedByClient?: boolean;
    readonly isSent?: boolean;
  }): Promise<Kitchen>;
  /** Writes a row the way a script around the store would, with any action of the table's shape. */
  plantEvent(event: PlantedEvent): Promise<string>;
  storedEventsOf(actorAccountId: string): Promise<readonly StoredEvent[]>;
  /** Removes the account, as an erasure would, leaving every audit row that names it. */
  removeAccount(accountId: string): Promise<void>;
}

const STATUS_CHANGED: StaffAuditEntry = {
  action: "status-changed",
  detail: { from: "new", to: "contacted" },
};
const FIRST_INSTANT = Date.parse("2026-10-01T09:00:00.000Z");
const ONE_MINUTE_MS = 60_000;
const ROWS_ACROSS_TWO_PAGES = 27;

/** Ids that differ in their first letter only, so every collation sorts them alike. */
function letterId(letter: string): string {
  return letter.repeat(21);
}

const KITCHENS_LISTED: StaffAuditEntry = {
  action: "kitchens-listed",
  detail: {
    segment: "sent",
    status: "contacted",
    page: 2,
    rowCount: 20,
    hasSearch: true,
  },
};

const AUDIT_VIEWED: StaffAuditEntry = {
  action: "audit-viewed",
  detail: {
    page: 2,
    rowCount: 25,
    hasActorFilter: true,
    hasActionFilter: false,
    hasDateFilter: true,
  },
};

const KITCHEN_VIEWED_3D: StaffAuditEntry = {
  action: "kitchen-viewed-3d",
  detail: { version: "current" },
};

const ACTIONS_NAMING_A_DESIGN = STAFF_AUDIT_ACTIONS.filter(
  auditActionNamesDesign,
);
const ACTIONS_NAMING_NO_DESIGN = STAFF_AUDIT_ACTIONS.filter(
  (action) => !auditActionNamesDesign(action),
);

const DASHBOARD_ENTRIES: readonly DashboardAuditEntry[] = [
  { action: "price-draft-changed", detail: { changeKind: "depth-rule" } },
  {
    action: "price-draft-reverted",
    detail: { changeKind: "provisional", revertedCount: 1 },
  },
  {
    action: "price-bulk-changed",
    detail: { scope: "all", percent: 5, ruleCount: 12, amountCount: 40 },
  },
  {
    action: "price-published",
    detail: { sequenceNumber: 2, changeCount: 3, provisional: false },
  },
  {
    action: "price-restored-to-draft",
    detail: { fromSequenceNumber: 1, changeCount: 2 },
  },
  {
    action: "catalogue-item-active-changed",
    detail: {
      itemKind: "material",
      itemId: "material.painted-mdf",
      active: true,
      availabilityRevision: "4",
    },
  },
  {
    action: "kitchen-defaults-saved",
    detail: { changedFields: ["finish", "handle"] },
  },
  { action: "kitchen-seen", detail: {} },
  { action: "price-catalogue-viewed", detail: { section: "history" } },
  {
    action: "translation-draft-changed",
    detail: { locale: "ro", kind: "set", key: "room.title" },
  },
  {
    action: "translation-published",
    detail: { sequenceNumber: 2, changeCount: 3 },
  },
  {
    action: "translation-restored-to-draft",
    detail: { fromSequenceNumber: 1 },
  },
];

const A_PRESET_ID = "P".repeat(21);

const PRESET_ENTRIES: readonly PresetAuditEntry[] = [
  { action: "preset-hidden", detail: { presetId: A_PRESET_ID } },
  { action: "preset-shown", detail: { presetId: A_PRESET_ID } },
  {
    action: "preset-moved",
    detail: { presetId: A_PRESET_ID, from: 3, to: 1 },
  },
  { action: "preset-edited", detail: { presetId: A_PRESET_ID } },
  { action: "preset-deleted", detail: { presetId: A_PRESET_ID, from: 2 } },
  { action: "preset-made-from-kitchen", detail: { presetId: A_PRESET_ID } },
];

function entryOf(action: string): StaffAuditEntry {
  if (action === "status-changed") return STATUS_CHANGED;
  if (action === "kitchens-listed") return KITCHENS_LISTED;
  if (action === "audit-viewed") return AUDIT_VIEWED;
  if (action === "kitchen-viewed-3d") return KITCHEN_VIEWED_3D;
  const dashboardEntry = DASHBOARD_ENTRIES.find(
    (entry) => entry.action === action,
  );
  if (dashboardEntry !== undefined) return dashboardEntry;
  const presetEntry = PRESET_ENTRIES.find((entry) => entry.action === action);
  if (presetEntry !== undefined) return presetEntry;
  return { action, detail: null } as StaffAuditEntry;
}

function pageRequestFor(
  member: StaffMember,
  overrides: Partial<StaffAuditPageRequest> = {},
): StaffAuditPageRequest {
  return {
    actorAccountId: member.accountId,
    action: null,
    occurredFrom: null,
    occurredBefore: null,
    page: 1,
    ...overrides,
  };
}

async function failureOf(
  pending: PromiseLike<unknown>,
): Promise<StaffAuditStoreError> {
  const failure = await rejectionOf(pending);
  expect(failure).toBeInstanceOf(StaffAuditStoreError);
  return failure as StaffAuditStoreError;
}

export function describeStaffAuditStoreContract(
  suiteName: string,
  newWorld: () => Promise<AuditWorld>,
): void {
  describe(`${suiteName}: record`, () => {
    it("writes one row for the actor of the session it was given and for no other staff member", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const bystander = await world.aStaffMember();
      const kitchen = await world.aKitchen({ client: null, name: null });

      await world.store.record({
        sessionTokenHash: actor.sessionTokenHash,
        idleLifetimeSeconds: actor.idleLifetimeSeconds,
        entry: entryOf("kitchen-opened"),
        designId: kitchen.designId,
        subjectAccountId: null,
      });

      expect(await world.storedEventsOf(actor.accountId)).toHaveLength(1);
      expect(await world.storedEventsOf(bystander.accountId)).toHaveLength(0);
    });

    it("stores the subject account it was given and still takes the actor from the session", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const subject = await world.aClient();
      const kitchen = await world.aKitchen({ client: subject, name: null });

      await world.store.record({
        sessionTokenHash: actor.sessionTokenHash,
        idleLifetimeSeconds: actor.idleLifetimeSeconds,
        entry: entryOf("kitchen-unhidden"),
        designId: kitchen.designId,
        subjectAccountId: subject.accountId,
      });

      expect(await world.storedEventsOf(actor.accountId)).toMatchObject([
        { subjectAccountId: subject.accountId },
      ]);
      expect(await world.storedEventsOf(subject.accountId)).toHaveLength(0);
    });

    it.each(STAFF_AUDIT_ACTIONS)(
      "stores %s with the design it names (none for the list) and a detail that is SQL null or the object of its codes",
      async (action) => {
        const world = await newWorld();
        const actor = await world.aStaffMember();
        const kitchen = await world.aKitchen({ client: null, name: null });

        await world.store.record({
          sessionTokenHash: actor.sessionTokenHash,
          idleLifetimeSeconds: actor.idleLifetimeSeconds,
          entry: entryOf(action),
          designId: auditActionNamesDesign(action) ? kitchen.designId : null,
          subjectAccountId: null,
        });

        const [stored] = await world.storedEventsOf(actor.accountId);
        expect(stored).toMatchObject({
          action,
          designId: auditActionNamesDesign(action) ? kitchen.designId : null,
          subjectAccountId: null,
        });
        const { detail } = entryOf(action);
        expect(stored?.isDetailSqlNull).toBe(detail === null);
        if (detail !== null) expect(stored?.detail).toEqual(detail);
      },
    );

    it.each(ACTIONS_NAMING_A_DESIGN)(
      "refuses %s without a design and stores nothing",
      async (action) => {
        const world = await newWorld();
        const actor = await world.aStaffMember();

        const failure = await failureOf(
          world.store.record({
            sessionTokenHash: actor.sessionTokenHash,
            idleLifetimeSeconds: actor.idleLifetimeSeconds,
            entry: entryOf(action),
            designId: null,
            subjectAccountId: null,
          }),
        );

        expect([failure.failure, failure.refusal]).toEqual([
          "invalid-record",
          "DESIGN_ID_MISSING",
        ]);
        expect(await world.storedEventsOf(actor.accountId)).toHaveLength(0);
      },
    );

    it.each(ACTIONS_NAMING_NO_DESIGN)(
      "refuses a design id on %s, which names none, and stores nothing",
      async (action) => {
        const world = await newWorld();
        const actor = await world.aStaffMember();
        const kitchen = await world.aKitchen({ client: null, name: null });

        const failure = await failureOf(
          world.store.record({
            sessionTokenHash: actor.sessionTokenHash,
            idleLifetimeSeconds: actor.idleLifetimeSeconds,
            entry: entryOf(action),
            designId: kitchen.designId,
            subjectAccountId: null,
          }),
        );

        expect([failure.failure, failure.refusal]).toEqual([
          "invalid-record",
          "DESIGN_ID_NOT_ALLOWED",
        ]);
        expect(await world.storedEventsOf(actor.accountId)).toHaveLength(0);
      },
    );

    it("refuses a list entry carrying a key beyond its five codes (search text), and stores nothing", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const smuggled = {
        action: "kitchens-listed",
        detail: { ...KITCHENS_LISTED.detail, searchText: "ana@example.com" },
      } as unknown as StaffAuditEntry;

      const failure = await failureOf(
        world.store.record({
          sessionTokenHash: actor.sessionTokenHash,
          idleLifetimeSeconds: actor.idleLifetimeSeconds,
          entry: smuggled,
          designId: null,
          subjectAccountId: null,
        }),
      );

      expect([failure.failure, failure.refusal]).toEqual([
        "invalid-record",
        "ENTRY_NOT_RECOGNISED",
      ]);
      expect(await world.storedEventsOf(actor.accountId)).toHaveLength(0);
    });

    it.each([
      ["no detail", null],
      ["an empty detail", {}],
      ["a version the table's reader does not name", { version: "as-sent" }],
      ["a key beyond version", { version: "sent", name: "Ana" }],
    ])(
      "refuses a 3D view entry with %s, and stores nothing",
      async (_label, detail) => {
        const world = await newWorld();
        const actor = await world.aStaffMember();
        const kitchen = await world.aKitchen({ client: null, name: null });

        const failure = await failureOf(
          world.store.record({
            sessionTokenHash: actor.sessionTokenHash,
            idleLifetimeSeconds: actor.idleLifetimeSeconds,
            entry: {
              action: "kitchen-viewed-3d",
              detail,
            } as unknown as StaffAuditEntry,
            designId: kitchen.designId,
            subjectAccountId: null,
          }),
        );

        expect([failure.failure, failure.refusal]).toEqual([
          "invalid-record",
          "ENTRY_NOT_RECOGNISED",
        ]);
        expect(await world.storedEventsOf(actor.accountId)).toHaveLength(0);
      },
    );

    it("throws not-recorded for a session that is not live and stores nothing", async () => {
      const world = await newWorld();
      const revoked = await world.aStaffMemberWhoseSessionIsRevoked();
      const kitchen = await world.aKitchen({ client: null, name: null });

      const failure = await failureOf(
        world.store.record({
          sessionTokenHash: revoked.sessionTokenHash,
          idleLifetimeSeconds: revoked.idleLifetimeSeconds,
          entry: entryOf("kitchen-opened"),
          designId: kitchen.designId,
          subjectAccountId: null,
        }),
      );

      expect(failure.failure satisfies StaffAuditStoreFailure).toBe(
        "not-recorded",
      );
      expect(await world.storedEventsOf(revoked.accountId)).toHaveLength(0);
    });

    it.each([
      ["one second beyond the cap", MAX_STAFF_AUDIT_IDLE_LIFETIME_SECONDS + 1],
      ["a billion seconds", 1e9],
      ["a figure no interval holds", 1e16],
    ])(
      "refuses an idle lifetime of %s and stores nothing",
      async (_label, seconds) => {
        const world = await newWorld();
        const actor = await world.aStaffMember();
        const kitchen = await world.aKitchen({ client: null, name: null });

        const failure = await failureOf(
          world.store.record({
            sessionTokenHash: actor.sessionTokenHash,
            idleLifetimeSeconds: {
              ...actor.idleLifetimeSeconds,
              operator: seconds,
            },
            entry: entryOf("kitchen-opened"),
            designId: kitchen.designId,
            subjectAccountId: null,
          }),
        );

        expect([failure.failure, failure.refusal]).toEqual([
          "invalid-record",
          "SESSION_NOT_WELL_FORMED",
        ]);
        expect(await world.storedEventsOf(actor.accountId)).toHaveLength(0);
      },
    );

    it("throws not-recorded for a session hash no session holds", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();

      const failure = await failureOf(
        world.store.record({
          sessionTokenHash: "0".repeat(64),
          idleLifetimeSeconds: actor.idleLifetimeSeconds,
          entry: entryOf("kitchen-opened"),
          designId: nanoid(),
          subjectAccountId: null,
        }),
      );

      expect(failure.failure).toBe("not-recorded");
    });
  });

  describe(`${suiteName}: page`, () => {
    it("lists newest first, the later id first among rows of one instant", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const at = (minutes: number) =>
        new Date(FIRST_INSTANT + minutes * ONE_MINUTE_MS);
      const idOldest = await plant(world, actor, at(0), letterId("x"));
      const idTieLow = await plant(world, actor, at(5), letterId("b"));
      const idTieHigh = await plant(world, actor, at(5), letterId("c"));
      const idNewest = await plant(world, actor, at(9), letterId("y"));

      const page = await world.store.page(
        pageRequestFor(actor),
        "sent-or-owned",
      );

      expect(page.events.map(({ id }) => id)).toEqual([
        idNewest,
        idTieHigh,
        idTieLow,
        idOldest,
      ]);
    });

    it("counts the whole match and pages by 25: 27 rows are 25 and 2, and a third page is empty with the total", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      for (let minute = 0; minute < ROWS_ACROSS_TWO_PAGES; minute += 1) {
        await plant(
          world,
          actor,
          new Date(FIRST_INSTANT + minute * ONE_MINUTE_MS),
        );
      }

      const [first, second, third] = await Promise.all(
        [1, 2, 3].map((page) =>
          world.store.page(pageRequestFor(actor, { page }), "sent-or-owned"),
        ),
      );

      expect([first?.total, second?.total, third?.total]).toEqual([
        ROWS_ACROSS_TWO_PAGES,
        ROWS_ACROSS_TWO_PAGES,
        ROWS_ACROSS_TWO_PAGES,
      ]);
      expect([
        first?.events.length,
        second?.events.length,
        third?.events.length,
      ]).toEqual([
        STAFF_AUDIT_PAGE_SIZE,
        ROWS_ACROSS_TWO_PAGES - STAFF_AUDIT_PAGE_SIZE,
        0,
      ]);
      expect([first?.page, first?.pageSize]).toEqual([
        1,
        STAFF_AUDIT_PAGE_SIZE,
      ]);
      const ids = [...(first?.events ?? []), ...(second?.events ?? [])].map(
        ({ id }) => id,
      );
      expect(new Set(ids).size).toBe(ROWS_ACROSS_TWO_PAGES);
    });

    it("filters by actor, so another staff member's rows are not in the page or the total", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const other = await world.aStaffMember();
      await plant(world, actor, new Date(FIRST_INSTANT));
      await plant(world, other, new Date(FIRST_INSTANT));

      const page = await world.store.page(
        pageRequestFor(other),
        "sent-or-owned",
      );

      expect(page.total).toBe(1);
      expect(page.events.map(({ actor: ref }) => ref.id)).toEqual([
        other.accountId,
      ]);
    });

    it("filters by action", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      await plant(
        world,
        actor,
        new Date(FIRST_INSTANT),
        undefined,
        "note-added",
      );
      await plant(
        world,
        actor,
        new Date(FIRST_INSTANT),
        undefined,
        "kitchen-opened",
      );

      const page = await world.store.page(
        pageRequestFor(actor, { action: "note-added" }),
        "sent-or-owned",
      );

      expect(page.events.map(({ reading }) => reading)).toEqual([
        { kind: "recognised", entry: { action: "note-added", detail: null } },
      ]);
      expect(page.total).toBe(1);
    });

    it("includes the instant a range starts at and excludes the instant it ends at", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const start = new Date(FIRST_INSTANT);
      const end = new Date(FIRST_INSTANT + 24 * 60 * ONE_MINUTE_MS);
      const justBefore = await plant(
        world,
        actor,
        new Date(start.getTime() - 1),
      );
      const atStart = await plant(world, actor, start);
      const lastInside = await plant(world, actor, new Date(end.getTime() - 1));
      const atEnd = await plant(world, actor, end);

      const page = await world.store.page(
        pageRequestFor(actor, { occurredFrom: start, occurredBefore: end }),
        "sent-or-owned",
      );

      const ids = page.events.map(({ id }) => id);
      expect(ids).toEqual([lastInside, atStart]);
      expect(ids).not.toContain(justBefore);
      expect(ids).not.toContain(atEnd);
      expect(page.total).toBe(2);
    });

    it("keeps a row whose actor account is gone, with no address", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const id = await plant(world, actor, new Date(FIRST_INSTANT));
      await world.removeAccount(actor.accountId);

      const page = await world.store.page(
        pageRequestFor(actor),
        "sent-or-owned",
      );

      expect(page.events.map((event) => event.id)).toEqual([id]);
      expect(page.events[0]?.actor).toEqual({
        id: actor.accountId,
        email: null,
        name: null,
      });
    });

    it("names the actor by address and name while the account exists", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      await plant(world, actor, new Date(FIRST_INSTANT));

      const page = await world.store.page(
        pageRequestFor(actor),
        "sent-or-owned",
      );

      expect(page.events[0]?.actor).toEqual({
        id: actor.accountId,
        email: actor.email,
        name: actor.name,
      });
    });

    it("names the kitchen and its client's address, and shows neither for a kitchen its client deleted or one that is gone", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const client = await world.aClient();
      const open = await world.aKitchen({ client, name: "Casa" });
      const deleted = await world.aKitchen({
        client,
        name: "Veche",
        isDeletedByClient: true,
      });
      const gone = nanoid();
      const at = (minutes: number) =>
        new Date(FIRST_INSTANT + minutes * ONE_MINUTE_MS);
      await plant(
        world,
        actor,
        at(1),
        undefined,
        "kitchen-opened",
        open.designId,
      );
      await plant(
        world,
        actor,
        at(2),
        undefined,
        "kitchen-opened",
        deleted.designId,
      );
      await plant(world, actor, at(3), undefined, "kitchen-opened", gone);

      const page = await world.store.page(
        pageRequestFor(actor),
        "sent-or-owned",
      );

      expect(page.events.map(({ design }) => design)).toEqual([
        { id: gone, name: null, client: null },
        { id: deleted.designId, name: null, client: null },
        {
          id: open.designId,
          name: "Casa",
          client: { id: client.accountId, email: client.email, name: null },
        },
      ]);
    });

    it("shows a kitchen that no account owns by name and with no client", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const kitchen = await world.aKitchen({ client: null, name: "Fara cont" });
      await plant(
        world,
        actor,
        new Date(FIRST_INSTANT),
        undefined,
        "kitchen-opened",
        kitchen.designId,
      );

      const page = await world.store.page(
        pageRequestFor(actor),
        "sent-or-owned",
      );

      expect(page.events[0]?.design).toEqual({
        id: kitchen.designId,
        name: "Fara cont",
        client: null,
      });
    });

    it("leaves out, under sent-only, a row naming a kitchen never sent, in the page and in the total, and keeps the rest", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const unsent = await world.aKitchen({ client: null, name: "Privata" });
      const sent = await world.aKitchen({
        client: null,
        name: "Trimisa",
        isSent: true,
      });
      const sentThenDeleted = await world.aKitchen({
        client: null,
        name: "Veche",
        isSent: true,
        isDeletedByClient: true,
      });
      const gone = nanoid();
      const at = (minutes: number) =>
        new Date(FIRST_INSTANT + minutes * ONE_MINUTE_MS);
      for (const [minutes, designId] of [
        [1, unsent.designId],
        [2, sent.designId],
        [3, sentThenDeleted.designId],
        [4, gone],
      ] as const) {
        await plant(
          world,
          actor,
          at(minutes),
          undefined,
          "kitchen-opened",
          designId,
        );
      }
      const request = pageRequestFor(actor);

      const sentOnly = await world.store.page(request, "sent-only");
      const sentOrOwned = await world.store.page(request, "sent-or-owned");

      expect(sentOnly.total).toBe(3);
      expect(sentOnly.events.map(({ design }) => design?.id)).toEqual([
        gone,
        sentThenDeleted.designId,
        sent.designId,
      ]);
      expect(sentOrOwned.total).toBe(4);
    });

    it("names the subject account of a row by address while it exists", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const subject = await world.aClient();
      await world.plantEvent({
        occurredAt: new Date(FIRST_INSTANT),
        actorAccountId: actor.accountId,
        action: "kitchen-opened",
        subjectAccountId: subject.accountId,
      });

      const page = await world.store.page(
        pageRequestFor(actor),
        "sent-or-owned",
      );

      expect(page.events[0]?.subject).toEqual({
        id: subject.accountId,
        email: subject.email,
        name: null,
      });
    });

    it("returns a row the domain refuses as unrecognised, counted, with its action and never its detail", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const FORGED = "forged-detail-marker-7e1";
      const deferred = await plant(
        world,
        actor,
        new Date(FIRST_INSTANT + 3),
        undefined,
        "preset-hidden",
      );
      const invitedWithDetail = await world.plantEvent({
        occurredAt: new Date(FIRST_INSTANT + 2),
        actorAccountId: actor.accountId,
        action: "staff-invited",
        detail: { role: FORGED },
      });
      const emptyObjectDetail = await world.plantEvent({
        occurredAt: new Date(FIRST_INSTANT + 1),
        actorAccountId: actor.accountId,
        action: "kitchen-opened",
        detail: {},
      });
      const badStatus = await world.plantEvent({
        occurredAt: new Date(FIRST_INSTANT),
        actorAccountId: actor.accountId,
        action: "status-changed",
        detail: { from: "new", to: FORGED },
      });

      const page = await world.store.page(
        pageRequestFor(actor),
        "sent-or-owned",
      );

      expect(page.total).toBe(4);
      expect(
        rowReadings(page.events, [
          deferred,
          invitedWithDetail,
          emptyObjectDetail,
          badStatus,
        ]),
      ).toEqual([
        { kind: "unrecognised", action: "preset-hidden" },
        { kind: "unrecognised", action: "staff-invited" },
        { kind: "unrecognised", action: "kitchen-opened" },
        { kind: "unrecognised", action: "status-changed" },
      ]);
      expect(JSON.stringify(page)).not.toContain(FORGED);
    });

    it("reads back a recorded kitchens list as a recognised entry that names no kitchen and no client", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      await world.store.record({
        sessionTokenHash: actor.sessionTokenHash,
        idleLifetimeSeconds: actor.idleLifetimeSeconds,
        entry: KITCHENS_LISTED,
        designId: null,
        subjectAccountId: null,
      });

      const page = await world.store.page(
        pageRequestFor(actor),
        "sent-or-owned",
      );

      expect(page.events.map(({ reading }) => reading)).toEqual([
        { kind: "recognised", entry: KITCHENS_LISTED },
      ]);
      expect(page.events[0]).toMatchObject({ design: null, subject: null });
    });

    it("finds a kitchens list by the action filter", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      await plant(
        world,
        actor,
        new Date(FIRST_INSTANT),
        undefined,
        "kitchen-opened",
      );
      await world.store.record({
        sessionTokenHash: actor.sessionTokenHash,
        idleLifetimeSeconds: actor.idleLifetimeSeconds,
        entry: KITCHENS_LISTED,
        designId: null,
        subjectAccountId: null,
      });

      const page = await world.store.page(
        pageRequestFor(actor, { action: "kitchens-listed" }),
        "sent-or-owned",
      );

      expect(page.total).toBe(1);
      expect(page.events.map(({ reading }) => reading)).toEqual([
        { kind: "recognised", entry: KITCHENS_LISTED },
      ]);
    });

    it.each([
      ["a row count below zero", { ...KITCHENS_LISTED.detail, rowCount: -1 }],
      [
        "a segment the domain does not list",
        { ...KITCHENS_LISTED.detail, segment: "everything" },
      ],
      [
        "a search flag that is text",
        { ...KITCHENS_LISTED.detail, hasSearch: "yes" },
      ],
      [
        "a key beyond the five codes",
        { ...KITCHENS_LISTED.detail, searchText: "FORGED-LIST-MARKER" },
      ],
    ])(
      "reads a stored kitchens list with %s as unrecognised, naming no kitchen",
      async (_label, detail) => {
        const world = await newWorld();
        const actor = await world.aStaffMember();
        await world.plantEvent({
          occurredAt: new Date(FIRST_INSTANT),
          actorAccountId: actor.accountId,
          action: "kitchens-listed",
          detail,
        });

        const page = await world.store.page(
          pageRequestFor(actor),
          "sent-or-owned",
        );

        expect(page.total).toBe(1);
        expect(page.events[0]?.reading).toEqual({
          kind: "unrecognised",
          action: "kitchens-listed",
        });
        expect(page.events[0]?.design).toBeNull();
        expect(JSON.stringify(page)).not.toContain("FORGED-LIST-MARKER");
      },
    );

    it("reads back what record wrote as the recognised entry", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const kitchen = await world.aKitchen({ client: null, name: null });
      await world.store.record({
        sessionTokenHash: actor.sessionTokenHash,
        idleLifetimeSeconds: actor.idleLifetimeSeconds,
        entry: STATUS_CHANGED,
        designId: kitchen.designId,
        subjectAccountId: null,
      });

      const page = await world.store.page(
        pageRequestFor(actor),
        "sent-or-owned",
      );

      expect(page.events.map(({ reading }) => reading)).toEqual([
        { kind: "recognised", entry: STATUS_CHANGED },
      ]);
    });

    it.each([
      ["year 0", "occurredFrom", new Date("0000-01-01T00:00:00.000Z")],
      ["year 10000", "occurredBefore", new Date("+010000-01-01T00:00:00.000Z")],
      ["the smallest instant a Date holds", "occurredFrom", new Date(-8.64e15)],
      ["the largest instant a Date holds", "occurredBefore", new Date(8.64e15)],
    ] as const)(
      "refuses a time bound in %s as a request, not as a database failure",
      async (_label, member, bound) => {
        const world = await newWorld();
        const actor = await world.aStaffMember();

        const failure = await failureOf(
          world.store.page(
            pageRequestFor(actor, { [member]: bound }),
            "sent-or-owned",
          ),
        );

        expect(failure.failure).toBe("invalid-record");
      },
    );

    it("accepts the first instant of year 1 and the last millisecond of year 9999 as a window", async () => {
      const world = await newWorld();
      const actor = await world.aStaffMember();
      const id = await plant(world, actor, new Date(FIRST_INSTANT));

      const page = await world.store.page(
        pageRequestFor(actor, {
          occurredFrom: new Date("0001-01-01T00:00:00.000Z"),
          occurredBefore: new Date("9999-12-31T23:59:59.999Z"),
        }),
        "sent-or-owned",
      );

      expect(page.events.map((event) => event.id)).toEqual([id]);
    });

    it.each([
      ["page 0", { page: 0 }],
      ["a fractional page", { page: 2.5 }],
      ["a page beyond the bound", { page: MAX_STAFF_AUDIT_PAGE + 1 }],
      ["an actor id of the wrong shape", { actorAccountId: "someone" }],
      ["an action outside the table's shape", { action: "Note Added" }],
    ] satisfies readonly (readonly [string, Partial<StaffAuditPageRequest>])[])(
      "refuses %s",
      async (_label, overrides) => {
        const world = await newWorld();
        const actor = await world.aStaffMember();

        const failure = await failureOf(
          world.store.page(pageRequestFor(actor, overrides), "sent-or-owned"),
        );

        expect(failure.failure).toBe("invalid-record");
      },
    );
  });
}

/** One organization's side of a two-organization database: the contract's world, plus what the arm below also needs. */
export interface OrganizationAuditWorld extends AuditWorld {
  /** A preset of the organization with the typed name. Answers its id. */
  aPreset(typedName: string): Promise<string>;
  /** Every audit row the organization holds, read around the store, as stored. */
  everyStoredEvent(): Promise<readonly unknown[]>;
}

const PRESET_NAMED_BY_B = "Preset of B only";

/** An action of the table's shape that no other test writes, so a page filtered by it holds this test's rows alone. */
function aUniqueAction(): string {
  return `iso-${nanoid()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "x")
    .slice(0, 12)}`;
}

/**
 * The two-organization arm of the contract (M18 W5 plan, F-1.5 and F-8): one database, two organizations, each with its
 * own store. Every case plants B's rows first, in every table the store's statements touch (events, accounts, sessions,
 * kitchens, presets), and reads B's rows back around the store afterwards. The audit insert has no `on conflict`, so
 * F-8 holds by the absence of a conflict target: an A write cannot touch a row of B's.
 */
export function describeStaffAuditStoreTwoOrganizationContract(
  suiteName: string,
  newWorlds: () => Promise<{
    readonly a: OrganizationAuditWorld;
    readonly b: OrganizationAuditWorld;
  }>,
): void {
  describe(`${suiteName}: two organizations`, () => {
    it("lists and counts the events of its own organization only", async () => {
      const { a, b } = await newWorlds();
      const action = aUniqueAction();
      const memberA = await a.aStaffMember();
      const memberB = await b.aStaffMember();
      const idsOfA = [
        await a.plantEvent({
          occurredAt: new Date(FIRST_INSTANT),
          actorAccountId: memberA.accountId,
          action,
        }),
        await a.plantEvent({
          occurredAt: new Date(FIRST_INSTANT + 1),
          actorAccountId: memberA.accountId,
          action,
        }),
      ];
      for (let offset = 0; offset < 3; offset += 1) {
        await b.plantEvent({
          occurredAt: new Date(FIRST_INSTANT + offset),
          actorAccountId: memberB.accountId,
          action,
        });
      }
      expect(await b.everyStoredEvent()).not.toHaveLength(0);

      const pageOfA = await a.store.page(
        pageRequestFor(memberA, { actorAccountId: null, action }),
        "sent-or-owned",
      );
      const pageOfB = await b.store.page(
        pageRequestFor(memberB, { actorAccountId: null, action }),
        "sent-or-owned",
      );

      expect(pageOfA.total).toBe(2);
      expect(pageOfA.events.map(({ id }) => id).sort()).toEqual(
        [...idsOfA].sort(),
      );
      expect(pageOfB.total).toBe(3);
    });

    it("resolves the accounts, kitchen and preset an event names only in its own organization", async () => {
      const { a, b } = await newWorlds();
      const action = "preset-hidden";
      const memberA = await a.aStaffMember();
      const clientOfB = await b.aClient();
      const kitchenOfB = await b.aKitchen({
        client: clientOfB,
        name: "Kitchen of B",
      });
      const presetOfB = await b.aPreset(PRESET_NAMED_BY_B);
      const ownKitchen = await a.aKitchen({
        client: null,
        name: "Kitchen of A",
      });
      const ownPreset = await a.aPreset("Preset of A");
      const named = await a.plantEvent({
        occurredAt: new Date(FIRST_INSTANT),
        actorAccountId: memberA.accountId,
        action,
        designId: kitchenOfB.designId,
        subjectAccountId: clientOfB.accountId,
        detail: { presetId: presetOfB },
      });
      const own = await a.plantEvent({
        occurredAt: new Date(FIRST_INSTANT + 1),
        actorAccountId: memberA.accountId,
        action,
        designId: ownKitchen.designId,
        detail: { presetId: ownPreset },
      });

      const page = await a.store.page(pageRequestFor(memberA), "sent-or-owned");

      const byId = new Map(page.events.map((event) => [event.id, event]));
      expect(byId.get(named)).toMatchObject({
        actor: { id: memberA.accountId, email: memberA.email },
        subject: { id: clientOfB.accountId, email: null, name: null },
        design: { id: kitchenOfB.designId, name: null, client: null },
        preset: { id: presetOfB, name: null, nameFacts: null },
      });
      expect(byId.get(own)).toMatchObject({
        design: { id: ownKitchen.designId, name: "Kitchen of A" },
        preset: { id: ownPreset, name: "Preset of A" },
      });
      expect(JSON.stringify(page)).not.toContain(clientOfB.email);
      expect(JSON.stringify(page)).not.toContain(PRESET_NAMED_BY_B);
    });

    it("records a row of its own organization and leaves every row of the other byte-identical", async () => {
      const { a, b } = await newWorlds();
      const memberA = await a.aStaffMember();
      const memberB = await b.aStaffMember();
      await b.plantEvent({
        occurredAt: new Date(FIRST_INSTANT),
        actorAccountId: memberB.accountId,
        action: "kitchen-opened",
      });
      const rowsOfBBefore = JSON.stringify(await b.everyStoredEvent());
      const rowsOfABefore = (await a.everyStoredEvent()).length;
      expect(JSON.parse(rowsOfBBefore) as unknown[]).not.toHaveLength(0);

      await a.store.record({
        sessionTokenHash: memberA.sessionTokenHash,
        idleLifetimeSeconds: memberA.idleLifetimeSeconds,
        entry: entryOf("kitchen-opened"),
        designId: nanoid(),
        subjectAccountId: null,
      });

      expect(await a.everyStoredEvent()).toHaveLength(rowsOfABefore + 1);
      expect(await a.storedEventsOf(memberA.accountId)).toHaveLength(1);
      expect(JSON.stringify(await b.everyStoredEvent())).toBe(rowsOfBBefore);
    });

    it("does not take a session of the other organization as live, and writes nothing in either", async () => {
      const { a, b } = await newWorlds();
      const memberB = await b.aStaffMember();
      await a.aStaffMember();
      const rowsOfABefore = JSON.stringify(await a.everyStoredEvent());
      const rowsOfBBefore = JSON.stringify(await b.everyStoredEvent());

      const failure = await failureOf(
        a.store.record({
          sessionTokenHash: memberB.sessionTokenHash,
          idleLifetimeSeconds: memberB.idleLifetimeSeconds,
          entry: entryOf("kitchen-opened"),
          designId: nanoid(),
          subjectAccountId: null,
        }),
      );

      expect(failure.failure).toBe("not-recorded");
      expect(JSON.stringify(await a.everyStoredEvent())).toBe(rowsOfABefore);
      expect(JSON.stringify(await b.everyStoredEvent())).toBe(rowsOfBBefore);
    });
  });
}

async function plant(
  world: AuditWorld,
  actor: StaffMember,
  occurredAt: Date,
  id?: string,
  action = "kitchen-opened",
  designId: string | null = null,
): Promise<string> {
  return world.plantEvent({
    occurredAt,
    actorAccountId: actor.accountId,
    action,
    designId,
    ...(id === undefined ? {} : { id }),
  });
}

/** The readings of the rows named, in the page's order. */
function rowReadings(
  events: readonly StaffAuditPageRow[],
  ids: readonly string[],
) {
  return events
    .filter(({ id }) => ids.includes(id))
    .map(({ reading }) => reading);
}
