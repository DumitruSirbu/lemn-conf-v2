import type { Design, DesignId } from "@lemnaria/configurator-domain";

import { requireAccountIdShape } from "./account-id-shape.js";
import {
  MAX_EXPORTED_KITCHENS,
  MAX_EXPORTED_NOTE_BYTES,
  MAX_EXPORTED_NOTES_IN_TOTAL,
  MAX_EXPORTED_NOTES_PER_KITCHEN,
  cursorTextOf,
  requireValidKitchenIdsForExport,
  requireValidKitchenName,
  requireValidKitchenPageRequest,
} from "./account-kitchen-store.js";
import type {
  AccountKitchenStore,
  ExportedKitchenNotes,
  ExportedNote,
  KitchenCursor,
  KitchenDeleteOutcome,
  KitchenDuplication,
  KitchenDuplicationOutcome,
  ExportSize,
  KitchenExport,
  KitchenHideOutcome,
  KitchenMark,
  KitchenPage,
  KitchenPageRequest,
  KitchenRename,
  KitchenRenameOutcome,
  ListedKitchen,
  SentMarkStore,
} from "./account-kitchen-store.js";
import { generateDesignId } from "./generate-design-id.js";
import type { OrganizationId } from "./organization-directory.js";

/** A design row as far as "My kitchens" sees it. The marks are the instants the columns hold. */
export interface HeldKitchen {
  readonly id: DesignId;
  readonly organizationId: OrganizationId;
  readonly accountId: string;
  readonly design: Design;
  readonly name: string | undefined;
  readonly updatedAt: Date;
  readonly sentAt: Date | undefined;
  readonly hiddenAt: Date | undefined;
  readonly deletedAt: Date | undefined;
}

export interface FakeAccountKitchenStoreOptions {
  /** Pass another store's `tables` to be a second organization of the same database. */
  readonly tables?: FakeAccountKitchenTables;
  /** The database's clock. A test passes its own to order kitchens or to compare a mark's instant. */
  readonly now?: () => Date;
  /**
   * What `hide` and `markDeleted` do to the design's share links. Share links are a separate port, so a test passes a
   * function that revokes its own; with none, a mark revokes nothing.
   */
  readonly revokeShareLinksOf?: (designId: DesignId, at: Date) => void;
  /**
   * What `markDeleted` does to the design's card thumbnail, in the same step. The thumbnail is a separate port, so a
   * test passes `FakeDesignThumbnailStore.deleteFor`; with none, a delete removes no picture.
   */
  readonly deleteThumbnailOf?: (designId: DesignId) => void;
  /**
   * What `hide` does to the design's card thumbnail: marks it hidden and keeps the picture. A test passes a function
   * that calls `FakeDesignThumbnailStore.mark(designId, { isHidden: true })`; with none, a hide marks nothing there.
   */
  readonly hideThumbnailOf?: (designId: DesignId) => void;
}

/** A row a test plants. Everything but the owner and the document defaults to the unmarked, unnamed, just-now row. */
export interface SeededKitchen {
  readonly id: DesignId;
  readonly accountId: string;
  readonly design: Design;
  readonly name?: string;
  readonly updatedAt?: Date;
  readonly sentAt?: Date;
  readonly hiddenAt?: Date;
  readonly deletedAt?: Date;
}

/** A row of `design_notes` a test plants. The author is held, and never read by a method of the port. */
export interface SeededNote {
  readonly designId: DesignId;
  readonly text: string;
  readonly createdAt: Date;
  /** Breaks a tie in `createdAt`, larger first. Defaults to a fresh id. */
  readonly id?: string;
  /** The staff member who wrote it. Held so a test can prove the export leaves it out. */
  readonly authorAccountId?: string;
}

export interface HeldNote {
  readonly id: string;
  readonly organizationId: OrganizationId;
  readonly designId: DesignId;
  readonly text: string;
  readonly createdAt: Date;
  readonly authorAccountId: string | undefined;
}

/**
 * `designs` and `design_notes`, one row per global design id across every organization, as the tables' keys have it:
 * stores over one instance share one database.
 */
export class FakeAccountKitchenTables {
  readonly kitchensById = new Map<DesignId, HeldKitchen>();
  readonly notes: HeldNote[] = [];
}

/**
 * In-memory `AccountKitchenStore` with `NeonAccountKitchenStore`'s contract, for one organization: the same refusals,
 * the same listed predicate, the same `(updated_at desc, id desc)` order and keyset, and the same one outcome for a
 * missing, foreign (another account's or another organization's), hidden or deleted kitchen. Each method finishes before the next starts, which is the atomicity the Neon
 * store gets from a locked transaction. It cannot stand for a retry after a lost acknowledgement, for the database's
 * microsecond clock (it holds milliseconds), or for the database's text collation: ties on `updated_at` break by
 * code-unit order of `id` here.
 */
