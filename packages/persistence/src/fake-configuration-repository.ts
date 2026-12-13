import type {
  ConfigurationRepository,
  Design,
  DesignId,
} from "@lemnaria/configurator-domain";
import { DesignNotFoundError } from "@lemnaria/configurator-domain";

import { generateDesignId } from "./generate-design-id.js";
import type { OrganizationId } from "./organization-directory.js";

/** The instants the client closed a design at, named as `FakeAccountKitchenStore`'s `hiddenAt` / `deletedAt` are, so a
 *  test can hand one store's `held(id)` marks to the other. Either one closes the design. */
export interface ClientMarks {
  readonly hiddenAt?: Date;
  readonly deletedAt?: Date;
}

/** A `designs` row as the owner credential reads it: the organization that stamped it beside the document and marks. */
export interface RawDesignRow {
  readonly organizationId: OrganizationId;
  readonly design: Design;
  readonly marks: ClientMarks;
}

/** `designs`: one row per global design id, whichever organization holds it. Repositories over one instance share one
 *  database. */
export class FakeConfigurationTables {
  readonly rowsById = new Map<DesignId, RawDesignRow>();

  /** Test reading, as the owner credential could read it: the row under `id`, whichever organization holds it. */
  rawRow(id: DesignId): RawDesignRow | undefined {
    const row = this.rowsById.get(id);
    return row === undefined ? undefined : { ...row, marks: { ...row.marks } };
  }
}

/**
 * In-memory `ConfigurationRepository` for one organization, used by this package's own tests and by any test that
 * needs a real repository contract without a live Neon connection. A design another organization holds is an unknown id
 * to it: `load`, `save` and `markByClient` refuse it with the error an unknown id gets, and leave that row as it was.
 */
export class FakeConfigurationRepository implements ConfigurationRepository {
  readonly organizationId: OrganizationId;
  readonly tables: FakeConfigurationTables;

  /** Pass another repository's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeConfigurationTables = new FakeConfigurationTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  /**
   * Test setup: records that the client hid or deleted the design (ADR 0172 D9, plan S4). From then on `save` and
   * `load` refuse it with the error an unknown id gets, as the Neon gate answers one `none` or one refusal for both.
   * Marks only a design this organization already holds, so a mark cannot make an unknown id look known.
   */
  markByClient(id: DesignId, marks: ClientMarks): void {
    const held = this.ownRow(id);
    if (held === undefined) throw new DesignNotFoundError(id);
    this.tables.rowsById.set(id, { ...held, marks });
  }

  save(id: DesignId | null, design: Design): Promise<DesignId> {
    // Saving to an id that was never minted is an error, not a silent insert — it means a stale or
    // tampered identifier, and treating it as a create would resurrect a deleted design under an
    // id the caller does not own. Mirrors `NeonConfigurationRepository`. A design the client hid or
    // deleted, or another organization holds, is the same error, so its refusal tells no one it exists.
    if (id !== null && !this.isOpenToClient(id)) {
      return Promise.reject(new DesignNotFoundError(id));
    }

    const resolvedId = id ?? generateDesignId();
    const marks = id === null ? {} : (this.ownRow(id)?.marks ?? {});
    this.tables.rowsById.set(resolvedId, {
      organizationId: this.organizationId,
      design,
      marks,
    });
    return Promise.resolve(resolvedId);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see save() above.
  async load(id: DesignId): Promise<Design> {
    const held = this.ownRow(id);
    if (held === undefined || !this.isOpenToClient(id)) {
      throw new DesignNotFoundError(id);
    }
    return held.design;
  }

  private ownRow(id: DesignId): RawDesignRow | undefined {
    const held = this.tables.rowsById.get(id);
    return held?.organizationId === this.organizationId ? held : undefined;
  }

  private isOpenToClient(id: DesignId): boolean {
    const held = this.ownRow(id);
    if (held === undefined) return false;
    const { hiddenAt, deletedAt } = held.marks;
    return hiddenAt === undefined && deletedAt === undefined;
  }
}
