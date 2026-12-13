import type { Design, DesignId } from "@lemnaria/configurator-domain";
import {
  DesignNotFoundError,
  migrateDesign,
} from "@lemnaria/configurator-domain";

import { requireAccountIdShape } from "./account-id-shape.js";
import {
  claimVisitorDesignsStatement,
  countClaimableStatement,
  loadAuthorizedStatement,
  loadDesignStatement,
  loadEditableByAccountStatement,
  loadEditableByWriteTokenStatement,
  loadOwnedStatement,
  mintStatements,
  resumeStatement,
  saveByAccountStatement,
  saveByWriteTokenStatement,
} from "./configuration-statements.js";
import type { DesignRevision } from "./design-revision.js";
import { generateDesignId } from "./generate-design-id.js";
import type { NeonStatement, ScopedExecutor } from "./scoped-executor.js";
import { requireSha256Digest } from "./sha256-digest.js";

/* Rows are stamped with the domain's `CURRENT_SCHEMA_VERSION` (see `configuration-statements.ts`), never a local copy:
 * it decides which normalisations `migrateDesign` still owes. The read path passes `row.schema_version`, so older
 * stored rows keep loading. */

interface DesignRow {
  schema_version: number;
  document: unknown;
  /** `revision::text`, never the driver's rendering of a `bigint` — see `DesignRevision`. */
  revision: DesignRevision;
}

/** What the editable read selects beyond a plain row: whether the design has ever been sent. */
interface EditableDesignRow extends DesignRow {
  is_sent: boolean;
}

/** What the gated read selects beyond a plain row: whether the accessor's account is the row's owner, from the same row
 *  the read matched. */
interface OwnedDesignRow extends DesignRow {
  is_owned_by_account: boolean;
}

/** The one row the conditional update returns: `revision` is the new one if this write landed, null if it matched
 *  nothing; `owns_visitor` comes from the same snapshot as the update. */
interface ConditionalUpdateRow {
  is_authorised: boolean;
  revision: DesignRevision | null;
  owns_visitor: boolean;
}

/** A write was refused: the credential does not authorise the design, or no such design exists. The two are
 *  deliberately indistinguishable, or the write endpoint becomes an oracle for which design ids exist. */
export class DesignWriteForbiddenError extends Error {
  constructor(id: DesignId) {
    super(`No writable design matched the supplied credential for id "${id}"`);
    this.name = "DesignWriteForbiddenError";
  }
}

/**
 * The credential matched but the expected revision is stale. Reachable only by a caller already authorised, so it
 * is no oracle: a wrong token or a missing design gets `DesignWriteForbiddenError`, whichever it was.
 */
export class DesignWriteConflictError extends Error {
  constructor(id: DesignId) {
    super(
      `The stored design "${id}" has moved past the revision this write expected`,
    );
    this.name = "DesignWriteConflictError";
  }
}

/** A design row's identity and the revision it now stands at, so the next write knows what to expect. */
export interface DesignVersion {
  readonly id: DesignId;
  readonly revision: DesignRevision;
}

/** A stored design and the revision it was read at: a document without its revision cannot be written back safely. */
export interface StoredDesign {
  readonly design: Design;
  readonly revision: DesignRevision;
}

/**
 * What authorises a save (ADR 0019 decision 1, ADR 0172 D9): the design's write token, as the hash the route read, or
 * the id of the account that owns the design. The account's id is the server's own session's and no request member can
 * name one. The two are alternatives, never both: each arm is its own statement, so a caller cannot widen one with the
 * other.
 */
export type SaveCredential =
  | { readonly kind: "write-token"; readonly hash: string }
  | { readonly kind: "account"; readonly accountId: string };

/** One authorised replacement of a stored design, grouped so the credential cannot be swapped with the id at a call site. */
export interface AuthorizedSave {
  readonly id: DesignId;
  readonly design: Design;
  readonly credential: SaveCredential;
  /** The revision the caller read; the write lands only if the row still carries it. */
  readonly expectedRevision: DesignRevision;
  /** The requester's own visitor value, so `saveAuthorized` can say whether the row it wrote is still theirs. */
  readonly requestVisitor: RequestVisitor;
}

