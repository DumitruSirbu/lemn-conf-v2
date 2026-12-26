import type { Design, DesignId } from "@lemnaria/configurator-domain";
import {
  DesignWriteConflictError,
  DesignWriteForbiddenError,
} from "@lemnaria/persistence";
import type {
  AuthorizedSave,
  EditableDesignLookup,
  LoadEditableOutcome,
  OrganizationId,
  SaveCredential,
  SaveOutcome,
} from "@lemnaria/persistence";

import { sha256Hex } from "@/lib/server/sha256-hex";

/**
 * A `designs` table for the save route's tests, with the two reads of the real repository that matter to a save: the
 * `loadEditable` read and `saveAuthorized`. The package has no in-memory repository for these two (its fake holds
 * neither a credential nor a revision), so this one reproduces the real statements' predicates, as
 * `configuration-statements.ts` writes them:
 *
 * - a row is readable and writable only by the organization that holds it: every statement names the executor's
 *   organization, so another organization's row is an unknown id;
 * - a row is readable and writable under a credential iff the token arm's hash equals the row's hash (a row with none
 *   matches nobody), or the account arm's id equals the row's own `account_id` (an unclaimed row matches nobody), and
 *   the design is neither hidden nor deleted by the client;
 * - `saveAuthorized` writes only when the expected revision is the row's, then adds one; a caller the predicate
 *   matched with another revision is a conflict, and every other caller is the one refusal.
 */

interface Row {
  organizationId: OrganizationId;
  design: Design;
  revision: number;
  writeTokenHash: string | undefined;
  accountId: string | undefined;
  hiddenAt: Date | undefined;
  deletedAt: Date | undefined;
  sentAt: Date | undefined;
}

export interface SeededRow {
  readonly id: DesignId;
  /** The organization that holds the row. */
  readonly organizationId: OrganizationId;
  readonly design: Design;
  /** The raw token whose hash the row holds; the cookie a browser carries is `cookieOf(id, token)`. */
  readonly writeToken?: string;
  readonly accountId?: string;
  readonly hiddenAt?: Date;
  readonly deletedAt?: Date;
  readonly sentAt?: Date;
}

/** The `name=value` pair a browser holding the design's write token sends back. */
export function writeTokenCookieOf(id: DesignId, token: string): string {
  return `lemnaria_write_token_${id}=${token}`;
}

export class AuthorizedDesignStore {
  private readonly rows = new Map<DesignId, Row>();
  /** What the route asked of the repository, in order: `loadEditable` and `saveAuthorized`. */
  readonly calls: string[] = [];
  /** Runs inside `saveAuthorized` before its predicate: a test lets another writer win the row here. */
  beforeWrite: ((id: DesignId) => void) | undefined;
  /** Set, it makes `loadEditable` fail with this error. */
  loadFailure: Error | undefined;

  seed(row: SeededRow): void {
    this.rows.set(row.id, {
      organizationId: row.organizationId,
      design: row.design,
      revision: 1,
      writeTokenHash:
        row.writeToken === undefined ? undefined : sha256Hex(row.writeToken),
      accountId: row.accountId,
      hiddenAt: row.hiddenAt,
      deletedAt: row.deletedAt,
      sentAt: row.sentAt,
    });
  }

  /** What a concurrent writer does: replaces the document and adds one to the revision. */
  writeConcurrently(id: DesignId, design: Design): void {
    const row = this.rowOf(id);
    this.rows.set(id, { ...row, design, revision: row.revision + 1 });
  }

  storedDesign(id: DesignId): Design {
    return this.rowOf(id).design;
  }

  revisionOf(id: DesignId): string {
    return String(this.rowOf(id).revision);
  }

  count(call: "loadEditable" | "saveAuthorized"): number {
    return this.calls.filter((made) => made === call).length;
  }

  /** The module a test hands `vi.mock("@/lib/server/repository", …)`: both getters are scoped by the organization asked. */
  repositoryModule() {
    return {
      getRepository: (organization: OrganizationId) => ({
        saveAuthorized: (save: AuthorizedSave) =>
          this.saveAuthorized(organization, save),
      }),
      getEditableDesignRepository: (organization: OrganizationId) => ({
        loadEditable: (lookup: EditableDesignLookup) =>
          this.loadEditable(organization, lookup),
      }),
    };
  }

  private loadEditable(
    organization: OrganizationId,
    { id, credential }: EditableDesignLookup,
  ): Promise<LoadEditableOutcome> {
    this.calls.push("loadEditable");
    if (this.loadFailure !== undefined) return Promise.reject(this.loadFailure);
    const row = this.authorisedRow(organization, id, credential);
    if (row === undefined) return Promise.resolve({ kind: "none" });
    return Promise.resolve({
      kind: "found",
      design: structuredClone(row.design),
      revision: String(row.revision),
      isSent: row.sentAt !== undefined,
    });
  }

  private saveAuthorized(
    organization: OrganizationId,
    save: AuthorizedSave,
  ): Promise<SaveOutcome> {
    this.calls.push("saveAuthorized");
    this.beforeWrite?.(save.id);
    const row = this.authorisedRow(organization, save.id, save.credential);
    if (row === undefined) {
      return Promise.reject(new DesignWriteForbiddenError(save.id));
    }
    if (String(row.revision) !== save.expectedRevision) {
      return Promise.reject(new DesignWriteConflictError(save.id));
    }
    row.design = structuredClone(save.design);
    row.revision += 1;
    return Promise.resolve({
      id: save.id,
      revision: String(row.revision),
      ownsVisitor: false,
    });
  }

  private authorisedRow(
    organization: OrganizationId,
    id: DesignId,
    credential: SaveCredential,
  ): Row | undefined {
    const row = this.rows.get(id);
    if (row === undefined || row.organizationId !== organization) {
      return undefined;
    }
    if (row.hiddenAt !== undefined || row.deletedAt !== undefined) {
      return undefined;
    }
    return isCredentialOf(row, credential) ? row : undefined;
  }

  private rowOf(id: DesignId): Row {
    const row = this.rows.get(id);
    if (row === undefined) throw new Error(`No seeded design ${id}`);
    return row;
  }
}

function isCredentialOf(row: Row, credential: SaveCredential): boolean {
  if (credential.kind === "write-token") {
    return (
      row.writeTokenHash !== undefined && row.writeTokenHash === credential.hash
    );
  }
  return row.accountId !== undefined && row.accountId === credential.accountId;
}
