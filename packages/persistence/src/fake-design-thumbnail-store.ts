import type { DesignThumbnailType } from "@lemnaria/configurator-domain";

import { isMintedId } from "./dashboard-store-shapes.js";
import type { DesignRevision } from "./design-revision.js";
import type { OrganizationId } from "./organization-directory.js";
import {
  isWellFormedCredential,
  requireStorableThumbnail,
} from "./design-thumbnail-store.js";
import type {
  DesignThumbnailStore,
  OwnThumbnailLookup,
  OwnThumbnailRequest,
  ThumbnailStoreOutcome,
  ThumbnailToStore,
} from "./design-thumbnail-store.js";

/** A `designs` row as far as a picture's write and read see it. */
export interface SeededThumbnailDesign {
  readonly id: string;
  /** The design's current revision. Defaults to `"1"`, as a minted design starts. */
  readonly revision?: DesignRevision | undefined;
  /** Absent for a design no account has claimed. */
  readonly accountId?: string | undefined;
  /** The hash the write-token arm compares. Absent for a row with no token. */
  readonly writeTokenHash?: string | undefined;
  readonly isHidden?: boolean | undefined;
  readonly isDeleted?: boolean | undefined;
}

export interface HeldThumbnail {
  readonly revision: DesignRevision;
  readonly image: Uint8Array;
  readonly type: DesignThumbnailType;
}

export interface HeldDesign {
  readonly organizationId: OrganizationId;
  revision: DesignRevision;
  readonly accountId: string | undefined;
  readonly writeTokenHash: string | undefined;
  isHidden: boolean;
  isDeleted: boolean;
}

/** A `design_thumbnails` row as the owner credential reads it. */
export interface RawThumbnailRow extends HeldThumbnail {
  readonly organizationId: OrganizationId;
  /** A logical clock advanced by every write: two reads are equal exactly when nothing wrote the row between them. */
  readonly capturedAt: number;
}

/** `designs` and `design_thumbnails`, one row per global `design_id`: stores over one instance share one database. */
export class FakeDesignThumbnailTables {
  readonly designs = new Map<string, HeldDesign>();
  readonly thumbnails = new Map<string, RawThumbnailRow>();
  private clock = 0;

  tick(): number {
    this.clock += 1;
    return this.clock;
  }

  /** Test reading, as the owner credential could read it: the row under `designId`, whichever organization holds it. */
  rawRow(designId: string): RawThumbnailRow | undefined {
    const row = this.thumbnails.get(designId);
    return row === undefined
      ? undefined
      : { ...row, image: Uint8Array.from(row.image) };
  }
}

/**
 * In-memory `DesignThumbnailStore` with `NeonDesignThumbnailStore`'s contract, for one organization. Each method
 * finishes before the next starts, so it cannot stand for a write racing a delete.
 */
export class FakeDesignThumbnailStore implements DesignThumbnailStore {
  readonly organizationId: OrganizationId;
  readonly tables: FakeDesignThumbnailTables;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeDesignThumbnailTables = new FakeDesignThumbnailTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  /** Test setup: plants a design of this organization; an id another organization holds is refused, as the key is. */
  seedDesign(design: SeededThumbnailDesign): void {
    const held = this.tables.designs.get(design.id);
    if (held !== undefined && held.organizationId !== this.organizationId) {
      throw new Error("Another organization holds a design under that id.");
    }
    this.tables.designs.set(design.id, {
      organizationId: this.organizationId,
      revision: design.revision ?? "1",
      accountId: design.accountId,
      writeTokenHash: design.writeTokenHash,
      isHidden: design.isHidden ?? false,
      isDeleted: design.isDeleted ?? false,
    });
  }

  /** Test setup: a save moved the design to this revision. */
  setRevision(designId: string, revision: DesignRevision): void {
    this.designOf(designId).revision = revision;
  }

  /** Test setup: the client hid or deleted the design. */
  mark(
    designId: string,
    marks: { isHidden?: boolean | undefined; isDeleted?: boolean | undefined },
  ) {
    const design = this.designOf(designId);
    design.isHidden = marks.isHidden ?? design.isHidden;
    design.isDeleted = marks.isDeleted ?? design.isDeleted;
  }

  /** Test setup: a row naming this organization, written around the store as the owner credential could. */
  plant(designId: string, thumbnail: HeldThumbnail): void {
    this.tables.thumbnails.set(designId, {
      ...copyOf(thumbnail),
      organizationId: this.organizationId,
      capturedAt: this.tables.tick(),
    });
  }