/** The requester's visitor value, tagged so "no cookie" differs from "a value that does not match", without a null. */
export type RequestVisitor =
  | { readonly kind: "present"; readonly visitorHash: string }
  | { readonly kind: "absent" };

/** Whether the request's visitor value is the one now stored on the row, answered by the update's own statement.
 *  A caller refreshes the visitor cookie only when `true`: re-emitting a value another tab's mint rotated away
 *  would lock the browser out of its own designs. */
export interface SaveOutcome extends DesignVersion {
  readonly ownsVisitor: boolean;
}

/** What a mint stores. Grouped so the write-token hash and the visitor value cannot be swapped at a call site
 *  (ADR 0114 decision 5). */
export interface MintDesign {
  readonly design: Design;
  readonly writeTokenHash: string;
  readonly visitor: MintVisitor;
  /** The signed-in, verified client account the design belongs to from its first moment (ADR 0172 D8). Absent for a
   *  visitor, and then the statement is exactly the one that came before claiming, so a database that has not yet
   *  applied `0015` still mints for a signed-out visitor. A mint that names an account inserts `account_id` and so
   *  fails on a database without `0015`: apply it in every environment that receives this code. */
  readonly accountId?: string;
}

/**
 * The visitor value a mint stores, and whether the browser's existing rows move to it (ADR 0114 Amendment H1).
 * A tagged union, so no malformed carried value can be supplied and silently ignored.
 */
export type MintVisitor =
  | { readonly kind: "fresh"; readonly visitorHash: string }
  | {
      readonly kind: "rotate";
      readonly visitorHash: string;
      readonly fromVisitorHash: string;
    };

/**
 * The server-side persistence port: an open read and an authorised write (ADR 0019 decision 1). Production reads go
 * through `OwnedDesignRepository.loadOwned`; `load` stays only for this package's live tests. Not the domain's
 * `ConfigurationRepository`: server-side there is no ambient credential, so an unauthorised update must be
 * unrepresentable rather than merely unused.
 */
export interface AuthorizedConfigurationRepository {
  mint(mint: MintDesign): Promise<DesignVersion>;
  saveAuthorized(save: AuthorizedSave): Promise<SaveOutcome>;
  load(id: DesignId): Promise<StoredDesign>;
}

/** Tagged, not `DesignId | null`, so a caller cannot forget to check. A lookup that fails to run is a rejected
 *  promise, never a third member. */
export type VisitorResumeLookup =
  | { readonly kind: "found"; readonly id: DesignId }
  | { readonly kind: "none" };

/**
 * Who is asking to read a design (ADR 0172 D9): the browser's visitor hash, the signed-in client account's id, or
 * both. At least one is present by construction, so a caller that has neither cannot reach the repository. Each value
 * is trusted to be what the server derived (a hash of the visitor cookie, the id of the session's account): a request
 * never names either. An absent member matches no row.
 */
export type DesignAccessor =
  | { readonly visitorHash: string; readonly accountId?: string }
  | { readonly visitorHash?: string; readonly accountId: string };

/**
 * A second, narrower port, not a fourth method on `AuthorizedConfigurationRepository`: it starts from who is asking
 * and learns an id, and folding it in would force every mint/save/load test double to fake a lookup.
 */
export interface VisitorResumeRepository {
  /** The most recently updated design the accessor's visitor or account owns, or none. A malformed value matches no
   *  row: `0005`'s and `0015`'s check constraints admit nothing else. */
  resume(accessor: DesignAccessor): Promise<VisitorResumeLookup>;
}

/** `loadOwned`'s argument, grouped so a caller cannot name the id and forget who is asking (ADR 0114 H2). */
export interface OwnedDesignLookup {
  readonly id: DesignId;
  readonly accessor: DesignAccessor;
}

/** `loadAuthorized`'s argument: the design's id and both credentials' hashes, grouped so none can be swapped for
 *  another at a call site (ADR 0114 decision G4). */
export interface AuthorizedDesignLookup {
  readonly id: DesignId;
  readonly writeTokenHash: string;
  readonly visitorHash: string;
}

/** Tagged like `VisitorResumeLookup`, so a caller cannot forget to check which case it got. A foreign row, a
 *  pre-`0005` row (`visitor_hash is null`, no account) and a missing row are all `"none"`: one outcome of one
 *  statement, so a non-owner cannot observe which it was. */
