import {
  classifySignedInAnswer,
  type AccountAnswer,
} from "@/account/account-answer";
import { readJsonOrNothing } from "@/account/send-account-request";
import type { AppLocale } from "@/i18n/routing";
import type {
  PanelPageWire,
  PanelPendingWire,
  PanelVersionsWire,
  TranslationSourceFilter,
  TranslationStatusFilter,
} from "@/translations/panel-wire";
import type { GroupId } from "@/translations/catalogue-groups";
import type { ReviewReference } from "@/translations/text-status";

import { ownValueOf } from "../staff-kitchens-wire-reading";
import {
  askStaffRoute,
  failureOf,
  type StaffReadFailure,
} from "../staff-read-request";
import {
  isPanelPage,
  isPanelPending,
  isPanelVersions,
} from "./translations-wire-reading";

// **What the page asks the panel's routes**. Reads are `GET`s under `no-referrer`; writes are JSON bodies under
// `same-origin`, because the cross-site guard refuses a write whose origin the browser withheld. Nothing here keeps state:
// every request answers with an outcome the screen's hooks sort, and a request that got no answer is a failure, never a
// throw.

export const TRANSLATIONS_PATH = "/api/staff/translations";
const VERSIONS_PATH = `${TRANSLATIONS_PATH}/versions`;
const DRAFT_PATH = `${TRANSLATIONS_PATH}/draft`;
const PUBLISH_PATH = `${TRANSLATIONS_PATH}/publish`;
const PREVIEW_PATH = `${TRANSLATIONS_PATH}/preview`;

const JSON_MEDIA_TYPE = "application/json";
const SAME_ORIGIN_REFERRER_POLICY: ReferrerPolicy = "same-origin";
const OK_STATUS = 200;
const NOT_FOUND_STATUS = 404;
const CONFLICT_STATUS = 409;
const TOO_LARGE_STATUS = 413;
const REFUSED_STATUS = 422;

export interface PanelQuery {
  readonly group: GroupId | "all";
  readonly status: TranslationStatusFilter;
  readonly source: TranslationSourceFilter;
  readonly search: string;
  readonly page: number;
  readonly uiLocale: AppLocale;
}

// ---------------------------------------------------------------------------------------------------------------------
// Reads

export type ReadOutcome<Body> =
  | { readonly kind: "read"; readonly body: Body }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "failed"; readonly failure: StaffReadFailure }
  | { readonly kind: "aborted" };

export function readPanelPage(
  query: PanelQuery,
  signal: AbortSignal,
): Promise<ReadOutcome<PanelPageWire>> {
  const parameters = new URLSearchParams({
    group: query.group,
    status: query.status,
    source: query.source,
    page: String(query.page),
    uiLocale: query.uiLocale,
  });
  if (query.search !== "") parameters.set("q", query.search);
  return read(
    `${TRANSLATIONS_PATH}?${parameters.toString()}`,
    signal,
    isPanelPage,
  );
}

/** One row, asked for by its id and nothing else: what a save is followed by, so the next save names the state it
 *  now finds. Its counts are the one row's, and are not the list's. */
export function readPanelRow(
  rowId: string,
  uiLocale: AppLocale,
  signal: AbortSignal,
): Promise<ReadOutcome<PanelPageWire>> {
  const parameters = new URLSearchParams({ row: rowId, uiLocale });
  return read(
    `${TRANSLATIONS_PATH}?${parameters.toString()}`,
    signal,
    isPanelPage,
  );
}

export function readPendingChanges(
  uiLocale: AppLocale,
  signal: AbortSignal,
): Promise<ReadOutcome<PanelPendingWire>> {
  const parameters = new URLSearchParams({ view: "pending", uiLocale });
  return read(
    `${TRANSLATIONS_PATH}?${parameters.toString()}`,
    signal,
    isPanelPending,
  );
}

export function readVersions(
  page: number,
  uiLocale: AppLocale,
  signal: AbortSignal,
): Promise<ReadOutcome<PanelVersionsWire>> {
  const parameters = new URLSearchParams({ page: String(page), uiLocale });
  return read(
    `${VERSIONS_PATH}?${parameters.toString()}`,
    signal,
    isPanelVersions,
  );
}