  /** Test reading: this organization's row as held, whatever the design's marks. */
  held(designId: string): HeldThumbnail | undefined {
    const thumbnail = this.ownThumbnail(designId);
    return thumbnail === undefined ? undefined : copyOf(thumbnail);
  }

  /** What the client's delete does in one step: marks the design deleted and removes its picture. `mark` keeps it. */
  deleteFor(designId: string): void {
    const design = this.ownDesign(designId);
    // markDeleted may run on a kitchen this fake was never seeded with, so an unknown id is not an error here.
    if (design !== undefined) design.isDeleted = true;
    if (this.ownThumbnail(designId) !== undefined) {
      this.tables.thumbnails.delete(designId);
    }
  }

  storeThumbnail(thumbnail: ThumbnailToStore): Promise<ThumbnailStoreOutcome> {
    return settle(() => this.store(thumbnail));
  }

  loadOwnThumbnail(request: OwnThumbnailRequest): Promise<OwnThumbnailLookup> {
    return settle(() => this.loadOwn(request));
  }

  private store(thumbnail: ThumbnailToStore): ThumbnailStoreOutcome {
    requireStorableThumbnail(thumbnail);
    const { designId, credential } = thumbnail;
    if (!isMintedId(designId) || !isWellFormedCredential(credential)) {
      return NONE;
    }
    const design = this.authorisedDesign(designId, credential);
    if (design === undefined) return NONE;
    if (design.revision !== thumbnail.revision) return { kind: "stale" };
    this.replaceIfNewer(designId, thumbnail);
    return { kind: "stored" };
  }

  private authorisedDesign(
    designId: string,
    credential: ThumbnailToStore["credential"],
  ): HeldDesign | undefined {
    const design = this.ownDesign(designId);
    if (design?.accountId === undefined) return undefined;
    if (isMarkedAway(design)) return undefined;
    return matchesCredential(design, credential) ? design : undefined;
  }

  private replaceIfNewer(designId: string, thumbnail: ThumbnailToStore): void {
    const own = this.ownThumbnail(designId);
    const isReplaceable =
      this.tables.thumbnails.get(designId) === undefined ||
      (own !== undefined &&
        isGreaterRevision(thumbnail.revision, own.revision));
    if (!isReplaceable) return;
    this.tables.thumbnails.set(designId, {
      ...copyOf({
        revision: thumbnail.revision,
        image: thumbnail.image,
        type: thumbnail.type,
      }),
      organizationId: this.organizationId,
      capturedAt: this.tables.tick(),
    });
  }

  private loadOwn({
    accountId,
    designId,
  }: OwnThumbnailRequest): OwnThumbnailLookup {
    if (!isMintedId(accountId) || !isMintedId(designId)) return NONE;
    const design = this.ownDesign(designId);
    const thumbnail = this.ownThumbnail(designId);
    const isOwnAndListed =
      design?.accountId === accountId && !isMarkedAway(design);
    if (thumbnail === undefined || !isOwnAndListed) return NONE;
    return { kind: "found", ...copyOf(thumbnail) };
  }

  private ownThumbnail(designId: string): RawThumbnailRow | undefined {
    const thumbnail = this.tables.thumbnails.get(designId);
    return thumbnail?.organizationId === this.organizationId
      ? thumbnail
      : undefined;
  }

  private ownDesign(designId: string): HeldDesign | undefined {
    const design = this.tables.designs.get(designId);
    return design?.organizationId === this.organizationId ? design : undefined;
  }

  private designOf(designId: string): HeldDesign {
    const design = this.ownDesign(designId);
    if (design === undefined) {
      throw new Error("The test seeded no design under that id.");
    }
    return design;
  }
}

const NONE = Object.freeze({ kind: "none" } as const);

function isMarkedAway(design: HeldDesign): boolean {
  return design.isHidden || design.isDeleted;
}

function matchesCredential(
  design: HeldDesign,
  credential: ThumbnailToStore["credential"],
): boolean {
  switch (credential.kind) {
    case "write-token":
      return design.writeTokenHash === credential.hash;
    case "account":
      return design.accountId === credential.accountId;
    default:
      return false;
  }
}

function copyOf(thumbnail: HeldThumbnail): HeldThumbnail {
  return {
    revision: thumbnail.revision,
    type: thumbnail.type,
    image: Uint8Array.from(thumbnail.image),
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

/** A revision is a digit run with no leading zero, so the longer one is greater and equal lengths compare as text. */
function isGreaterRevision(
  revision: DesignRevision,
  than: DesignRevision,
): boolean {
  if (revision.length !== than.length) return revision.length > than.length;
  return revision > than;
}