export class FakeAccountKitchenStore implements AccountKitchenStore {
  readonly organizationId: OrganizationId;
  readonly tables: FakeAccountKitchenTables;
  private readonly now: () => Date;
  private readonly revokeShareLinksOf: (designId: DesignId, at: Date) => void;
  private readonly deleteThumbnailOf: (designId: DesignId) => void;
  private readonly hideThumbnailOf: (designId: DesignId) => void;

  constructor(
    organizationId: OrganizationId,
    {
      now = () => new Date(),
      tables = new FakeAccountKitchenTables(),
      revokeShareLinksOf,
      deleteThumbnailOf,
      hideThumbnailOf,
    }: FakeAccountKitchenStoreOptions = {},
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
    this.now = now;
    this.revokeShareLinksOf = revokeShareLinksOf ?? (() => undefined);
    this.deleteThumbnailOf = deleteThumbnailOf ?? (() => undefined);
    this.hideThumbnailOf = hideThumbnailOf ?? (() => undefined);
  }

  /**
   * Test setup: plants a row of this organization, replacing any row of it with the same id. A design id is a global
   * key, so an id another organization holds is refused, as the table's primary key refuses it.
   */
  seed(kitchen: SeededKitchen): void {
    const held = this.tables.kitchensById.get(kitchen.id);
    if (held !== undefined && held.organizationId !== this.organizationId) {
      throw new Error("the design id is held by another organization");
    }
    this.tables.kitchensById.set(kitchen.id, {
      id: kitchen.id,
      organizationId: this.organizationId,
      accountId: kitchen.accountId,
      design: structuredClone(kitchen.design),
      name: kitchen.name,
      updatedAt: kitchen.updatedAt ?? this.now(),
      sentAt: kitchen.sentAt,
      hiddenAt: kitchen.hiddenAt,
      deletedAt: kitchen.deletedAt,
    });
  }

  /** Test setup: plants a note of this organization on any design id, owned or not, as a script around the store would. */
  seedNote(note: SeededNote): void {
    this.tables.notes.push({
      id: note.id ?? generateDesignId(),
      organizationId: this.organizationId,
      designId: note.designId,
      text: note.text,
      createdAt: new Date(note.createdAt),
      authorAccountId: note.authorAccountId,
    });
  }

  /** Test reading, as the owner credential could read it: the row under `id`, whichever organization holds it. */
  held(id: DesignId): HeldKitchen | undefined {
    return this.tables.kitchensById.get(id);
  }

  listPage(request: KitchenPageRequest): Promise<KitchenPage> {
    return settle(() => {
      requireValidKitchenPageRequest(request);
      const listed = this.listedNewestFirst(request.accountId);
      const remaining = listed.filter((kitchen) =>
        isAfterCursor(kitchen, request.after),
      );
      const page = remaining.slice(0, request.limit);
      const lastOfPage = page.at(-1);
      return {
        kitchens: page.map(listedKitchenFrom),
        nextCursor:
          remaining.length > request.limit && lastOfPage !== undefined
            ? cursorOf(lastOfPage)
            : null,
        total: listed.length,
        skippedCount: 0,
      };
    });
  }

  countListed(accountId: string): Promise<number> {
    return settle(() => {
      requireAccountIdShape(accountId, "count kitchens");
      return this.listedNewestFirst(accountId).length;
    });
  }

  measureExport(accountId: string): Promise<ExportSize> {
    return settle(() => {
      requireAccountIdShape(accountId, "measure an export");
      return this.exportableOf(accountId).length > MAX_EXPORTED_KITCHENS
        ? { kind: "too-many" }
        : { kind: "within-bound" };
    });
  }

  exportAll(accountId: string): Promise<KitchenExport> {
    return settle(() => {
      requireAccountIdShape(accountId, "export kitchens");
      const owned = this.exportableOf(accountId).sort(newestFirst);
      if (owned.length > MAX_EXPORTED_KITCHENS) return { kind: "too-many" };
      return {
        kind: "exported",
        kitchens: owned.map((kitchen) => ({
          id: kitchen.id,
          name: kitchen.name ?? null,
          updatedAt: new Date(kitchen.updatedAt),
          isSent: kitchen.sentAt !== undefined,
          isHidden: kitchen.hiddenAt !== undefined,
          design: structuredClone(kitchen.design),
        })),
      };
    });
  }

