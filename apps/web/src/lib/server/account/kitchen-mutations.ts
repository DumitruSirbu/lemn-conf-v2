import "server-only";

import type { NextResponse } from "next/server";

import { isDesignId, judgeKitchenName } from "@lemnaria/configurator-domain";
import type { OrganizationId, OrganizationKind } from "@lemnaria/persistence";

import { getAccountKitchenStore } from "@/lib/server/account/account-kitchen-store-instance";
import { reportAccountEvent } from "@/lib/server/account/account-log";
import { parseJsonObject } from "@/lib/server/account/account-request";
import {
  answerOfJudgement,
  invalidInputResponse,
  invalidRequestResponse,
  kitchenDuplicatedResponse,
  kitchenMarkedResponse,
  kitchenNotSentResponse,
  kitchenRenamedResponse,
  kitchenSentResponse,
  rateLimitedResponse,
  unavailableResponse,
} from "@/lib/server/account/account-responses";
import type { SignedInSession } from "@/lib/server/account/current-session";
import { designNotFoundResponse } from "@/lib/server/design-errors";
import { spendConsumerNewKitchen } from "@/lib/server/entitlement/request-entitlements";
import {
  judgeAccountBlock,
  judgeAccountSubject,
} from "@/lib/server/rate-limit/judge-account-request";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";
import { unplacedKindFailure } from "@/lib/server/organization/unplaced-kind-failure";
import { getEditableDesignRepository } from "@/lib/server/repository";

// E2 to E5 of the Lot 2 plan: what a signed-in client does to a kitchen it owns. From step 5 of the common order on;
// the route has checked the origin, the media type and size (where there is a body), the session and `design.edit.own`.
// The account is the session's and the kitchen is the URL's `:id` alone. A kitchen that is unknown, another account's,
// owned by no account, hidden or deleted gets one answer, `designNotFoundResponse`, whichever it was: the store gives
// one outcome for all of them, and an id that is not a design id's shape never reaches it.

type MarkEvent = "kitchen-hide" | "kitchen-delete";
type ChangeEvent = MarkEvent | "kitchen-rename" | "kitchen-duplicate";

/** Where an answer is written down: the organization it was given in, and the flow's event. */
interface KitchenEventScope {
  readonly organization: OrganizationId;
  readonly event: ChangeEvent;
}

export interface KitchenChange {
  readonly organization: OrganizationId;
  readonly session: SignedInSession;
  /** The URL segment as it arrived: its shape is judged here. */
  readonly designId: string;
  readonly headers: HeaderReader;
}

export interface KitchenNaming extends KitchenChange {
  readonly bodyText: string;
}

/** A copy is made in an organization of one kind, which decides whether it spends a unit of the day's allowance. */
export interface KitchenCopy extends KitchenNaming {
  readonly organizationKind: OrganizationKind;
}

/** The policy a refused copy is written down under: the account's daily allowance of new kitchens. */
const DAILY_ALLOWANCE_POLICY = "daily-allowance";

type JudgedName =
  | { readonly kind: "name"; readonly name: string }
  | { readonly kind: "refused"; readonly response: NextResponse };

/** E2. The name is judged (NFC, trimmed, 1 to 120 characters); the judged form is stored and answered. */
export async function renameOwnKitchen(
  change: KitchenNaming,
): Promise<NextResponse> {
  const event = "kitchen-rename";
  const scope: KitchenEventScope = {
    organization: change.organization,
    event,
  };
  const judged = judgedNameOf(event, change);
  if (judged.kind === "refused") return judged.response;
  const limited = await refusalOfChangeLimit(event, change);
  if (limited !== undefined) return limited;
  const outcome = await getAccountKitchenStore(change.organization).rename({
    accountId: change.session.accountId,
    designId: change.designId,
    name: judged.name,
  });
  if (outcome.kind === "none") return notFound(scope, change.designId);
  return succeeded(scope, kitchenRenamedResponse(judged.name));
}

/**
 * E3. The copy is named as the client composed it; the mint's per-network bucket is counted before the account's.
 * In a consumer organization the source must then exist for this account (nothing is spent for one that does not) and
 * the copy spends the one unit a new kitchen costs, shared with the mint.
 */
export async function duplicateOwnKitchen(
  change: KitchenCopy,
): Promise<NextResponse> {
  const event = "kitchen-duplicate";
  const scope: KitchenEventScope = {
    organization: change.organization,
    event,
  };
  const judged = judgedNameOf(event, change);
  if (judged.kind === "refused") return judged.response;
  const limited = await refusalOfCopyLimit(change);
  if (limited !== undefined) return limited;
  return copyForKind(change, scope, judged.name);
}

/** After the buckets. A kind outside the union throws, which the route answers as unavailable: never "not consumer". */
function copyForKind(
  change: KitchenCopy,
  scope: KitchenEventScope,
  name: string,
): Promise<NextResponse> {
  switch (change.organizationKind) {
    case "consumer":
      return copyAgainstAllowance(change, scope, name);
    case "manufacturer":
      return copyKitchen(change, scope, name);
    default:
      return Promise.reject(
        unplacedKindFailure("A copy", change.organizationKind),
      );
  }
}

async function copyAgainstAllowance(
  change: KitchenCopy,
  scope: KitchenEventScope,
  name: string,
): Promise<NextResponse> {
  const spend = await spendConsumerNewKitchen({
    organization: change.organization,
    nowMs: Date.now(),
    ownerOfSpend: () => ownerOfExistingSource(change, scope),
  });
  switch (spend.kind) {
    case "spent":
      return copyKitchen(change, scope, name);
    case "stopped":
      return spend.response;
    case "refused":
      return allowanceReached(scope, spend.retryAfterSeconds);
    case "misconfigured":
      return figureMisconfigured(scope);
  }
}

