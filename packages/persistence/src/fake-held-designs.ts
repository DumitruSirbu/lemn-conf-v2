import { isBuiltInAccessoryId } from "@lemnaria/configurator-domain";
import type { ItemRef } from "@lemnaria/configurator-domain";

import { itemKeyOf } from "./fake-dashboard-support.js";
import type { OrganizationId } from "./organization-directory.js";

/**
 * A saved design as the usage fakes see it: the items it uses at any level, whether its client deleted it, and whether
 * the product can read it (an unreadable one uses nothing, and is counted in `unreadableDesigns` when a probe walks).
 */
export interface HeldDesignUsage {
  readonly designId: string;
  readonly uses: readonly ItemRef[];
  readonly isDeletedByClient: boolean;
  readonly isUnreadable?: boolean;
}

interface StampedDesign {
  readonly organizationId: OrganizationId;
  readonly usage: HeldDesignUsage;
}

/** `designs`, one row per global design id: sets of held designs over one instance share one database. */
export class FakeHeldDesignTables {
  readonly designs = new Map<string, StampedDesign>();
}

/**
 * The saved designs of a fake world for one organization, the table both the usage reader's fake and the price book's
 * publish guard read. They share one table so that a design planted once is counted by each, as the Neon stores count one
 * `designs` table. Each design is stamped with the organization that planted it, and only that organization's designs
 * are counted.
 */
export class FakeHeldDesigns {
  readonly organizationId: OrganizationId;
  private readonly tables: FakeHeldDesignTables;

  /** Pass another set's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeHeldDesignTables = new FakeHeldDesignTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  /** Plants a design of this organization; an id another organization holds is refused, as the table's key is. */
  plant(design: HeldDesignUsage): void {
    const held = this.tables.designs.get(design.designId);
    if (held !== undefined && held.organizationId !== this.organizationId) {
      throw new Error("Another organization holds a design under that id.");
    }
    this.tables.designs.set(design.designId, {
      organizationId: this.organizationId,
      usage: structuredClone(design),
    });
  }

  /** The organization that holds the design, or none when no one does: the stamp, as the owner credential reads it. */
  organizationOf(designId: string): OrganizationId | undefined {
    return this.tables.designs.get(designId)?.organizationId;
  }

  /**
   * How many designs their client has not deleted use the item. A tier or a linked accessory is read from the stored
   * document as written, so a design the product cannot open still counts; any other item is read by opening each
   * design, which leaves out one it cannot. A design that names no tier is not counted for the book's default tier: the
   * default is read from the book in SQL, and a planted design carries only the items it uses.
   */
  countUsing(item: ItemRef): number {
    const key = itemKeyOf(item);
    const isReadAsWritten = isReadFromTheStoredDocument(item);
    return this.designsOfThisOrganization().filter(
      (design) =>
        !design.isDeletedByClient &&
        (isReadAsWritten || design.isUnreadable !== true) &&
        design.uses.some((used) => itemKeyOf(used) === key),
    ).length;
  }

  countUnreadable(): number {
    return this.designsOfThisOrganization().filter(
      (design) => !design.isDeletedByClient && design.isUnreadable === true,
    ).length;
  }

  private designsOfThisOrganization(): HeldDesignUsage[] {
    return [...this.tables.designs.values()]
      .filter(({ organizationId }) => organizationId === this.organizationId)
      .map(({ usage }) => usage);
  }
}

function isReadFromTheStoredDocument(item: ItemRef): boolean {
  if (item.kind === "accessory") return !isBuiltInAccessoryId(item.accessoryId);
  return item.kind === "material" || item.kind === "hardware";
}