export type LoadOwnedOutcome =
  | {
      readonly kind: "found";
      readonly design: Design;
      readonly revision: DesignRevision;
      /** Whether the accessor's **account** is the row's owner, as against the row having matched through the visitor
       *  alone. Absent reads as `false`. The one fact a caller may use to say a session may write the design. */
      readonly isOwnedByAccount?: boolean;
    }
  | { readonly kind: "none" };

/**
 * The gated read (ADR 0114 Amendment H2, ADR 0172 D9): a design is readable by the browser whose visitor hash the row
 * carries, or by the account whose id the row carries. `migrateDesign` runs only on `found`, so `InvalidDesignError`
 * is reachable by the design's owner alone.
 */
export interface OwnedDesignRepository {
  loadOwned(lookup: OwnedDesignLookup): Promise<LoadOwnedOutcome>;
}

/** `loadEditable`'s argument, grouped so the credential cannot be swapped with the id at a call site. It is the save's
 *  credential and nothing wider: the token arm carries no visitor, and the account arm names the editing account. */
export interface EditableDesignLookup {
  readonly id: DesignId;
  readonly credential: SaveCredential;
}

/** A wrong credential, a hidden or deleted design, a missing one, and on the account arm a design no account has claimed
 *  are all `"none"`, so no caller can tell which it was. (On the token arm an unclaimed design is the normal found case.) */
export type LoadEditableOutcome =
  | {
      readonly kind: "found";
      readonly design: Design;
      readonly revision: DesignRevision;
      /** Once sent, always sent: editing a sent kitchen clears nothing (ADR 0178 Amendment 2026-11-08, items 1 and 6). */
      readonly isSent: boolean;
    }
  | { readonly kind: "none" };

/** A design is readable here if and only if a `saveAuthorized` with the same credential would be authorised to write it
 *  (ADR 0178 Amendment 2026-11-08, items 1 and 6). */
export interface EditableDesignRepository {
  loadEditable(lookup: EditableDesignLookup): Promise<LoadEditableOutcome>;
}

/** `claimVisitorDesigns`'s argument, grouped so the visitor hash and the account id cannot be swapped at a call site. */
export interface VisitorDesignsClaim {
  readonly visitorHash: string;
  /** From the server's own session and nowhere else: a claim never takes an account id from a request. */
  readonly accountId: string;
}

/**
 * The claim port (ADR 0172 D8), a narrow one of its own like `VisitorResumeRepository`: it starts from a visitor hash
 * and an account, and folding it into the mint/save port would make every test double for that port fake it.
 */
export interface DesignClaimRepository {
  /** How many designs the visitor holds that no account has claimed. Reads, changes nothing. */
  countClaimable(visitorHash: string): Promise<number>;
  /** Gives every unclaimed design of the visitor to the account in one statement and answers the ids it gave. A design
   *  that already has an account is never touched, so of two accounts claiming at once each design goes to one. */
  claimVisitorDesigns(claim: VisitorDesignsClaim): Promise<readonly DesignId[]>;
}

/**
 * A third, narrower read for a route that acts on a design as its author and must have proved both credentials
 * (the preset save): a port of its own for the reason `OwnedDesignRepository` is one, so no existing test double has
 * to fake it.
 */
export interface AuthorizedDesignRepository {
  loadAuthorized(lookup: AuthorizedDesignLookup): Promise<LoadOwnedOutcome>;
}

/** `AuthorizedConfigurationRepository` on Neon Postgres, for the one organization its executor is bound to (ADR 0197
 *  decision 7). Its statements are `configuration-statements.ts`'s, which name that organization on every table they
 *  touch; every call names the repeat policy it is safe under. */
