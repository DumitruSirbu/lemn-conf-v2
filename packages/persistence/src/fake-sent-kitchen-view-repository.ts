import { migrateDesign } from "@lemnaria/configurator-domain";

import type { OrganizationId } from "./organization-directory.js";
import {
  SentKitchenViewRepositoryError,
  requireValidSentKitchenView,
} from "./sent-kitchen-view-repository.js";
import type {
  SentKitchenViewLookup,
  SentKitchenViewRecording,
  SentKitchenViewRepository,
  SentKitchenViewToRecord,
} from "./sent-kitchen-view-repository.js";

export interface FakeSentKitchenViewRepositoryOptions {
  /** The database a second organization's repository shares: pass another instance's `tables`. */
  readonly tables?: FakeSentKitchenViewTables;
  /** Whether the contact request a view names is stored for this organization, standing for the table's reference to
   *  it. The fake holds no requests, so by default every one counts as stored; a test wires its contact store here to
   *  see the ordering. */
  readonly isRequestStored?: (clientRequestId: string) => boolean;
}

/** What the fake holds for one link, for a test to read. The Neon repository has no such reading. */
export interface HeldSentKitchenView extends SentKitchenViewToRecord {
  readonly isRevoked: boolean;
}

/** A `contact_submission_views` row as the owner credential reads it: the organization that stamped it beside it. */
export interface RawSentKitchenViewRow extends HeldSentKitchenView {
  readonly organizationId: OrganizationId;
}

/** `contact_submission_views`: one row per global `token_hash`, whichever organization holds it. Repositories over one
 *  instance share one database. */
export class FakeSentKitchenViewTables {
  readonly rowsByTokenHash = new Map<string, RawSentKitchenViewRow>();

  /** Test reading, as the owner credential could read it: the row under `tokenHash`, whichever organization holds it. */
  rawRow(tokenHash: string): RawSentKitchenViewRow | undefined {
    const row = this.rowsByTokenHash.get(tokenHash);
    return row === undefined ? undefined : { ...row };
  }
}

/**
 * In-memory `SentKitchenViewRepository` for tests that need the port's contract without a database, for one
 * organization. It refuses what the shared check refuses, and a request `isRequestStored` denies as the repository error
 * the Neon reference gives; it cannot stand for any other refusal of a server. A token hash is a global key, so a hash
 * another organization holds is `taken` and that row is left as it was, and it opens for its own organization only.
 */
export class FakeSentKitchenViewRepository
  implements SentKitchenViewRepository
{
  readonly organizationId: OrganizationId;
  readonly tables: FakeSentKitchenViewTables;
  private readonly isRequestStored: (clientRequestId: string) => boolean;

  constructor(
    organizationId: OrganizationId,
    {
      tables = new FakeSentKitchenViewTables(),
      isRequestStored = () => true,
    }: FakeSentKitchenViewRepositoryOptions = {},
  ) {
    this.organizationId = organizationId;
    this.tables = tables;
    this.isRequestStored = isRequestStored;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a refusal rejects, as the Neon repository's does.
  async record(
    view: SentKitchenViewToRecord,
  ): Promise<SentKitchenViewRecording> {
    requireValidSentKitchenView(view);
    if (!this.isRequestStored(view.clientRequestId)) {
      throw new SentKitchenViewRepositoryError("record a sent kitchen view");
    }
    const held = this.tables.rowsByTokenHash.get(view.tokenHash);
    if (held !== undefined) {
      return held.organizationId === this.organizationId &&
        held.clientRequestId === view.clientRequestId
        ? "recorded"
        : "taken";
    }
    this.tables.rowsByTokenHash.set(view.tokenHash, {
      organizationId: this.organizationId,
      tokenHash: view.tokenHash,
      clientRequestId: view.clientRequestId,
      schemaVersion: view.schemaVersion,
      document: view.document,
      isRevoked: false,
    });
    return "recorded";
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see record.
  async load(tokenHash: string): Promise<SentKitchenViewLookup> {
    const held = this.ownRow(tokenHash);
    if (held === undefined || held.isRevoked) return { kind: "none" };
    return {
      kind: "found",
      design: migrateDesign(held.schemaVersion, JSON.parse(held.document)),
    };
  }

  /** Test support only, standing for the owner's revocation by hand: the port has no revoke. A row of another
   *  organization is left as it was. */
  revoke(tokenHash: string): void {
    const held = this.ownRow(tokenHash);
    if (held !== undefined) {
      this.tables.rowsByTokenHash.set(tokenHash, { ...held, isRevoked: true });
    }
  }

  /** Copies of this organization's rows, so a test cannot change what the fake holds through what it read. */
  heldViews(): readonly HeldSentKitchenView[] {
    return [...this.tables.rowsByTokenHash.values()]
      .filter(({ organizationId }) => organizationId === this.organizationId)
      .map(heldViewOf);
  }

  private ownRow(tokenHash: string): RawSentKitchenViewRow | undefined {
    const held = this.tables.rowsByTokenHash.get(tokenHash);
    return held?.organizationId === this.organizationId ? held : undefined;
  }
}

function heldViewOf(row: RawSentKitchenViewRow): HeldSentKitchenView {
  return {
    tokenHash: row.tokenHash,
    clientRequestId: row.clientRequestId,
    schemaVersion: row.schemaVersion,
    document: row.document,
    isRevoked: row.isRevoked,
  };
}