/** The source is read under the copy's own predicate, so the copy is spent for only when it can be found. */
async function ownerOfExistingSource(
  { organization, session, designId }: KitchenCopy,
  scope: KitchenEventScope,
): Promise<string | NextResponse> {
  const found = await getEditableDesignRepository(organization).loadEditable({
    id: designId,
    credential: { kind: "account", accountId: session.accountId },
  });
  return found.kind === "found" ? session.accountId : notFound(scope, designId);
}

/** The figure cannot be read, so the copy cannot be judged: told apart from a driver failure, answered the same way. */
function figureMisconfigured({
  organization,
  event,
}: KitchenEventScope): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "unavailable",
  });
  return unavailableResponse();
}

function allowanceReached(
  { organization, event }: KitchenEventScope,
  retryAfterSeconds: number,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "refused",
    policy: DAILY_ALLOWANCE_POLICY,
  });
  return rateLimitedResponse(retryAfterSeconds);
}

async function copyKitchen(
  change: KitchenCopy,
  scope: KitchenEventScope,
  name: string,
): Promise<NextResponse> {
  const outcome = await getAccountKitchenStore(change.organization).duplicate({
    accountId: change.session.accountId,
    designId: change.designId,
    name,
  });
  if (outcome.kind === "none") return notFound(scope, change.designId);
  return succeeded(scope, kitchenDuplicatedResponse(outcome.id));
}

/** E5. Hides a sent kitchen from its owner's list; the store stops its share link in the same step. */
export async function hideOwnKitchen(
  change: KitchenChange,
): Promise<NextResponse> {
  const event = "kitchen-hide";
  const scope: KitchenEventScope = {
    organization: change.organization,
    event,
  };
  const refusal = await refusalBeforeMark(event, change);
  if (refusal !== undefined) return refusal;
  const outcome = await getAccountKitchenStore(change.organization).hide({
    accountId: change.session.accountId,
    designId: change.designId,
  });
  if (outcome.kind === "none") return notFound(scope, change.designId);
  if (outcome.kind === "not-sent") {
    return conflict(scope, kitchenNotSentResponse());
  }
  return succeeded(scope, kitchenMarkedResponse());
}

/** E4. Deletes an unsent kitchen from its owner's list by a mark; the store stops its share link in the same step. */
export async function deleteOwnKitchen(
  change: KitchenChange,
): Promise<NextResponse> {
  const event = "kitchen-delete";
  const scope: KitchenEventScope = {
    organization: change.organization,
    event,
  };
  const refusal = await refusalBeforeMark(event, change);
  if (refusal !== undefined) return refusal;
  const outcome = await getAccountKitchenStore(change.organization).markDeleted(
    {
      accountId: change.session.accountId,
      designId: change.designId,
    },
  );
  if (outcome.kind === "none") return notFound(scope, change.designId);
  if (outcome.kind === "sent") return conflict(scope, kitchenSentResponse());
  return succeeded(scope, kitchenMarkedResponse());
}

/** The id's shape first, then the body's name: both cost nothing and count nothing. */
function judgedNameOf(event: ChangeEvent, change: KitchenNaming): JudgedName {
  const unknown = refusalOfIdShape(change, event);
  if (unknown !== undefined) return refusedWith(unknown);
  const body = parseJsonObject(change.bodyText);
  if (body === undefined) return refusedWith(invalidRequestResponse());
  const judgement = judgeKitchenName(
    Object.hasOwn(body, "name") ? body.name : undefined,
  );
  if (judgement.ok) return { kind: "name", name: judgement.name };
  return refusedWith(
    invalidInputResponse([{ field: "name", code: judgement.code }]),
  );
}

async function refusalBeforeMark(
  event: MarkEvent,
  change: KitchenChange,
): Promise<NextResponse | undefined> {
  return (
    refusalOfIdShape(change, event) ??
    (await refusalOfChangeLimit(event, change))
  );
}

function refusalOfIdShape(
  { organization, designId }: KitchenChange,
  event: ChangeEvent,
): NextResponse | undefined {
  return isDesignId(designId)
    ? undefined
    : notFound({ organization, event }, designId);
}

/** Rename, hide and delete are counted in the account's saves bucket, once, before the store is asked. */
async function refusalOfChangeLimit(
  purpose: MarkEvent | "kitchen-rename",
  { organization, session, headers }: KitchenChange,
): Promise<NextResponse | undefined> {
  return answerOfJudgement(
    await judgeAccountSubject({
      organization,
      purpose,
      headers,
      accountId: session.accountId,
    }),
  );
}

/** A copy is a mint (ADR 0147's intent): the network's mint bucket first, and only a request it passed is counted for
 *  the account, as the save judge orders its two. */
async function refusalOfCopyLimit({
  organization,
  session,
  headers,
}: KitchenChange): Promise<NextResponse | undefined> {
  const blocked = answerOfJudgement(
    await judgeAccountBlock({
      organization,
      purpose: "kitchen-duplicate",
      headers,
    }),
  );
  if (blocked !== undefined) return blocked;
  return answerOfJudgement(
    await judgeAccountSubject({
      organization,
      purpose: "kitchen-duplicate",
      headers,
      accountId: session.accountId,
    }),
  );
}

function refusedWith(response: NextResponse): JudgedName {
  return { kind: "refused", response };
}

function notFound(
  { organization, event }: KitchenEventScope,
  designId: string,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "refused",
  });
  return designNotFoundResponse(designId);
}

function conflict(
  { organization, event }: KitchenEventScope,
  response: NextResponse,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "refused",
  });
  return response;
}

function succeeded(
  { organization, event }: KitchenEventScope,
  response: NextResponse,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "succeeded",
  });
  return response;
}