export class NeonConfigurationRepository
  implements
    AuthorizedConfigurationRepository,
    VisitorResumeRepository,
    OwnedDesignRepository,
    DesignClaimRepository,
    AuthorizedDesignRepository,
    EditableDesignRepository
{
  private readonly executor: ScopedExecutor<NeonStatement>;

  constructor(executor: ScopedExecutor<NeonStatement>) {
    this.executor = executor;
  }

  /**
   * Mints a design row holding the SHA-256 hashes of its write token and owning visitor; neither raw value is stored.
   * When `visitor` carries a value the browser already held, its existing rows in this organization move to the fresh
   * one in the same transaction as the insert (ADR 0114 Amendment H1), so a planted value owns nothing after the next
   * mint.
   */
  async mint({
    design,
    writeTokenHash,
    visitor,
    accountId,
  }: MintDesign): Promise<DesignVersion> {
    requireSha256Digest(writeTokenHash, "write-token hash", "mint a design");
    requireVisitorDigests(visitor);
    if (accountId !== undefined)
      requireAccountIdShape(accountId, "mint a design");
    // Generated outside the repeated build and must stay there: a fresh id per repeat would insert a second row when
    // only an acknowledgement was lost.
    const id = generateDesignId();

    const results = await this.executor.queryAll(
      (scope) =>
        mintStatements(scope, {
          id,
          design,
          writeTokenHash,
          visitor,
          accountId,
        }),
      // READ COMMITTED lets a rotation racing another mint see the first one's committed move (ADR 0114 H1).
      { repeat: "any-transient", isolation: "ReadCommitted" },
    );

    // The revision comes from the final `select`, so the migration stays the one place that decides a first revision.
    const selected = (results.at(-1) ?? []) as readonly {
      revision: DesignRevision;
    }[];
    return { id, revision: revisionOfMintedRow(selected, id) };
  }

  /**
   * Replaces a stored design, with authorisation and the expected revision enforced in the update's own predicate,
   * not by a preceding read: read-then-write opens a time-of-check/time-of-use window, and Postgres compares the
   * hash, so there is no application-side comparison to make timing-safe.
   *
   * `returning revision` makes zero matched rows visible: a bare `update` matching nothing reports success. A row
   * with a NULL `write_token_hash` never matches, so it fails closed.
   *
   * Deliberately no `requireSha256Digest`, account-id shape check or `isDesignRevision`, unlike `mint`: a wrong-shaped
   * credential or revision is simply not the right one, and the answer is a refusal, not a crash. The predicate gives
   * that for every shape (`NULL = ''` is NULL), and the revision is compared as text so no caller string can raise a
   * cast error. The account arm's write needs the row's own `account_id`: a session never writes a design that is
   * unclaimed or another account's, and the two are the one refusal. A design in another organization is the same
   * refusal: the statement names this executor's organization on every reference.
   *
   * A design the client hid or deleted (`hidden_by_client_at` / `deleted_by_client_at`, ADR 0172 D9, plan S4) is
   * refused on both arms by the same refusal, because the marks are in all three places the credential is. The marks
   * are checked in the `update` itself, so a hide that commits while a save waits on the row lock wins and the write
   * does not land (READ COMMITTED re-checks the predicate against the committed row). In that one race the `authorised`
   * CTE, which shares the statement's snapshot, still reads the pre-hide row, so the owner is told of a conflict
   * rather than a refusal; only a caller whose credential matched sees it, so it is no oracle.
   */
  async saveAuthorized(save: AuthorizedSave): Promise<SaveOutcome> {
    const outcome = await this.updateIfCurrent(save);
    if (outcome.revision !== null)
      return {
        id: save.id,
        revision: outcome.revision,
        ownsVisitor: outcome.owns_visitor,
      };
    // Order matters: a conflict is reported only to a caller whose credential matched, so the 409 tells no one else
    // that a design exists.
    if (outcome.is_authorised) throw new DesignWriteConflictError(save.id);
    throw new DesignWriteForbiddenError(save.id);
  }

  /**
   * One statement answers both questions from one snapshot: may this caller write the design, and did the write
   * land. Two statements could turn a genuine conflict into a refusal, or the reverse, if the row changed between.
   * The credential picks the statement; both return the same row. It is repeated after a transient failure, and the
   * statement reads `scope.isRetry` to answer a first attempt's own write as success on the repeat only (ADR 0145).
   */
  private async updateIfCurrent(
    save: AuthorizedSave,
  ): Promise<ConditionalUpdateRow> {
    const { credential } = save;
    const rows = await this.executor.queryOne(
      (scope) =>
        credential.kind === "write-token"
          ? saveByWriteTokenStatement(scope, save, credential.hash)
          : saveByAccountStatement(scope, save, credential.accountId),
      { repeat: "any-transient" },
    );

    const outcome = rows[0] as ConditionalUpdateRow | undefined;
    if (!outcome)
      throw new Error(
        "The conditional update returned no row at all, which this statement cannot do — the " +
          "database did not run the query this repository sent.",
      );
    return outcome;
  }

  /**
   * The **ungated** read: any id of this organization, no credential. No production caller reads through it since
   * ADR 0114 Amendment H2; it stays for the live suites, which need an unfiltered read of the raw row, and never reads
   * another organization's.
   */
  async load(id: DesignId): Promise<StoredDesign> {
    const rows = (await this.executor.queryOne(
      (scope) => loadDesignStatement(scope, id),
      {
        repeat: "any-transient",
      },
    )) as unknown as readonly DesignRow[];

    const row = rows[0];
    if (!row) throw new DesignNotFoundError(id);

    return {
      design: migrateDesign(row.schema_version, row.document),
      revision: row.revision,
    };
  }

  /**
   * The gated read (ADR 0114 Amendment H2, ADR 0172 D9): `id` and either credential in one predicate, so a foreign
   * row, a pre-`0005` row and a missing row are one outcome. An absent member is bound as `null`, and `x = null` is
   * never true, so an accessor with only a visitor matches exactly what it did before accounts existed, and one with
   * only an account matches only that account's rows. A visitor-less, account-less row matches neither arm, and a row
   * the client hid or deleted (ADR 0172 D9, plan S4) matches neither arm either: it is the one `"none"`. The owner
   * flag comes from the same row. `migrateDesign` runs only on a match. No `requireSha256Digest`: a malformed value
   * matches no row, because `0005`'s and `0015`'s check constraints admit nothing else.
   */
  async loadOwned({
    id,
    accessor,
  }: OwnedDesignLookup): Promise<LoadOwnedOutcome> {
    const { visitorHash, accountId } = nullableCredentialsOf(accessor);
    const rows = (await this.executor.queryOne(
      (scope) => loadOwnedStatement(scope, { id, visitorHash, accountId }),
      { repeat: "any-transient" },
    )) as unknown as readonly OwnedDesignRow[];

    const row = rows[0];
    if (!row) return { kind: "none" };

    return {
      kind: "found",
      design: migrateDesign(row.schema_version, row.document),
      revision: row.revision,
      isOwnedByAccount: row.is_owned_by_account,
    };
  }

  /**
   * The read that proves authorship: the id, the write token's hash and the visitor's hash in one predicate, compared
   * in SQL as `saveAuthorized` and the share link do, so a wrong token, a foreign visitor, a pre-`0005` row and a
   * missing row are one outcome. A row with a NULL `write_token_hash` or `visitor_hash` never matches. `migrateDesign`
   * runs only on a match. No `requireSha256Digest`: a wrong-shaped credential is simply not the right one. A design
   * the client hid or deleted is `"none"` here as well (plan S4): the preset save is another way into a claimed design.
   */
  async loadAuthorized(
    lookup: AuthorizedDesignLookup,
  ): Promise<LoadOwnedOutcome> {
    const rows = (await this.executor.queryOne(
      (scope) => loadAuthorizedStatement(scope, lookup),
      { repeat: "any-transient" },
    )) as unknown as readonly DesignRow[];

    const row = rows[0];
    if (!row) return { kind: "none" };

    return {
      kind: "found",
      design: migrateDesign(row.schema_version, row.document),
      revision: row.revision,
    };
  }

  /**
   * Authorised exactly as the `authorised` predicate of the save: the token arm names the write-token hash and no
   * visitor, so a browser whose visitor value was rotated away is still found.
   *
   * No shape check, as in the save: a well-formed but wrong credential answers `"none"`. The route validates the id
   * shape first (R5b), because a value Postgres cannot store (a NUL byte) makes the statement raise, and a rejected
   * promise is never a third outcome. `InvalidDesignError` is raised on a match, to the design's editor alone.
   */
  async loadEditable({
    id,
    credential,
  }: EditableDesignLookup): Promise<LoadEditableOutcome> {
    const rows = (await this.executor.queryOne(
      (scope) =>
        credential.kind === "write-token"
          ? loadEditableByWriteTokenStatement(scope, {
              id,
              writeTokenHash: credential.hash,
            })
          : loadEditableByAccountStatement(scope, {
              id,
              accountId: credential.accountId,
            }),
      { repeat: "any-transient" },
    )) as unknown as readonly EditableDesignRow[];

    const row = rows[0];
    if (!row) return { kind: "none" };

    return {
      kind: "found",
      design: migrateDesign(row.schema_version, row.document),
      revision: row.revision,
      isSent: row.is_sent,
    };
  }

  /** One statement; see `resumeStatement` for the order and why each credential is its own candidate. */
  async resume(accessor: DesignAccessor): Promise<VisitorResumeLookup> {
    const { visitorHash, accountId } = nullableCredentialsOf(accessor);
    const rows = (await this.executor.queryOne(
      (scope) => resumeStatement(scope, { visitorHash, accountId }),
      { repeat: "any-transient" },
    )) as unknown as readonly { id: DesignId }[];

    const row = rows[0];
    return row === undefined ? { kind: "none" } : { kind: "found", id: row.id };
  }

  /** A malformed `visitorHash` matches no row, so it counts none; it is still refused here, because the claim beside
   *  it must not guess what a malformed value means. */
  async countClaimable(visitorHash: string): Promise<number> {
    requireSha256Digest(visitorHash, "visitor hash", "count claimable designs");
    const rows = (await this.executor.queryOne(
      (scope) => countClaimableStatement(scope, visitorHash),
      { repeat: "any-transient" },
    )) as unknown as readonly { claimable: number }[];

    return rows[0]?.claimable ?? 0;
  }

  /**
   * One statement, and `account_id is null` is in its predicate: the claim is decided by the row at the instant it is
   * written, not by an earlier read, so a design some account already holds is never changed, and of two accounts
   * racing for one visitor's designs the second finds the first's rows no longer matching (READ COMMITTED re-checks
   * the predicate after waiting on the row lock). It sets `account_id` and nothing else: `visitor_hash`,
   * `write_token_hash`, `revision`, `updated_at` and `document` stay as they were, so the claiming browser works as
   * before (ADR 0172 D8).
   *
   * Never repeated, unlike the reads here: a repeat after a lost acknowledgement would find its own rows claimed
   * already and answer none, which would tell the client nothing was claimed when everything was. The caller answers
   * the failure and the person confirms again, and that second claim takes whatever is left.
   */
  async claimVisitorDesigns(
    claim: VisitorDesignsClaim,
  ): Promise<readonly DesignId[]> {
    requireSha256Digest(claim.visitorHash, "visitor hash", "claim designs");
    requireAccountIdShape(claim.accountId, "claim designs");
    const rows = (await this.executor.queryOne(
      (scope) => claimVisitorDesignsStatement(scope, claim),
      { repeat: "never" },
    )) as unknown as readonly { id: DesignId }[];

    return rows.map((row) => row.id);
  }
}