  exportNotes(
    accountId: string,
    designIds: readonly DesignId[],
  ): Promise<ReadonlyMap<DesignId, ExportedKitchenNotes>> {
    return settle(() => {
      requireAccountIdShape(accountId, "export kitchen notes");
      requireValidKitchenIdsForExport(designIds);
      const asked = new Set<string>(designIds);
      const ownedIds = new Set(
        this.exportableOf(accountId)
          .map(({ id }) => id)
          .filter((id) => asked.has(id)),
      );
      return exportedNotesByKitchen(
        this.tables.notes
          .filter(
            (note) =>
              note.organizationId === this.organizationId &&
              ownedIds.has(note.designId),
          )
          .sort(newestNoteFirst),
      );
    });
  }

  rename({
    accountId,
    designId,
    name,
  }: KitchenRename): Promise<KitchenRenameOutcome> {
    return settle(() => {
      requireAccountIdShape(accountId, "rename a kitchen");
      requireValidKitchenName(name, "rename a kitchen");
      const kitchen = this.listedKitchenOf(accountId, designId);
      if (kitchen === undefined) return { kind: "none" };
      this.tables.kitchensById.set(designId, { ...kitchen, name });
      return { kind: "renamed" };
    });
  }

  duplicate({
    accountId,
    designId,
    name,
  }: KitchenDuplication): Promise<KitchenDuplicationOutcome> {
    return settle(() => {
      requireAccountIdShape(accountId, "duplicate a kitchen");
      requireValidKitchenName(name, "duplicate a kitchen");
      const source = this.listedKitchenOf(accountId, designId);
      if (source === undefined) return { kind: "none" };
      const id = generateDesignId();
      this.seed({
        id,
        accountId,
        design: source.design,
        name,
        updatedAt: this.now(),
      });
      return { kind: "duplicated", id };
    });
  }

  hide({ accountId, designId }: KitchenMark): Promise<KitchenHideOutcome> {
    return settle(() => {
      requireAccountIdShape(accountId, "hide a kitchen");
      const kitchen = this.listedKitchenOf(accountId, designId);
      if (kitchen === undefined) return { kind: "none" };
      if (kitchen.sentAt === undefined) return { kind: "not-sent" };
      const at = this.now();
      this.markAndRevoke({ ...kitchen, hiddenAt: at }, at);
      this.hideThumbnailOf(designId);
      return { kind: "hidden" };
    });
  }

  markDeleted({
    accountId,
    designId,
  }: KitchenMark): Promise<KitchenDeleteOutcome> {
    return settle(() => {
      requireAccountIdShape(accountId, "delete a kitchen");
      const kitchen = this.listedKitchenOf(accountId, designId);
      if (kitchen === undefined) return { kind: "none" };
      if (kitchen.sentAt !== undefined) return { kind: "sent" };
      const at = this.now();
      this.markAndRevoke({ ...kitchen, deletedAt: at }, at);
      this.deleteThumbnailOf(designId);
      return { kind: "deleted" };
    });
  }

  /**
   * For `FakeSentMarkStore` only: `NeonSentMarkStore`'s statement, a no-op unless the row is an unsent, listed one of
   * `organizationId`. It runs on this database's rows and this store's clock, whichever organization this store is.
   */
  stampSentIfDraft(organizationId: OrganizationId, designId: DesignId): void {
    const kitchen = this.tables.kitchensById.get(designId);
    if (kitchen?.organizationId !== organizationId) return;
    if (kitchen.sentAt !== undefined || !isListed(kitchen)) return;
    this.tables.kitchensById.set(designId, { ...kitchen, sentAt: this.now() });
  }

  private markAndRevoke(marked: HeldKitchen, at: Date): void {
    this.tables.kitchensById.set(marked.id, marked);
    this.revokeShareLinksOf(marked.id, at);
  }

  private listedKitchenOf(
    accountId: string,
    designId: DesignId,
  ): HeldKitchen | undefined {
    const kitchen = this.tables.kitchensById.get(designId);
    return kitchen?.organizationId === this.organizationId &&
      kitchen.accountId === accountId &&
      isListed(kitchen)
      ? kitchen
      : undefined;
  }

  /** Not deleted; hidden ones are kept. */
  private exportableOf(accountId: string): HeldKitchen[] {
    return this.ownedBy(accountId).filter(
      (kitchen) => kitchen.deletedAt === undefined,
    );
  }

  private listedNewestFirst(accountId: string): HeldKitchen[] {
    return this.ownedBy(accountId).filter(isListed).sort(newestFirst);
  }

  private ownedBy(accountId: string): HeldKitchen[] {
    return [...this.tables.kitchensById.values()].filter(
      (kitchen) =>
        kitchen.organizationId === this.organizationId &&
        kitchen.accountId === accountId,
    );
  }
}

/**
 * In-memory `SentMarkStore` for one organization, over a `FakeAccountKitchenStore`'s database and clock. It marks only
 * a row its own organization holds, as `NeonSentMarkStore`'s statement does.
 */
