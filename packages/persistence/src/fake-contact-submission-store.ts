import {
  ContactSubmissionStoreError,
  MAX_REFERENCE_PROPOSALS,
  requireValidClientRequestId,
  requireValidLookup,
  requireValidReference,
  requireValidSentReferenceRequest,
  requireValidSubmission,
} from "./contact-submission-store.js";
import type {
  ContactSubmissionStore,
  ContactSubmissionToRecord,
  RecordedSubmission,
  SentReferenceLookup,
  SentReferenceReader,
  SentReferenceRequest,
  SubmissionConflict,
  SubmissionLookup,
  SubmissionLookupRequest,
  StoredSubmission,
  SubmissionRecording,
} from "./contact-submission-store.js";
import { generateSubmissionReference } from "./generate-submission-reference.js";
import type { OrganizationId } from "./organization-directory.js";

export interface FakeContactSubmissionStoreOptions {
  /** Where each reference proposal comes from. A test passes its own to force a collision; production wiring passes
   *  none. A proposer never repeats a reference: `isNew` is the stored reference being this call's proposal, so a
   *  proposer that repeats itself makes a later call read as new, as it does in the Neon store. */
  readonly proposeReference?: () => string;
  /** The database's clock, for `createdAt` and the mark's instant. */
  readonly now?: () => Date;
}

/** What the fake holds for one request, for a test to read. The Neon store has no such reading. */
export interface HeldContactSubmission {
  readonly submission: ContactSubmissionToRecord;
  readonly reference: string;
  readonly createdAt: Date;
  readonly notifiedAt: Date | undefined;
}

export interface HeldRow {
  readonly submission: ContactSubmissionToRecord;
  readonly reference: string;
  readonly createdAt: Date;
  notifiedAt: Date | undefined;
}

/**
 * `contact_submissions` across every organization, each organization's rows apart: a request id and a reference are
 * unique within an organization, as `0045`'s indexes have them. Stores over one instance share one database, each as its
 * own organization. The old global keys (the primary key and `contact_submissions_reference_is_unique`) stay in the real
 * table until `0052`, and a test does not rely on the fake to refuse across organizations what they refuse.
 */
export class FakeContactSubmissionTables {
  private readonly rowsByOrganization = new Map<
    OrganizationId,
    Map<string, HeldRow>
  >();

  /** The rows of one organization, by client request id; an organization with none yet has an empty map. */
  rowsOf(organizationId: OrganizationId): Map<string, HeldRow> {
    const held = this.rowsByOrganization.get(organizationId);
    if (held !== undefined) return held;
    const created = new Map<string, HeldRow>();
    this.rowsByOrganization.set(organizationId, created);
    return created;
  }
}

const CONFLICT: SubmissionConflict = { kind: "conflict" };

/** What a draw that met another request's reference answers, so the loop draws again. */
const REFERENCE_COLLISION = Symbol("reference collision");

function isNotifiedForDesign(
  { submission, notifiedAt }: HeldRow,
  { designId, revision }: SentReferenceRequest,
): boolean {
  return (
    notifiedAt !== undefined &&
    submission.target.kind === "design" &&
    submission.target.design.id === designId &&
    submission.target.design.revision === revision
  );
}

function byLatestMarkThenReference(first: HeldRow, second: HeldRow): number {
  const instantOf = (held: HeldRow): number => held.notifiedAt?.getTime() ?? 0;
  const latestFirst = instantOf(second) - instantOf(first);
  if (latestFirst !== 0) return latestFirst;
  return first.reference < second.reference ? -1 : 1;
}

/**
 * In-memory `ContactSubmissionStore` for one organization, for tests that need the port's contract without a database.
 * It finds, marks and conflicts with its own organization's rows only, as the real statements' `organization_id`
 * conjuncts do, and keeps references unique within the organization. It draws a proposal
 * exactly when the Neon store does (once for each `record`, and once more for each collision) and answers `isNew` by
 * the same comparison. It refuses what the shared check refuses and nothing more: it cannot stand for a server's
 * refusal of size, a time limit or anything a later server refuses. Depth is the check's, bounded at 64.
 */
