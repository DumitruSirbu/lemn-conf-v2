import type { DesignId } from "@lemnaria/configurator-domain";

import { requireAccountIdShape } from "./account-id-shape.js";
import type {
  DesignClaimRepository,
  VisitorDesignsClaim,
} from "./neon-configuration-repository.js";
import type { OrganizationId } from "./organization-directory.js";
import { requireSha256Digest } from "./sha256-digest.js";

/** A design row as far as claiming sees it. `accountId` is `undefined` for a design no account holds. */
export interface HeldClaimableDesign {
  readonly id: DesignId;
  readonly visitorHash: string;
  accountId: string | undefined;
}

/** A `designs` row as the owner credential reads it: the organization that stamped it beside what claiming sees. */
export interface RawClaimableDesign extends HeldClaimableDesign {
  readonly organizationId: OrganizationId;
}

/** `designs`: one row per global design id, whichever organization holds it. Repositories over one instance share one
 *  database. */
export class FakeDesignClaimTables {
  readonly rowsById = new Map<DesignId, RawClaimableDesign>();

  /** Test reading, as the owner credential could read it: the row under `id`, whichever organization holds it. */
  rawRow(id: DesignId): RawClaimableDesign | undefined {
    const row = this.rowsById.get(id);
    return row === undefined ? undefined : { ...row };
  }
}

/**
 * In-memory `DesignClaimRepository` with the Neon one's contract, for one organization: a claim sets the account on
 * this organization's unclaimed designs of the visitor and on nothing else, and a design with an account is never
 * touched. A visitor hash and an account id are not keys, so another organization's design may carry the same ones and
 * is neither counted nor claimed. `FakeConfigurationRepository` holds no visitor or account, so claiming has this fake
 * of its own; a test seeds the rows it needs with `seed`.
 */
export class FakeDesignClaimRepository implements DesignClaimRepository {
  readonly organizationId: OrganizationId;
  readonly tables: FakeDesignClaimTables;

  /** Pass another repository's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    tables: FakeDesignClaimTables = new FakeDesignClaimTables(),
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
  }

  /** Test setup: a design of this organization the visitor holds, claimed by `accountId` when one is given. An id
   *  another organization holds is refused, as the table's key is. */
  seed(design: {
    id: DesignId;
    visitorHash: string;
    accountId?: string | undefined;
  }): void {
    const held = this.tables.rowsById.get(design.id);
    if (held !== undefined && held.organizationId !== this.organizationId) {
      throw new Error("Another organization holds a design under that id.");
    }
    this.tables.rowsById.set(design.id, {
      organizationId: this.organizationId,
      id: design.id,
      visitorHash: design.visitorHash,
      accountId: design.accountId,
    });
  }

  /** The account a design of this organization is held by, or `undefined` for an unclaimed or unknown design, or one
   *  another organization holds. */
  accountOf(id: DesignId): string | undefined {
    return this.ownRows().find((design) => design.id === id)?.accountId;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- the contract is asynchronous; the fake is not.
  async countClaimable(visitorHash: string): Promise<number> {
    requireSha256Digest(visitorHash, "visitor hash", "count claimable designs");
    return this.unclaimedOf(visitorHash).length;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see countClaimable.
  async claimVisitorDesigns({
    visitorHash,
    accountId,
  }: VisitorDesignsClaim): Promise<readonly DesignId[]> {
    requireSha256Digest(visitorHash, "visitor hash", "claim designs");
    requireAccountIdShape(accountId, "claim designs");
    const claimed = this.unclaimedOf(visitorHash);
    for (const design of claimed) design.accountId = accountId;
    return claimed.map((design) => design.id);
  }

  private ownRows(): RawClaimableDesign[] {
    return [...this.tables.rowsById.values()].filter(
      ({ organizationId }) => organizationId === this.organizationId,
    );
  }

  private unclaimedOf(visitorHash: string): RawClaimableDesign[] {
    return this.ownRows().filter(
      (design) =>
        design.visitorHash === visitorHash && design.accountId === undefined,
    );
  }
}