/** The accessor's two credentials as statement parameters. `null` is safe only here: it reaches no stored column, just
 *  the right side of an `=` comparison, which answers "no" for every row. */
function nullableCredentialsOf(accessor: DesignAccessor): {
  readonly visitorHash: string | null;
  readonly accountId: string | null;
} {
  return {
    visitorHash: accessor.visitorHash ?? null,
    accountId: accessor.accountId ?? null,
  };
}

/** Covers every hash a mint is about to store, whichever `MintVisitor` branch supplied it. */
function requireVisitorDigests(visitor: MintVisitor): void {
  requireSha256Digest(visitor.visitorHash, "visitor hash", "mint a design");
  if (visitor.kind === "rotate")
    requireSha256Digest(
      visitor.fromVisitorHash,
      "visitor hash",
      "mint a design",
    );
}

/** A missing row here is an impossibility, not a domain failure (the insert raised or made exactly one row), so it
 *  throws rather than defaulting to a first revision that this file would then also decide. */
function revisionOfMintedRow(
  rows: readonly { revision: DesignRevision }[],
  id: DesignId,
): DesignRevision {
  const revision = rows[0]?.revision;
  if (revision === undefined)
    throw new Error(
      `Minting design "${id}" found no row for it at the value it was minted under.`,
    );
  return revision;
}