async function read<Body>(
  address: string,
  signal: AbortSignal,
  isBody: (body: unknown) => body is Body,
): Promise<ReadOutcome<Body>> {
  const reading = await askStaffRoute(address, signal);
  if (reading.kind === "aborted") return { kind: "aborted" };
  if (reading.kind === "offline") {
    return { kind: "failed", failure: { kind: "offline" } };
  }
  const outcome = classifySignedInAnswer("kitchens", reading.answer);
  if (outcome.kind === "received") {
    return isBody(outcome.body)
      ? { kind: "read", body: outcome.body }
      : { kind: "failed", failure: { kind: "failed" } };
  }
  if (outcome.kind === "unauthenticated" || outcome.kind === "forbidden") {
    return { kind: outcome.kind };
  }
  return { kind: "failed", failure: failureOf(outcome) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Writes

/** What a write came to, in the classes the screen tells apart. A body or route the server refused as malformed is
 *  `failed` too: the screen cannot make the same request better. */
export type WriteOutcome =
  /** `200`. The body is the route's; the caller reads it and trusts nothing of it. */
  | { readonly kind: "succeeded"; readonly body: unknown }
  /** `422`: the text or the change was refused, with the closed code the screen words. */
  | { readonly kind: "refused"; readonly code: string | undefined }
  | { readonly kind: "changed-meanwhile" }
  | { readonly kind: "nothing-to-publish" }
  /** `409`: restoring replaces this many unpublished changes, and the request did not confirm that number. */
  | { readonly kind: "confirm-required"; readonly pendingCount: number }
  | { readonly kind: "version-not-found" }
  | { readonly kind: "too-large" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "forbidden" }
  | { readonly kind: "rate-limited" }
  | { readonly kind: "failed" };

/** The state of the key a save was made from: the two texts the row showed and its review reference. */
export interface ExpectedKeyState {
  readonly ro: string | null;
  readonly ru: string | null;
  readonly reference: ReviewReference | null;
}

export type DraftSaveRequest =
  | {
      readonly kind: "set";
      readonly locale: AppLocale;
      readonly key: string;
      readonly text: string;
      readonly expected: ExpectedKeyState;
    }
  | {
      readonly kind: "reset" | "keep" | "confirm";
      readonly locale: AppLocale;
      readonly key: string;
      readonly expected: ExpectedKeyState;
    };

export function sendDraftSave(
  request: DraftSaveRequest,
): Promise<WriteOutcome> {
  return write("PUT", DRAFT_PATH, request);
}

export interface PublishRequest {
  readonly expectedDraftRevision: string;
  readonly expectedNewestSequenceNumber: number;
}

export function sendPublish(request: PublishRequest): Promise<WriteOutcome> {
  return write("POST", PUBLISH_PATH, request);
}

export interface RestoreRequest {
  readonly versionId: string;
  readonly expectedDraftRevision: string;
  readonly expectedNewestSequenceNumber: number;
  readonly confirmDropped?: number;
}

export function sendRestore(request: RestoreRequest): Promise<WriteOutcome> {
  const { versionId, ...body } = request;
  return write("POST", `${VERSIONS_PATH}/${versionId}/restore`, body);
}

export interface PreviewRequest {
  readonly mail: string;
  readonly locale: AppLocale;
  readonly fields: Readonly<Record<string, string>>;
}

export function sendPreview(request: PreviewRequest): Promise<WriteOutcome> {
  return write("POST", PREVIEW_PATH, request);
}

async function write(
  method: "PUT" | "POST",
  address: string,
  body: object,
): Promise<WriteOutcome> {
  const answer = await answerTo(method, address, body);
  return answer === undefined ? { kind: "failed" } : outcomeOf(answer);
}

async function answerTo(
  method: "PUT" | "POST",
  address: string,
  body: object,
): Promise<AccountAnswer | undefined> {
  try {
    const response = await fetch(address, {
      method,
      headers: { "content-type": JSON_MEDIA_TYPE },
      body: JSON.stringify(body),
      referrerPolicy: SAME_ORIGIN_REFERRER_POLICY,
    });
    return {
      status: response.status,
      retryAfter: response.headers.get("retry-after"),
      body: await readJsonOrNothing(response),
    };
  } catch {
    return undefined;
  }
}

function outcomeOf(answer: AccountAnswer): WriteOutcome {
  return routeWordOutcomeOf(answer) ?? sessionOrFailureOutcomeOf(answer);
}

/** The refusals the panel's routes say with a word of their own, beside the status. */
function routeWordOutcomeOf(answer: AccountAnswer): WriteOutcome | undefined {
  const word = ownValueOf(answer.body, "status");
  if (answer.status === REFUSED_STATUS && word === "refused") {
    const code = ownValueOf(answer.body, "code");
    return {
      kind: "refused",
      code: typeof code === "string" ? code : undefined,
    };
  }
  if (answer.status === CONFLICT_STATUS) return conflictOutcomeOf(answer, word);
  if (answer.status === NOT_FOUND_STATUS && word === "version-not-found") {
    return { kind: "version-not-found" };
  }
  if (answer.status === TOO_LARGE_STATUS && word === "too-large") {
    return { kind: "too-large" };
  }
  return undefined;
}

function conflictOutcomeOf(
  answer: AccountAnswer,
  word: unknown,
): WriteOutcome | undefined {
  if (word === "changed-meanwhile") return { kind: "changed-meanwhile" };
  if (word === "nothing-to-publish") return { kind: "nothing-to-publish" };
  const pendingCount = ownValueOf(answer.body, "pendingCount");
  if (word === "confirm-required" && typeof pendingCount === "number") {
    return { kind: "confirm-required", pendingCount };
  }
  return undefined;
}

function sessionOrFailureOutcomeOf(answer: AccountAnswer): WriteOutcome {
  const outcome = classifySignedInAnswer("kitchens", answer);
  switch (outcome.kind) {
    case "received":
      return answer.status === OK_STATUS
        ? { kind: "succeeded", body: outcome.body }
        : { kind: "failed" };
    case "unauthenticated":
    case "forbidden":
      return { kind: outcome.kind };
    case "rate-limited":
      return { kind: "rate-limited" };
    default:
      return { kind: "failed" };
  }
}
