import "server-only";

import type { NextRequest, NextResponse } from "next/server";

import {
  countPendingPrices,
  createdItemsOf,
  showsPrices,
  type CatalogueAvailability,
  type PriceCatalogueSection,
} from "@lemnaria/configurator-domain";
import {
  DashboardStoreError,
  type OrganizationId,
  type PublishPriceBookResult,
  type WriteDraftRequest,
} from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  answerOfJudgement,
  invalidRequestResponse,
  unauthenticatedResponse,
} from "@/lib/server/account/account-responses";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import { getBulkPlanner } from "@/lib/server/price-dashboard/bulk-planner";
import {
  planAccessoryCreation,
  planHardwareClassCreation,
} from "@/lib/server/price-dashboard/creation-plans";
import {
  catalogueViewedEntry,
  draftDiscardedEntry,
  publishedEntry,
} from "@/lib/server/price-dashboard/dashboard-audit-entries";
import {
  dashboardConflictResponse,
  dashboardInvalidInputResponse,
  dashboardStateResponse,
  draftChangedResponse,
  draftUnreadableResponse,
  draftWireOf,
  itemInUseResponse,
  noPriceDashboardResponse,
  publishedResponse,
  versionListResponse,
  versionNotFoundResponse,
  versionResponse,
} from "@/lib/server/price-dashboard/dashboard-responses";
import {
  readDashboardAvailability,
  readDashboardDraft,
  readDashboardState,
  readRawDraft,
  type ActiveDashboardState,
  type DashboardDraftReading,
  type DashboardStateReading,
} from "@/lib/server/price-dashboard/dashboard-state";
import { refusalOfDeletions } from "@/lib/server/price-dashboard/deletion-refusal";
import {
  refusalOfDeletionWrite,
  type DeletionCheckBasis,
} from "@/lib/server/price-dashboard/draft-deletion-check";
import {
  planBulk,
  planChange,
  planRevert,
  type DraftPlan,
} from "@/lib/server/price-dashboard/draft-plans";
import {
  isDiscardRequest,
  readBulkRequest,
  readCreateAccessoryRequest,
  readCreateHardwareClassRequest,
  readDraftChangeRequest,
  readRevertRequest,
  type BulkRequest,
  type CreateAccessoryRequest,
  type CreateHardwareClassRequest,
  type DiscardRequest,
  type DraftChangeRequest,
  type RequestReading,
  type RequestRefusal,
  type RevertOrDiscardRequest,
} from "@/lib/server/price-dashboard/draft-requests";
import { planPublish } from "@/lib/server/price-dashboard/publish-plan";
import {
  readPublishRequest,
  readRestoreRequest,
  readVersionPage,
  type PublishRequest,
  type RestoreRequest,
} from "@/lib/server/price-dashboard/publish-requests";
import {
  priceStoresOfRequest,
  requestOrganizationId,
} from "@/lib/server/price-stores-of-request";
import { planRestore } from "@/lib/server/price-dashboard/restore-plan";
import { isVersionId } from "@/lib/server/price-dashboard/identifier-shape";
import { readStoredDraft } from "@/lib/server/price-dashboard/stored-draft";
import type { UsageCountCharge } from "@/lib/server/price-dashboard/usage-count-charge";
import {
  versionListWireOf,
  versionWireOf,
} from "@/lib/server/price-dashboard/version-wire";
import { getPriceStores, type PriceStores } from "@/lib/server/price-stores";
import {
  judgeAccountSubject,
  type AccountKeyedPurpose,
} from "@/lib/server/rate-limit/judge-account-request";
import { refusalOfNetworkReadBlockUnlessExempt } from "@/lib/server/rate-limit/limits-unless-exempt";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";
import { actingSessionOf } from "@/lib/server/staff/staff-acting-session";
import { admitStaffUnder } from "@/lib/server/staff/staff-admission";
import { commitAuditRow } from "@/lib/server/staff/staff-audit-commit";
import type { DashboardStateWire } from "@/price-dashboard/price-dashboard-wire-contract";

