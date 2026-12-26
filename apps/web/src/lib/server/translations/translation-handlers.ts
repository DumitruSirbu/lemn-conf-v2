import "server-only";

import { NextResponse, type NextRequest } from "next/server";

import {
  TranslationStoreError,
  type OrganizationId,
} from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  ACCOUNT_RESPONSE_HEADERS,
  answerOfJudgement,
  invalidRequestResponse,
  unauthenticatedResponse,
} from "@/lib/server/account/account-responses";
import type { SignedInSession } from "@/lib/server/account/current-session";
import type { SessionCookieReader } from "@/lib/server/account/session-cookie";
import { getAccountStore } from "@/lib/server/account/account-store-instance";
import {
  judgeAccountSubject,
  type AccountKeyedPurpose,
} from "@/lib/server/rate-limit/judge-account-request";
import type { HeaderReader } from "@/lib/server/rate-limit/network-source";
import { readMailIdentity } from "@/lib/server/organization/organization-mail-identity";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";
import {
  readPublicOrigin,
  type PublicOrigin,
} from "@/lib/server/public-origin";
import { actingSessionOf } from "@/lib/server/staff/staff-acting-session";
import { admitStaff } from "@/lib/server/staff/staff-admission";
import type { Judged } from "@/lib/server/staff/staff-body-judgement";
import type {
  DraftSavedWire,
  MailPreviewWire,
  PublishedWire,
  RestoredWire,
  TranslationRefusalStatus,
} from "@/translations/panel-wire";

import { loadEffectiveMessages } from "./effective-messages";
import { readActiveCreatedRows } from "./translation-created-rows";
import { keyCatalogueOf } from "./translation-deployed";
import { saveDraftChange } from "./translation-draft-service";
import {
  judgedDraftSave,
  judgedPanelQuery,
  judgedPreview,
  judgedPublish,
  judgedRestore,
  judgedVersionsQuery,
  isVersionIdShape,
} from "./translation-requests";
import {
  previewAccountMail,
  type MailPreviewRequest,
} from "./translation-mail-preview";
import {
  panelLabelsOf,
  readPendingChanges,
  readTranslationPage,
  readVersionsPage,
  type AccountDirectory,
} from "./translation-panel-read";
import {
  publishDraft,
  restoreVersionToDraft,
} from "./translation-publish-service";
import { getTranslationStore } from "./translation-stores";

// **The panel's routes' work**: `translation.edit` on a live session with a confirmed address; the body
// judged against the closed sets; the account's own bucket, which fails closed and is not lifted by `rate-limit.exempt`
// (ADR 0187 decision 5); then the service, whose store writes the change and its audit row in one statement or neither.
// The route handlers hold none of this: they read the body to its bound and call one function here.
//
// The order of every request: session and capability (`401`, `403`), the body (`400`: a key or a language outside the
// closed sets writes nothing and spends nothing), the bucket (`429`, or `503` where it cannot be counted), the store.
// Viewing writes no audit row (ADR 0188 R7).

const CAPABILITY = "translation.edit";

/** The log event of each route, defined once: the routes name their failure wrapper by it too. */
export const TRANSLATION_EVENTS = {
  read: "staff-translations",
  draft: "staff-translation-draft",
  publish: "staff-translation-publish",
  restore: "staff-translation-restore",
  preview: "staff-translation-preview",
} as const satisfies Record<string, AccountEvent>;

type TranslationEvent =
  (typeof TRANSLATION_EVENTS)[keyof typeof TRANSLATION_EVENTS];

type TranslationBucket = Extract<
  AccountKeyedPurpose,
  `staff-translation${string}`
>;

const BUCKET_OF_EVENT = {
  "staff-translations": "staff-translations-read",
  "staff-translation-draft": "staff-translation-draft",
  "staff-translation-publish": "staff-translation-publish",
  "staff-translation-restore": "staff-translation-restore",
  "staff-translation-preview": "staff-translation-preview",
} as const satisfies Record<TranslationEvent, TranslationBucket>;

export interface TranslationReadRequest {
  readonly request: NextRequest;
}

export interface TranslationWriteRequest {
  readonly cookies: SessionCookieReader;
  readonly headers: HeaderReader;
  /** The body's text, already read to its bound by the route. */
  readonly bodyText: string;
}

export interface TranslationRestoreRequest extends TranslationWriteRequest {
  /** The URL segment as it arrived: its shape is judged here. */
  readonly versionId: string;
}