export class FakeSentMarkStore implements SentMarkStore {
  readonly organizationId: OrganizationId;
  private readonly kitchens: FakeAccountKitchenStore;

  constructor(
    organizationId: OrganizationId,
    kitchens: FakeAccountKitchenStore,
  ) {
    this.organizationId = organizationId;
    this.kitchens = kitchens;
  }

  markSent(designId: DesignId): Promise<void> {
    return settle(() => {
      this.kitchens.stampSentIfDraft(this.organizationId, designId);
    });
  }
}

function isListed({ hiddenAt, deletedAt }: HeldKitchen): boolean {
  return hiddenAt === undefined && deletedAt === undefined;
}

function newestFirst(first: HeldKitchen, second: HeldKitchen): number {
  const byInstant = second.updatedAt.getTime() - first.updatedAt.getTime();
  if (byInstant !== 0) return byInstant;
  return first.id < second.id ? 1 : -1;
}

function newestNoteFirst(first: HeldNote, second: HeldNote): number {
  const byInstant = second.createdAt.getTime() - first.createdAt.getTime();
  if (byInstant !== 0) return byInstant;
  return first.id < second.id ? 1 : -1;
}

/** The newest `MAX_EXPORTED_NOTES_PER_KITCHEN` notes of each kitchen, from notes that are newest first, and the
 *  kitchens that hold more (the Neon statement's `windowed` and `has_more`). */
function newestKitchenNotes(newestFirst: readonly HeldNote[]): {
  readonly kept: readonly HeldNote[];
  readonly kitchensWithMore: ReadonlySet<DesignId>;
} {
  const seen = new Map<DesignId, number>();
  const kitchensWithMore = new Set<DesignId>();
  const kept = newestFirst.filter((note) => {
    const position = (seen.get(note.designId) ?? 0) + 1;
    seen.set(note.designId, position);
    if (position > MAX_EXPORTED_NOTES_PER_KITCHEN) {
      kitchensWithMore.add(note.designId);
    }
    return position <= MAX_EXPORTED_NOTES_PER_KITCHEN;
  });
  return { kept, kitchensWithMore };
}

/**
 * What the Neon statement's last step does: the first notes, newest first over all kitchens, keep their text while
 * they are within `MAX_EXPORTED_NOTES_IN_TOTAL` notes and `MAX_EXPORTED_NOTE_BYTES` of text (a running sum, so the
 * first note over the budget and every older one are withheld). A kitchen is truncated when it holds more than its
 * window or when any of its windowed notes was withheld.
 */
function exportedNotesByKitchen(
  newestFirst: readonly HeldNote[],
): ReadonlyMap<DesignId, ExportedKitchenNotes> {
  const { kept, kitchensWithMore } = newestKitchenNotes(newestFirst);
  const carried = new Map<DesignId, ExportedNote[]>();
  const withheld = new Set<DesignId>();
  let runningBytes = 0;
  kept.forEach((note, rank) => {
    runningBytes += new TextEncoder().encode(note.text).length;
    const held = carried.get(note.designId) ?? [];
    carried.set(note.designId, held);
    if (
      rank < MAX_EXPORTED_NOTES_IN_TOTAL &&
      runningBytes <= MAX_EXPORTED_NOTE_BYTES
    ) {
      held.push({ text: note.text, createdAt: new Date(note.createdAt) });
    } else {
      withheld.add(note.designId);
    }
  });
  return new Map(
    [...carried].map(([designId, notes]) => [
      designId,
      {
        notes,
        isTruncated: kitchensWithMore.has(designId) || withheld.has(designId),
      },
    ]),
  );
}

/** The row comparison `(updated_at, id) < (cursor.updated_at, cursor.id)` of the Neon statement. */
function isAfterCursor(
  kitchen: HeldKitchen,
  after: KitchenCursor | undefined,
): boolean {
  if (after === undefined) return true;
  const instant = cursorTextOf(kitchen.updatedAt);
  return (
    instant < after.updatedAt ||
    (instant === after.updatedAt && kitchen.id < after.id)
  );
}

function cursorOf(kitchen: HeldKitchen): KitchenCursor {
  return { updatedAt: cursorTextOf(kitchen.updatedAt), id: kitchen.id };
}

function listedKitchenFrom(kitchen: HeldKitchen): ListedKitchen {
  return {
    id: kitchen.id,
    name: kitchen.name ?? null,
    updatedAt: new Date(kitchen.updatedAt),
    isSent: kitchen.sentAt !== undefined,
    design: structuredClone(kitchen.design),
  };
}

function settle<Outcome>(compute: () => Outcome): Promise<Outcome> {
  try {
    return Promise.resolve(compute());
  } catch (failure) {
    return Promise.reject(
      failure instanceof Error ? failure : new Error("Unknown failure"),
    );
  }
}