// What an administrator reads and writes of the price dashboard's draft (see ADR 0173, ADR 0178, ADR 0187). Every route
// has checked the origin, and the writes the media type and the body's size. A read then asks the network's block (an
// exempt session skips it), the session and `price.edit` (a client's, an operator's or an unconfirmed session reaches no
// store), and only then the stores. A draft write asks the session and `price.edit`, then the body's members, and counts
// no bucket, except that a change or a publish which deletes a row the active book states charges the account's usage
// bucket (which fails closed) just before it counts the saved designs, as the item-usage question in `staff-item-usage.ts`
// does. A draft write is committed with its audit row in one transaction or not at all; the read is served after its
// `price-catalogue-viewed` row commits. Everything here runs inside the route's `answerUnavailableOnFailure`, so anything
// thrown that this file does not map is a `503` that carries no cause, no price and no stored value.

export const PRICE_READ_EVENT = "staff-prices" as const satisfies AccountEvent;
export const PRICE_DRAFT_EVENT =
  "staff-price-draft" as const satisfies AccountEvent;

export interface DashboardReadRequest {
  readonly request: NextRequest;
}

export interface DashboardWriteRequest {
  readonly cookies: SessionCookieReader;
  readonly headers: HeaderReader;
  /** The body's text, already read to its bound by the route. */
  readonly bodyText: string;
}

// ---------------------------------------------------------------------------------------------------------------------
// The read

/** The active version and the draft. A dashboard with no published version has no book to edit: `409 no-active-version`. */
export function readDashboardForStaff(
  request: DashboardReadRequest,
): Promise<NextResponse> {
  return answerReadForStaff(request, readStateAnswer);
}

/** What a read comes to once its reader is admitted: an answer to audit and serve, or a refusal. */
export type StaffReadAnswer =
  | {
      readonly kind: "served";
      readonly response: NextResponse;
      readonly section: PriceCatalogueSection;
    }
  | { readonly kind: "refused"; readonly response: NextResponse };

/**
 * The common order of a staff read: the network's read limit (an exempt session skips it), the session and
 * `price.edit`, and only then `read`, where a store is first asked. An answer is served once its
 * `price-catalogue-viewed` row for the section it names has committed; a refusal writes no row.
 */
export async function answerReadForStaff(
  { request }: DashboardReadRequest,
  read: (organization: OrganizationId) => Promise<StaffReadAnswer>,
): Promise<NextResponse> {
  const admission = await admitReader(request);
  if (admission.kind === "refused") return admission.response;
  const answer = await read(admission.organization);
  if (answer.kind === "refused") {
    return refused(
      { organization: admission.organization, event: PRICE_READ_EVENT },
      answer.response,
    );
  }
  return serveAudited(admission.organization, request.cookies, answer);
}

async function readStateAnswer(
  organization: OrganizationId,
): Promise<StaffReadAnswer> {
  const reading = await readStateWire(organization);
  if (reading.kind !== "ready") {
    return { kind: "refused", response: responseOfUnreadyState(reading) };
  }
  return {
    kind: "served",
    response: dashboardStateResponse(reading.wire),
    section: "catalogue",
  };
}

/**
 * The state for a page whose own staff gate has admitted the reader. It touches no session, spends no limiter bucket
 * and writes no audit row, because a Server Component render must not write. `undefined` when there is no active
 * version or the draft cannot be read; a store that fails throws.
 */
export async function readDashboardStateForAdmittedPage(): Promise<
  DashboardStateWire | undefined
> {
  const reading = await readStateWire(await requestOrganizationId());
  return reading.kind === "ready" ? reading.wire : undefined;
}

/**
 * The same read, keeping what `readDashboardStateForAdmittedPage` drops: the revision of a draft that cannot be read.
 */
export async function readDashboardReadingForAdmittedPage(): Promise<StateWireReading> {
  return readStateWire(await requestOrganizationId());
}

/** The draft alone, for a page whose own staff gate has admitted the reader: one read, no book, no availability. */
export async function readDraftForAdmittedPage(): Promise<DashboardDraftReading> {
  return readDashboardDraft(await priceStoresOfRequest());
}