// ---------------------------------------------------------------------------------------------------------------------
// Reads

/** The page's data (`view=rows`, the default), or the publish dialog's list (`view=pending`). */
export async function readTranslationsAsStaff({
  request,
}: TranslationReadRequest): Promise<NextResponse> {
  const event = TRANSLATION_EVENTS.read;
  return servedAsStaff(event, request, async (staff) => {
    const { organization } = staff;
    const judged = judgedPanelQuery(request.nextUrl.searchParams);
    if (judged.kind === "refused")
      return refusal({ organization, event }, judged.response);
    const limited = await refusalOfBucket(event, staff, request.headers);
    if (limited !== undefined) return limited;
    const store = getTranslationStore(organization);
    const query = judged.value;
    const catalogue = keyCatalogueOf(
      (await readActiveCreatedRows(organization)).rows,
    );
    if (query.view === "pending") {
      const pending = await readPendingChanges(
        store,
        accountDirectoryOf(organization),
        catalogue,
      );
      return succeeded({ organization, event }, pending);
    }
    const labels = panelLabelsOf(
      await loadEffectiveMessages(organization, query.uiLocale),
    );
    return succeeded(
      { organization, event },
      await readTranslationPage(store, labels, query, catalogue),
    );
  });
}

export async function readTranslationVersionsAsStaff({
  request,
}: TranslationReadRequest): Promise<NextResponse> {
  const event = TRANSLATION_EVENTS.read;
  return servedAsStaff(event, request, async (staff) => {
    const { organization } = staff;
    const judged = judgedVersionsQuery(request.nextUrl.searchParams);
    if (judged.kind === "refused")
      return refusal({ organization, event }, judged.response);
    const limited = await refusalOfBucket(event, staff, request.headers);
    if (limited !== undefined) return limited;
    const { page, uiLocale } = judged.value;
    const labels = panelLabelsOf(
      await loadEffectiveMessages(organization, uiLocale),
    );
    const versions = await readVersionsPage(
      getTranslationStore(organization),
      accountDirectoryOf(organization),
      labels,
      page,
      keyCatalogueOf((await readActiveCreatedRows(organization)).rows),
    );
    return succeeded({ organization, event }, versions);
  });
}

/**
 * Who a panel request is, and the organization its host named: resolved once, by the admission, and passed down from there
 * to every store, cache and bucket the request touches.
 */
interface TranslationScope {
  readonly organization: OrganizationId;
  readonly event: TranslationEvent;
}

interface AdmittedStaff {
  readonly session: SignedInSession;
  readonly organization: OrganizationId;
}