export class FakeContactSubmissionStore
  implements ContactSubmissionStore, SentReferenceReader
{
  readonly organizationId: OrganizationId;
  private readonly rowsByClientRequestId: Map<string, HeldRow>;
  private readonly proposeReference: () => string;
  private readonly now: () => Date;

  /** Pass another store's `tables` to be a second organization of the same database. */
  constructor(
    organizationId: OrganizationId,
    {
      proposeReference = generateSubmissionReference,
      now = () => new Date(),
    }: FakeContactSubmissionStoreOptions = {},
    tables: FakeContactSubmissionTables = new FakeContactSubmissionTables(),
  ) {
    this.organizationId = organizationId;
    this.rowsByClientRequestId = tables.rowsOf(organizationId);
    this.proposeReference = proposeReference;
    this.now = now;
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- a refusal rejects, as the Neon store's does.
  async lookUp(request: SubmissionLookupRequest): Promise<SubmissionLookup> {
    requireValidLookup(request);
    const held = this.rowsByClientRequestId.get(request.clientRequestId);
    if (held === undefined) return { kind: "absent" };
    return this.answerFor(held, request.payloadDigest);
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see lookUp.
  async record(
    submission: ContactSubmissionToRecord,
  ): Promise<SubmissionRecording> {
    requireValidSubmission(submission);
    for (let proposal = 0; proposal < MAX_REFERENCE_PROPOSALS; proposal += 1) {
      const reference = this.proposeReference();
      requireValidReference(reference);
      const outcome = this.recordProposing(submission, reference);
      if (outcome !== REFERENCE_COLLISION) return outcome;
    }
    throw new ContactSubmissionStoreError("record a request");
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see lookUp.
  async markNotified(clientRequestId: string): Promise<void> {
    requireValidClientRequestId(clientRequestId);
    const held = this.rowsByClientRequestId.get(clientRequestId);
    if (held === undefined) {
      throw new ContactSubmissionStoreError("mark a request notified");
    }
    held.notifiedAt ??= this.now();
  }

  // eslint-disable-next-line @typescript-eslint/require-await -- see lookUp.
  async findSentReference(
    request: SentReferenceRequest,
  ): Promise<SentReferenceLookup> {
    requireValidSentReferenceRequest(request);
    const [latest] = [...this.rowsByClientRequestId.values()]
      .filter((held) => isNotifiedForDesign(held, request))
      .sort(byLatestMarkThenReference);
    if (latest === undefined) return { kind: "none" };
    return { kind: "sent", reference: latest.reference };
  }

  /** Copies, so a test cannot change what the store holds through what it read. */
  heldSubmissions(): readonly HeldContactSubmission[] {
    return [...this.rowsByClientRequestId.values()].map((held) =>
      structuredClone({ ...held }),
    );
  }

  private answerFor(
    held: HeldRow,
    payloadDigest: string,
  ): StoredSubmission | SubmissionConflict {
    if (held.submission.payloadDigest !== payloadDigest) return CONFLICT;
    return {
      kind: "stored",
      reference: held.reference,
      isNotified: held.notifiedAt !== undefined,
    };
  }

  private recordProposing(
    submission: ContactSubmissionToRecord,
    reference: string,
  ): SubmissionRecording | typeof REFERENCE_COLLISION {
    const held = this.rowsByClientRequestId.get(submission.clientRequestId);
    if (held !== undefined)
      return this.answerReplay(held, submission, reference);
    if (this.isReferenceStored(reference)) return REFERENCE_COLLISION;
    return this.store(submission, reference);
  }

  private answerReplay(
    held: HeldRow,
    { payloadDigest }: SubmissionLookupRequest,
    proposed: string,
  ): SubmissionRecording {
    const answer = this.answerFor(held, payloadDigest);
    if (answer.kind !== "stored") return answer;
    return { ...answer, isNew: held.reference === proposed };
  }

  private store(
    submission: ContactSubmissionToRecord,
    reference: string,
  ): RecordedSubmission {
    this.rowsByClientRequestId.set(submission.clientRequestId, {
      submission: structuredClone(submission),
      reference,
      createdAt: this.now(),
      notifiedAt: undefined,
    });
    return { kind: "stored", reference, isNew: true, isNotified: false };
  }

  private isReferenceStored(reference: string): boolean {
    return [...this.rowsByClientRequestId.values()].some(
      (held) => held.reference === reference,
    );
  }
}