export type StateWireReading =
  | { readonly kind: "ready"; readonly wire: DashboardStateWire }
  | Exclude<DashboardStateReading, { readonly kind: "ready" }>;

async function readStateWire(
  organization: OrganizationId,
): Promise<StateWireReading> {
  const stores = await getPriceStores(organization);
  const reading = await readDashboardState(stores, organization);
  if (reading.kind !== "ready") return reading;
  const availability = await readDashboardAvailability(stores);
  return {
    kind: "ready",
    wire: stateWireOf(reading.state, availability),
  };
}

export interface VersionListRequest extends DashboardReadRequest {
  readonly searchParams: URLSearchParams;
}

export interface VersionReadRequest extends DashboardReadRequest {
  /** The path's segment as it arrived: its shape is judged here. */
  readonly versionId: string;
}

/** One page of the history, newest first. A page the query cannot name is `400` and costs nothing. */
export async function listVersionsForStaff({
  request,
  searchParams,
}: VersionListRequest): Promise<NextResponse> {
  const admission = await admitReader(request);
  if (admission.kind === "refused") return admission.response;
  const page = readVersionPage(searchParams);
  if (!page.ok) {
    return refused(
      { organization: admission.organization, event: PRICE_READ_EVENT },
      dashboardInvalidInputResponse([{ field: "page", code: page.code }]),
    );
  }
  const stores = await getPriceStores(admission.organization);
  const listed = await stores.priceBook.listVersions({ page: page.page });
  return serveAudited(admission.organization, request.cookies, {
    response: versionListResponse(versionListWireOf(listed)),
    section: "history",
  });
}

/**
 * One version, with its book and the changes it carried, for staff only (F10). An id no store could hold and an unknown
 * one get one answer, `404`, and write no row.
 */
export async function readVersionForStaff({
  request,
  versionId,
}: VersionReadRequest): Promise<NextResponse> {
  const admission = await admitReader(request);
  if (admission.kind === "refused") return admission.response;
  if (!isVersionId(versionId)) {
    return refused(
      { organization: admission.organization, event: PRICE_READ_EVENT },
      versionNotFoundResponse(),
    );
  }
  const stores = await getPriceStores(admission.organization);
  const found = await stores.priceBook.readVersion(versionId);
  if (found.kind !== "found") {
    return refused(
      { organization: admission.organization, event: PRICE_READ_EVENT },
      versionNotFoundResponse(),
    );
  }
  return serveAudited(admission.organization, request.cookies, {
    response: versionResponse(versionWireOf(found.version)),
    section: "version",
  });
}

type ReaderAdmission =
  | { readonly kind: "admitted"; readonly organization: OrganizationId }
  | { readonly kind: "refused"; readonly response: NextResponse };

/**
 * The organization's kind (an organization that shows no prices has no dashboard: `404`, before anything is counted or
 * the session is read), the network's read limit (which fails open; an exempt session skips it), then the session and
 * `price.edit`.
 */
async function admitReader(request: NextRequest): Promise<ReaderAdmission> {
  const requested = await readRouteOrganization(PRICE_READ_EVENT);
  if (requested.kind === "refused") return requested;
  const { organization, organizationKind } = requested;
  if (!showsPrices(organizationKind)) {
    return { kind: "refused", response: noPriceDashboardResponse() };
  }
  const limited = await refusalOfNetworkReadBlockUnlessExempt(
    organization,
    request,
  );
  if (limited !== undefined) return { kind: "refused", response: limited };
  const admission = await admitStaffUnder({
    organization,
    organizationKind,
    request: {
      cookies: request.cookies,
      event: PRICE_READ_EVENT,
      capability: "price.edit",
    },
  });
  return admission.kind === "refused"
    ? admission
    : { kind: "admitted", organization: admission.organization };
}

/** The answer is served only once its `price-catalogue-viewed` row has committed. */
async function serveAudited(
  organization: OrganizationId,
  cookies: SessionCookieReader,
  {
    response,
    section,
  }: { response: NextResponse; section: PriceCatalogueSection },
): Promise<NextResponse> {
  await commitAuditRow(organization, cookies, {
    entry: catalogueViewedEntry(section),
    designId: null,
    subjectAccountId: null,
  });
  return succeeded({ organization, event: PRICE_READ_EVENT }, response);
}