async function servedAsStaff(
  event: TranslationEvent,
  request: NextRequest,
  serve: (staff: AdmittedStaff) => Promise<NextResponse>,
): Promise<NextResponse> {
  const admission = await admitStaff({
    cookies: request.cookies,
    event,
    capability: CAPABILITY,
  });
  if (admission.kind === "refused") return admission.response;
  return answeringStoreErrors(
    { organization: admission.organization, event },
    () => serve(admission),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Writes

export function saveTranslationDraftAsStaff(
  request: TranslationWriteRequest,
): Promise<NextResponse> {
  const event = TRANSLATION_EVENTS.draft;
  return writtenAsStaff({
    event,
    request,
    judge: judgedDraftSave,
    work: async ({ session, organization, request: { cookies }, value }) => {
      const saved = await saveDraftChange(
        {
          store: getTranslationStore(organization),
          now: () => new Date(),
          createdRows: async () =>
            (await readActiveCreatedRows(organization)).rows,
        },
        {
          command: value.command,
          expected: value.expected,
          accountId: session.accountId,
          session: actingSessionOf(cookies),
        },
      );
      switch (saved.kind) {
        case "saved":
        case "unchanged":
          return succeeded(
            { organization, event },
            savedBody(saved.draftRevision),
          );
        case "refused":
          return refusedWith({ organization, event }, 422, {
            status: "refused",
            code: saved.code,
          });
        case "changed-meanwhile":
          return statusAnswer(
            { organization, event },
            409,
            "changed-meanwhile",
          );
      }
    },
  });
}

export function publishTranslationsAsStaff(
  request: TranslationWriteRequest,
): Promise<NextResponse> {
  const event = TRANSLATION_EVENTS.publish;
  return writtenAsStaff({
    event,
    request,
    judge: judgedPublish,
    work: async ({ session, organization, request: { cookies }, value }) => {
      const published = await publishDraft(getTranslationStore(organization), {
        expectedDraftRevision: value.expectedDraftRevision,
        expectedNewestSequenceNumber: value.expectedNewestSequenceNumber,
        accountId: session.accountId,
        session: actingSessionOf(cookies),
      });
      switch (published.kind) {
        case "published": {
          const body: PublishedWire = {
            status: "published",
            sequenceNumber: published.sequenceNumber,
            changeCount: published.changeCount,
          };
          return succeeded({ organization, event }, body);
        }
        case "changed-meanwhile":
          return statusAnswer(
            { organization, event },
            409,
            "changed-meanwhile",
          );
        case "nothing-to-publish":
          return statusAnswer(
            { organization, event },
            409,
            "nothing-to-publish",
          );
        case "too-large":
          return statusAnswer({ organization, event }, 413, "too-large");
      }
    },
  });
}

export function restoreTranslationVersionAsStaff(
  request: TranslationRestoreRequest,
): Promise<NextResponse> {
  const event = TRANSLATION_EVENTS.restore;
  return writtenAsStaff({
    event,
    request,
    judge: (bodyText) =>
      isVersionIdShape(request.versionId)
        ? judgedRestore(bodyText)
        : notFoundJudgement(),
    work: async ({ session, organization, request: { cookies }, value }) => {
      const restored = await restoreVersionToDraft(
        getTranslationStore(organization),
        {
          versionId: request.versionId,
          expectedDraftRevision: value.expectedDraftRevision,
          expectedNewestSequenceNumber: value.expectedNewestSequenceNumber,
          confirmDropped: value.confirmDropped,
          catalogue: keyCatalogueOf(
            (await readActiveCreatedRows(organization)).rows,
          ),
          accountId: session.accountId,
          session: actingSessionOf(cookies),
          at: new Date(),
        },
      );
      switch (restored.kind) {
        case "restored": {
          const body: RestoredWire = {
            status: "restored",
            draftRevision: restored.draftRevision,
            fromSequenceNumber: restored.fromSequenceNumber,
          };
          return succeeded({ organization, event }, body);
        }
        case "changed-meanwhile":
          return statusAnswer(
            { organization, event },
            409,
            "changed-meanwhile",
          );
        case "version-not-found":
          return statusAnswer(
            { organization, event },
            404,
            "version-not-found",
          );
        case "confirm-required":
          return refusedWith({ organization, event }, 409, {
            status: "confirm-required",
            pendingCount: restored.pendingCount,
          });
        case "too-large":
          return statusAnswer({ organization, event }, 413, "too-large");
      }
    },
  });
}

export function previewTranslationMailAsStaff(
  request: TranslationWriteRequest,
): Promise<NextResponse> {
  const event = TRANSLATION_EVENTS.preview;
  return writtenAsStaff({
    event,
    request,
    judge: judgedPreview,
    work: async ({ organization, value }) => {
      const identity = await previewIdentityOf(organization);
      const previewed = await previewAccountMail(
        getTranslationStore(organization),
        {
          mail: value.mail,
          locale: value.locale,
          fields: value.fields,
          ...identity,
        },
      );
      if (previewed.kind === "refused") {
        return refusedWith({ organization, event }, 422, {
          status: "refused",
          code: previewed.code,
        });
      }
      const body: MailPreviewWire = {
        status: "previewed",
        subject: previewed.content.subject,
        text: previewed.content.text,
        html: previewed.content.html,
      };
      return succeeded({ organization, event }, body);
    },
  });
}

interface WriteWork<Input> extends AdmittedStaff {
  readonly request: TranslationWriteRequest;
  readonly value: Input;
}

async function writtenAsStaff<Input>(parts: {
  readonly event: TranslationEvent;
  readonly request: TranslationWriteRequest;
  readonly judge: (bodyText: string) => Judged<Input>;
  readonly work: (work: WriteWork<Input>) => Promise<NextResponse>;
}): Promise<NextResponse> {
  const { event, request, judge, work } = parts;
  const admission = await admitStaff({
    cookies: request.cookies,
    event,
    capability: CAPABILITY,
  });
  if (admission.kind === "refused") return admission.response;
  const judged = judge(request.bodyText);
  const scope = { organization: admission.organization, event };
  if (judged.kind === "refused") return refusal(scope, judged.response);
  const limited = await refusalOfBucket(event, admission, request.headers);
  if (limited !== undefined) return limited;
  return answeringStoreErrors(scope, () =>
    work({
      session: admission.session,
      organization: admission.organization,
      request,
      value: judged.value,
    }),
  );
}

function notFoundJudgement(): Judged<never> {
  return {
    kind: "refused",
    response: jsonOf({ status: "version-not-found" }, 404),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// The limiter, the store's failures, and the answers

/** One request counted in the account's own bucket, in the organization of its host, before the store is asked; a bucket that cannot be counted is `503`. */
async function refusalOfBucket(
  event: TranslationEvent,
  { session, organization }: AdmittedStaff,
  headers: HeaderReader,
): Promise<NextResponse | undefined> {
  return answerOfJudgement(
    await judgeAccountSubject({
      organization,
      purpose: BUCKET_OF_EVENT[event],
      headers,
      accountId: session.accountId,
    }),
  );
}

/**
 * What a `TranslationStoreError` becomes, by its `failure`: no live session behind a write is `401`, a request the store
 * refused is `400`, every other kind is rethrown to the route's `503`, with no detail.
 */
async function answeringStoreErrors(
  scope: TranslationScope,
  work: () => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof TranslationStoreError)) throw error;
    if (error.failure === "not-recorded") {
      return refusal(scope, unauthenticatedResponse());
    }
    if (error.failure === "invalid-request") {
      return refusal(scope, invalidRequestResponse());
    }
    throw error;
  }
}

/** The directory of the request's organization: an account id of another organization finds no e-mail. */
function accountDirectoryOf(organization: OrganizationId): AccountDirectory {
  const accounts = getAccountStore(organization);
  return {
    async emailsOf(accountIds) {
      const found = await Promise.all(
        accountIds.slice(0, MOST_ACCOUNTS_LOOKED_UP).map(async (id) => {
          const lookup = await accounts.findById(id);
          return [
            id,
            lookup.kind === "found" ? lookup.account.email : null,
          ] as const;
        }),
      );
      return new Map(found);
    },
  };
}

/** A publish dialog or a versions page names a handful of people; a corrupt draft cannot make it look up thousands. */
const MOST_ACCOUNTS_LOOKED_UP = 50;

/** The origin a preview's link is built on when the organization has none of its own: a fixed example one. */
const FALLBACK_PREVIEW_ORIGIN = "https://example.com";

/** The organization's mail identity could not stand behind a preview: none of its mail would be sent either. */
class PreviewIdentityUnavailable extends Error {
  constructor() {
    super("The organization's mail identity is not usable for a preview.");
    this.name = "PreviewIdentityUnavailable";
  }
}

/**
 * What a preview shows of the organization: its own origin when its identity has one (the deployment's for an
 * organization that uses it), the example one when it has none, and its own name, so a preview shows no other
 * organization's origin or name. An identity that cannot be read, or whose name is refused, is no preview: the
 * rethrown error is the route's `503` with no detail.
 */
async function previewIdentityOf(
  organization: OrganizationId,
): Promise<Pick<MailPreviewRequest, "origin" | "displayName">> {
  const outcome = await readMailIdentity(organization);
  if (outcome.kind !== "resolved") throw new PreviewIdentityUnavailable();
  const { origin, displayName } = outcome.identity;
  return {
    origin: origin.status === "origin" ? origin.origin : exampleOrigin(),
    displayName,
  };
}

function exampleOrigin(): PublicOrigin {
  const fallback = readPublicOrigin({
    [PUBLIC_ORIGIN_VARIABLE]: FALLBACK_PREVIEW_ORIGIN,
  });
  if (fallback.status !== "configured") {
    throw new Error("The fixed preview origin is not a public origin.");
  }
  return fallback.origin;
}

function savedBody(draftRevision: string): DraftSavedWire {
  return { status: "saved", draftRevision };
}

function refusal(
  { organization, event }: TranslationScope,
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
  { organization, event }: TranslationScope,
  body: object,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event,
    outcome: "succeeded",
  });
  return jsonOf(body, 200);
}

function statusAnswer(
  scope: TranslationScope,
  status: number,
  word: TranslationRefusalStatus,
): NextResponse {
  return refusal(scope, jsonOf({ status: word }, status));
}

function refusedWith(
  scope: TranslationScope,
  status: number,
  body: object,
): NextResponse {
  return refusal(scope, jsonOf(body, status));
}

function jsonOf(body: object, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: ACCOUNT_RESPONSE_HEADERS });
}