function stateWireOf(
  { version, book, draft }: ActiveDashboardState,
  availability: CatalogueAvailability,
): DashboardStateWire {
  return {
    active: {
      versionId: version.versionId,
      book,
      availability,
      sequenceNumber: version.sequenceNumber,
      label: version.label,
      publishedAt: version.publishedAt.toISOString(),
    },
    draft: { draftRevision: draft.draftRevision, changes: draft.changes },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The writes

/** What a staff request is made of: its body judged into an input, and what is done with an input once admitted. */
export interface StaffWrite<Input> {
  readonly judge: (bodyText: string) => RequestReading<Input, string>;
  readonly perform: (
    input: Input,
    account: StaffAccount,
  ) => Promise<NextResponse>;
}

/**
 * Whose request an admitted write serves, built once by the pipeline: the session's cookies (the audit row names them),
 * the account behind it, and the charge to its usage bucket for a count of the saved designs.
 */
export interface StaffAccount {
  readonly cookies: SessionCookieReader;
  /** The organization the pipeline resolved: every store a write reads or writes is this one's. */
  readonly organization: OrganizationId;
  readonly accountId: string;
  readonly chargeUsageCount: UsageCountCharge;
}

type DraftWrite<Input extends { readonly expectedDraftRevision: string }> =
  StaffWrite<Input>;

type PlanOf<Input> = (
  input: Input,
  state: ActiveDashboardState,
  stores: PriceStores,
) => DraftPlan | Promise<DraftPlan>;

const CHANGE_WRITE: DraftWrite<DraftChangeRequest> = {
  judge: readDraftChangeRequest,
  perform: (input, account) =>
    performPlanned(input, account, (change, state, stores) =>
      planCheckedChange(change, state, {
        stores,
        chargeUsageCount: account.chargeUsageCount,
      }),
    ),
};

const REVERT_WRITE: DraftWrite<RevertOrDiscardRequest> = {
  judge: readRevertRequest,
  perform: (input, account) =>
    isDiscardRequest(input)
      ? performDiscard(input, account)
      : performPlanned(input, account, planRevert),
};

const BULK_WRITE: DraftWrite<BulkRequest> = {
  judge: readBulkRequest,
  perform: (input, account) =>
    performPlanned(input, account, (request, state) =>
      planBulk(request, state, getBulkPlanner()),
    ),
};

const CREATE_HARDWARE_CLASS_WRITE: DraftWrite<CreateHardwareClassRequest> = {
  judge: readCreateHardwareClassRequest,
  perform: (input, account) =>
    performPlanned(input, account, planHardwareClassCreation),
};

const CREATE_ACCESSORY_WRITE: DraftWrite<CreateAccessoryRequest> = {
  judge: readCreateAccessoryRequest,
  perform: (input, account) =>
    performPlanned(input, account, planAccessoryCreation),
};

const PUBLISH_WRITE: DraftWrite<PublishRequest> = {
  judge: readPublishRequest,
  perform: performPublish,
};

/** Replaces the draft's change of one address, or adds it. */
export function changeDraftAsStaff(
  request: DashboardWriteRequest,
): Promise<NextResponse> {
  return runStaffWrite(CHANGE_WRITE, request);
}

/**
 * Removes one change from the draft (↺), by its address, or every change of one bulk action, by its group; or, told by
 * `scope: "all"`, resets the whole draft to empty without reading it.
 */
export function revertDraftAsStaff(
  request: DashboardWriteRequest,
): Promise<NextResponse> {
  return runStaffWrite(REVERT_WRITE, request);
}

/** Scales cabinet prices by a whole percentage over a scope, as one group of changes. */
export function bulkChangeDraftAsStaff(
  request: DashboardWriteRequest,
): Promise<NextResponse> {
  return runStaffWrite(BULK_WRITE, request);
}

/**
 * Puts a new hardware class in the draft with a rate for each mechanism, as one write. The server mints its id. A request
 * is made once: it names the draft revision it read, so a repeat of one that was answered finds the draft moved.
 */
export function createHardwareClassAsStaff(
  request: DashboardWriteRequest,
): Promise<NextResponse> {
  return runStaffWrite(CREATE_HARDWARE_CLASS_WRITE, request);
}

/** Puts a new linked accessory in the draft. The server mints its id, and the request is made once. */
export function createAccessoryAsStaff(
  request: DashboardWriteRequest,
): Promise<NextResponse> {
  return runStaffWrite(CREATE_ACCESSORY_WRITE, request);
}

export interface RestoreWriteRequest extends DashboardWriteRequest {
  /** The path's segment as it arrived: its shape is judged with the body. */
  readonly versionId: string;
}

/**
 * Publishes the book the stored draft makes, as a new version: the request names the draft revision, the active
 * sequence and the availability head the page read, and the version's label and note. The book is computed and judged
 * here, never taken from the request (F10).
 */
export function publishAsStaff(
  request: DashboardWriteRequest,
): Promise<NextResponse> {
  return runStaffWrite(PUBLISH_WRITE, request);
}

/** Puts an archived version's prices in the draft, replacing the pending ones of the same fields. It publishes nothing. */
export function restoreAsStaff({
  versionId,
  ...request
}: RestoreWriteRequest): Promise<NextResponse> {
  return runStaffWrite(
    {
      judge: (bodyText) => readRestoreRequest(versionId, bodyText),
      perform: performRestore,
    },
    request,
  );
}

/**
 * What the usage question is counted and logged under: the account's bucket, and the event its refusals are written
 * as.
 */
export interface StaffLane {
  readonly event: AccountEvent;
  readonly purpose: Extract<AccountKeyedPurpose, "staff-price-usage">;
}

/**
 * Every draft write's pipeline: the session and `price.edit`, the body's members, and the work. The pipeline counts
 * nothing itself; the work may charge the usage bucket through its `StaffAccount` when it counts saved designs.
 */
export function runStaffWrite<Input>(
  write: StaffWrite<Input>,
  request: DashboardWriteRequest,
): Promise<NextResponse> {
  return runAdmittedStaffRequest(write, request, {
    event: PRICE_DRAFT_EVENT,
    beforeWork: noLimit,
  });
}

/**
 * The staff question that is counted per account: the pipeline of `runStaffWrite` with the account's bucket (which fails
 * closed) between the body's members and the work.
 */
export function runStaffRequest<Input>(
  write: StaffWrite<Input>,
  request: DashboardWriteRequest,
  { event, purpose }: StaffLane,
): Promise<NextResponse> {
  return runAdmittedStaffRequest(write, request, {
    event,
    beforeWork: ({ organization, accountId }) =>
      refusalOfAccountBucket({
        organization,
        purpose,
        headers: request.headers,
        accountId,
      }),
  });
}

/** Whose request is being served: the organization of the host and the account of the session. */
interface StaffCaller {
  readonly organization: OrganizationId;
  readonly accountId: string;
}

interface StaffPipeline {
  readonly event: AccountEvent;
  /** What may stop the work once the body is read: a refusal, or `undefined` to go on. */
  readonly beforeWork: (
    caller: StaffCaller,
  ) => Promise<NextResponse | undefined>;
}

function noLimit(): Promise<undefined> {
  return Promise.resolve(undefined);
}

/** What one account's bucket is counted from: the organization it is counted in, the bucket and the account. */
interface AccountBucketAsk extends StaffCaller {
  readonly purpose: StaffLane["purpose"];
  readonly headers: HeaderReader;
}

async function refusalOfAccountBucket(
  ask: AccountBucketAsk,
): Promise<NextResponse | undefined> {
  return answerOfJudgement(await judgeAccountSubject(ask));
}

/** Refusals the account's bucket has already reported under its own event, so `refused` writes no second line. */
const REPORTED_BY_THE_BUCKET = new WeakSet<NextResponse>();

async function refusalOfUsageCharge(
  caller: StaffCaller,
  headers: HeaderReader,
): Promise<NextResponse | undefined> {
  const refusal = await refusalOfAccountBucket({
    ...caller,
    purpose: "staff-price-usage",
    headers,
  });
  if (refusal !== undefined) REPORTED_BY_THE_BUCKET.add(refusal);
  return refusal;
}

/**
 * Every staff request's pipeline, in the order the header gives: the organization's kind (no dashboard is `404`, before
 * the session is read), the session and `price.edit`, the body's members, what
 * may stop the work, and then the work itself. A store that finds no live session behind the request is `401`; any other
 * failure is thrown on to the route's wrapper.
 */
async function runAdmittedStaffRequest<Input>(
  write: StaffWrite<Input>,
  { cookies, headers, bodyText }: DashboardWriteRequest,
  { event, beforeWork }: StaffPipeline,
): Promise<NextResponse> {
  const requested = await readRouteOrganization(event);
  if (requested.kind === "refused") return requested.response;
  if (!showsPrices(requested.organizationKind)) {
    return noPriceDashboardResponse();
  }
  const admission = await admitStaffUnder({
    organization: requested.organization,
    organizationKind: requested.organizationKind,
    request: { cookies, event, capability: "price.edit" },
  });
  if (admission.kind === "refused") return admission.response;
  const reading = write.judge(bodyText);
  if (!reading.ok) {
    return refused(
      { organization: admission.organization, event },
      answerOfRefusal(reading.refusal),
    );
  }
  const caller: StaffCaller = {
    organization: admission.organization,
    accountId: admission.session.accountId,
  };
  const limited = await beforeWork(caller);
  if (limited !== undefined) return limited;
  try {
    return await write.perform(reading.value, {
      cookies,
      organization: caller.organization,
      accountId: caller.accountId,
      chargeUsageCount: () => refusalOfUsageCharge(caller, headers),
    });
  } catch (failure) {
    return answerOfStoreFailure(failure, {
      organization: caller.organization,
      event,
    });
  }
}

/** A write decided by what the draft holds: the draft is read and parsed, judged against the book, then written. */
async function performPlanned<
  Input extends { readonly expectedDraftRevision: string },
>(
  input: Input,
  { cookies, organization }: StaffAccount,
  planOf: PlanOf<Input>,
): Promise<NextResponse> {
  const ready = await readStateForWrite(organization);
  if (ready.kind === "refused") return ready.response;
  const { stores, state } = ready;
  const stale = refusalOfStaleRevision(organization, state, input);
  if (stale !== undefined) return stale;
  return writePlanned(stores, {
    organization,
    plan: await planOf(input, state, stores),
    expectedDraftRevision: input.expectedDraftRevision,
    cookies,
  });
}

/**
 * The change the plan accepts, unless it deletes a row of the active book that is a saved default or that a saved
 * design uses. That is read after the plan, so a change the plan refuses costs no read.
 */
async function planCheckedChange(
  input: DraftChangeRequest,
  state: ActiveDashboardState,
  {
    stores,
    chargeUsageCount,
  }: Pick<DeletionCheckBasis, "stores" | "chargeUsageCount">,
): Promise<DraftPlan> {
  const plan = planChange(input, state);
  if (plan.kind === "refused") return plan;
  const refusal = await refusalOfDeletionWrite(input, {
    stores,
    book: state.book,
    chargeUsageCount,
  });
  return refusal === undefined ? plan : { kind: "refused", response: refusal };
}

type StateForWrite =
  | {
      readonly kind: "ready";
      readonly stores: PriceStores;
      readonly state: ActiveDashboardState;
    }
  | { readonly kind: "refused"; readonly response: NextResponse };

/** The stores and the active state a draft write is judged against, or the refusal of a state that cannot be judged. */
async function readStateForWrite(
  organization: OrganizationId,
): Promise<StateForWrite> {
  const stores = await getPriceStores(organization);
  const reading = await readDashboardState(stores, organization);
  if (reading.kind !== "ready") {
    return {
      kind: "refused",
      response: refusalOfUnreadyState(
        { organization, event: PRICE_DRAFT_EVENT },
        reading,
      ),
    };
  }
  return { kind: "ready", stores, state: reading.state };
}

/** `changed-meanwhile` when the draft moved since the page read `expectedDraftRevision`; otherwise `undefined`. */
function refusalOfStaleRevision(
  organization: OrganizationId,
  { draft }: ActiveDashboardState,
  { expectedDraftRevision }: { readonly expectedDraftRevision: string },
): NextResponse | undefined {
  return draft.draftRevision === expectedDraftRevision
    ? undefined
    : changedMeanwhile(organization);
}

export function changedMeanwhile(organization: OrganizationId): NextResponse {
  return refused(
    { organization, event: PRICE_DRAFT_EVENT },
    dashboardConflictResponse("changed-meanwhile"),
  );
}

/** Writes what a plan decided, with its audit row, or answers the refusal it is. */
async function writePlanned(
  stores: PriceStores,
  {
    organization,
    plan,
    expectedDraftRevision,
    cookies,
  }: {
    readonly organization: OrganizationId;
    readonly plan: DraftPlan;
    readonly expectedDraftRevision: string;
    readonly cookies: SessionCookieReader;
  },
): Promise<NextResponse> {
  if (plan.kind === "refused")
    return refused({ organization, event: PRICE_DRAFT_EVENT }, plan.response);
  return writeDraft(stores, {
    organization,
    expectedDraftRevision,
    changes: plan.changes,
    audit: { session: actingSessionOf(cookies), entry: plan.entry },
    answer: plan.answer,
  });
}

/** A restore also reads its version: one no store holds is `404`, judged before a stale revision. */
async function performRestore(
  input: RestoreRequest,
  { cookies, organization }: StaffAccount,
): Promise<NextResponse> {
  const ready = await readStateForWrite(organization);
  if (ready.kind === "refused") return ready.response;
  const { stores, state } = ready;
  const found = await stores.priceBook.readVersion(input.versionId);
  if (found.kind !== "found") {
    return refused(
      { organization, event: PRICE_DRAFT_EVENT },
      versionNotFoundResponse(),
    );
  }
  const stale = refusalOfStaleRevision(organization, state, input);
  if (stale !== undefined) return stale;
  return writePlanned(stores, {
    organization,
    plan: planRestore(found.version, state),
    expectedDraftRevision: input.expectedDraftRevision,
    cookies,
  });
}

/**
 * A publish stores a book the domain has judged whole, and judges the draft's deletions against the usage and defaults
 * read in this request. The store takes the head's and the sequence's compare-and-set in the same transaction as the
 * insert, the draft's reset and the audit row, and refuses a deleted item a design saved since the count names, so a
 * refusal of any kind wrote nothing.
 */
async function performPublish(
  input: PublishRequest,
  { cookies, organization, chargeUsageCount }: StaffAccount,
): Promise<NextResponse> {
  const ready = await readStateForWrite(organization);
  if (ready.kind === "refused") return ready.response;
  const { stores, state } = ready;
  const plan = planPublish(input, state);
  if (plan.kind === "refused")
    return refused({ organization, event: PRICE_DRAFT_EVENT }, plan.response);
  const refusal = await refusalOfDeletions(plan, {
    stores,
    book: state.book,
    chargeUsageCount,
  });
  if (refusal !== undefined)
    return refused({ organization, event: PRICE_DRAFT_EVENT }, refusal);
  const result = await stores.priceBook.publish({
    expectedDraftRevision: input.expectedDraftRevision,
    expectedActiveSequence: input.expectedActiveSequence,
    expectedAvailabilityRevision: input.expectedAvailabilityRevision,
    createdItems: createdItemsOf(plan.changes),
    deletedItems: plan.deletedItems,
    label: input.label,
    note: input.note,
    book: plan.book,
    changeSummary: plan.changes,
    audit: {
      session: actingSessionOf(cookies),
      entry: publishedEntry(plan.book.amountsProvisional),
    },
  });
  return answerOfPublish(result, organization);
}

function answerOfPublish(
  result: PublishPriceBookResult,
  organization: OrganizationId,
): NextResponse {
  if (result.kind === "item-in-use") {
    return refused(
      { organization, event: PRICE_DRAFT_EVENT },
      itemInUseResponse(result.items),
    );
  }
  if (result.kind !== "ok") {
    return refused(
      { organization, event: PRICE_DRAFT_EVENT },
      dashboardConflictResponse(result.kind),
    );
  }
  return succeeded(
    { organization, event: PRICE_DRAFT_EVENT },
    publishedResponse({
      versionId: result.versionId,
      sequenceNumber: result.sequenceNumber,
      availabilityRevision: result.availabilityRevision,
    }),
  );
}

/**
 * Resets the draft to empty without parsing what it holds, so it works on a draft that cannot be read. The audit row
 * counts the entries the draft held, or 0 when they could not be read.
 */
async function performDiscard(
  input: DiscardRequest,
  { cookies, organization }: StaffAccount,
): Promise<NextResponse> {
  const stores = await getPriceStores(organization);
  const stored = await readRawDraft(stores);
  if (stored.draftRevision !== input.expectedDraftRevision) {
    return changedMeanwhile(organization);
  }
  const held = readStoredDraft(stored.changes);
  const revertedCount = held.ok ? countPendingPrices(held.changes) : 0;
  return writeDraft(stores, {
    organization,
    expectedDraftRevision: input.expectedDraftRevision,
    changes: [],
    audit: {
      session: actingSessionOf(cookies),
      entry: draftDiscardedEntry(revertedCount),
    },
    answer: (draftRevision) =>
      draftChangedResponse(draftWireOf(draftRevision, [])),
  });
}

type DraftWriteToMake = WriteDraftRequest & {
  readonly organization: OrganizationId;
  readonly answer: (draftRevision: string) => NextResponse;
};

async function writeDraft(
  stores: PriceStores,
  { organization, answer, ...request }: DraftWriteToMake,
): Promise<NextResponse> {
  const result = await stores.priceBook.writeDraft(request);
  if (result.kind === "changed-meanwhile")
    return changedMeanwhile(organization);
  return succeeded(
    { organization, event: PRICE_DRAFT_EVENT },
    answer(result.draftRevision),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// The answers

/** What a read or a write answers when there is no book to judge against, or the draft cannot be read: both are states of the data. */
function refusalOfUnreadyState(
  scope: AnswerScope,
  reading: Exclude<DashboardStateReading, { readonly kind: "ready" }>,
): NextResponse {
  return refused(scope, responseOfUnreadyState(reading));
}

function responseOfUnreadyState(
  reading: Exclude<DashboardStateReading, { readonly kind: "ready" }>,
): NextResponse {
  return reading.kind === "no-active-version"
    ? dashboardConflictResponse("no-active-version")
    : draftUnreadableResponse(reading.draftRevision);
}

function answerOfRefusal(refusal: RequestRefusal<string>): NextResponse {
  switch (refusal.kind) {
    case "malformed":
      return invalidRequestResponse();
    case "not-found":
      return versionNotFoundResponse();
    case "issues":
      return dashboardInvalidInputResponse(refusal.issues);
  }
}

/**
 * What a thrown store error becomes: no live session behind the write is `401`, as for the other staff writes. Every other
 * failure, a store that is down included, is thrown on to the route's wrapper, which answers `503` with no detail.
 */
function answerOfStoreFailure(
  failure: unknown,
  scope: AnswerScope,
): NextResponse {
  if (
    failure instanceof DashboardStoreError &&
    failure.failure === "not-recorded"
  ) {
    return refused(scope, unauthenticatedResponse());
  }
  throw failure;
}

/** Where an answer is written down: the organization the request ran in, and the flow's event. */
export interface AnswerScope {
  readonly organization: OrganizationId;
  readonly event: AccountEvent;
}

export function refused(
  { organization, event }: AnswerScope,
  response: NextResponse,
): NextResponse {
  if (!REPORTED_BY_THE_BUCKET.has(response)) {
    reportAccountEvent({
      organizationId: organization,
      event,
      outcome: "refused",
    });
  }
  return response;
}

export function succeeded(
  { organization, event }: AnswerScope,
  response: NextResponse,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "succeeded",
  });
  return response;
}
