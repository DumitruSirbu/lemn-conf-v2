import {
  describeDesignValidationIssues,
  describeSchemaIssues,
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  CurrentDesignSchema,
  MAX_DESIGN_BYTES,
  fatalDesignValidationIssues,
  validateDesignForCatalog,
} from "@lemnaria/configurator-domain";
import type { Design } from "@lemnaria/configurator-domain";
import {
  isDesignRevision,
  type DesignRevision,
  type OrganizationId,
  type OrganizationKind,
  type RequestVisitor,
  type SaveCredential,
  type SaveOutcome,
} from "@lemnaria/persistence";
import { NextResponse, type NextRequest } from "next/server";

import {
  designErrorResponse,
  designNotFoundResponse,
  invalidBodyResponse,
  payloadTooLargeResponse,
  PER_CREDENTIAL_HEADERS,
  revisionRequiredResponse,
  writeForbiddenResponse,
} from "@/lib/server/design-errors";
import {
  readUtf8BodyWithLimit,
  type BoundedBodyFailure,
} from "@/lib/server/read-body-with-limit";
import {
  editingAccountIdOf,
  readRequestDesignAccess,
} from "@/lib/server/account/design-reader";
import { touchCurrentSession } from "@/lib/server/account/current-session";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import {
  mayAuthorPresetsAs,
  readSessionFailingClosed,
} from "@/lib/server/preset/preset-authoring-policy";
import { readDesignRouteOrganization } from "@/lib/server/design-route-organization";
import {
  refusalOfLockedAdditions,
  type PremiumSave,
} from "@/lib/server/entitlement/premium-save-check";
import { unplacedKindFailure } from "@/lib/server/organization/unplaced-kind-failure";
import { presetToUpdateOf } from "@/lib/server/preset/preset-update-target";
import {
  refusalOfReadLimitUnlessExempt,
  refusalOfSaveLimitUnlessExempt,
} from "@/lib/server/rate-limit/limits-unless-exempt";
import { getRepository } from "@/lib/server/repository";
import {
  refreshVisitorCookie,
  resolveRequestVisitor,
} from "@/lib/server/visitor";
import {
  hasWriteCredentialFor,
  readWriteTokenHash,
  refreshWriteTokenCookie,
} from "@/lib/server/write-token";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** Either the design the body carried or the response that refuses it, tagged so a caller cannot
 *  forget which it holds. */
type ReadDesignOutcome =
  | { readonly ok: true; readonly design: Design }
  | { readonly ok: false; readonly response: NextResponse };

/**
 * Where a save states the revision it edits. A header, not a body field: the body is the `Design`
 * document and `CurrentDesignSchema` is strict. Not `If-Match`: its failure is a `412` where this
 * route answers `409`, which the client's reload-or-overwrite choice is written against, and a proxy
 * or CDN may act on `If-Match`. A custom header is inert to every intermediary.
 */
const EXPECTED_REVISION_HEADER = "x-expected-revision";

/**
 * Gated to the owning browser or the owning account's session (ADR 0114 decision 5, ADR 0172 D9). A request
 * with neither a well-formed visitor cookie nor a client session, a foreign cookie, another account's session
 * and an unknown id are one outcome, `designNotFoundResponse`, so no branch here can tell a caller which it
 * hit; the first never reaches the repository.
 *
 * `canWrite` exists because the write-token cookie is `HttpOnly`: without it a panel could only learn
 * whether it may edit by attempting an edit (§9 rules out warn-after-click). It is true for a browser that
 * holds the design's write token, and for the session of the account that owns the design (never for a
 * session on a design the account does not own). Each is a credential `PUT`/`PATCH` accept (`saveCredentialOf`), and
 * the session's half is derived from the same `mayEdit` the save reads (`editingAccountIdOf`). It is a boolean; no
 * token, hash or fragment leaves this handler.
 *
 * `canAuthorPresets` is the same kind of fact: the server's answer, by the policy the preset save route asks, to
 * whether the editor may show its save-as-preset control (ADR 0112 decision 2, bullet 3). It is true only for a browser
 * that holds the write token, never for a session alone: the preset save route re-proves the write token and the
 * visitor (`loadAuthorized`) and asks the policy again, and an account session carries neither.
 *
 * `presetToUpdate` is the server's decision, from the binding, of which preset the editor updates (ADR 0186 decision 7):
 * `null` unless the request holds the design's write token, its session holds `preset.manage`, a binding names a live
 * preset and the preset's room is the design's. It reads no binding before the first two hold, and any doubt is `null`.
 *
 * It is advisory, never the authorisation decision. Nothing may be written on the strength of a
 * `canWrite` this route returned: `PUT`/`PATCH` make the hash part of `saveAuthorized`'s own `update`
 * predicate, and a check-then-write window is what ADR 0019 closes.
 *
 * Counted as a read before the design's own credentials and lookups, so a refusal is the same for an owner and a
 * stranger and says nothing of whether the design exists. An exempt session (ADR 0187) is not counted; the exemption's
 * session lookup never names the design, so it may precede the limiter.
 */
export async function GET(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  const { id } = await params;
  const requested = await readDesignRouteOrganization("load");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const limited = await refusalOfReadLimitUnlessExempt(organization, request);
  if (limited) return limited;
  const { accessor, accountMayEdit } = await readRequestDesignAccess(
    organization,
    request.cookies,
  );
  if (accessor === undefined) return designNotFoundResponse(id);
  if (accessor.accountId !== undefined && !isCrossSiteRequest(request)) {
    await touchCurrentSession(organization, request.cookies);
  }

  try {
    const outcome = await getRepository(organization).loadOwned({
      id,
      accessor,
    });
    if (outcome.kind === "none") return designNotFoundResponse(id);
    const holdsWriteToken = hasWriteCredentialFor(request.cookies, id);
    // One session read serves both presets answers, and only a request that carries the write token cookie reads it.
    const session = holdsWriteToken
      ? await readSessionFailingClosed(request, organization)
      : undefined;
    const canWriteAsAccount =
      accountMayEdit && outcome.isOwnedByAccount === true;
    return NextResponse.json(
      {
        id,
        design: outcome.design,
        revision: outcome.revision,
        canWrite: holdsWriteToken || canWriteAsAccount,
        canAuthorPresets: session !== undefined && mayAuthorPresetsAs(session),
        presetToUpdate:
          session === undefined
            ? null
            : await presetToUpdateOf({
                organization,
                designId: id,
                design: outcome.design,
                session,
              }),
      },
      { headers: PER_CREDENTIAL_HEADERS },
    );
  } catch (error) {
    return designErrorResponse({
      organizationId: organization,
      operation: "load",
      error,
    });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  return saveDesign(request, await params);
}

export async function PATCH(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  return saveDesign(request, await params);
}

/**
 * Shared by `PUT` and `PATCH`: a save is a full replacement either way, and the body is the `Design`
 * document itself. A request with neither a write-token cookie for this design nor a session of an account that may
 * edit is refused before its body is read. One carrying either is still not trusted here: the credential goes to
 * `saveAuthorized`, part of the `update` predicate. There must be no verification step in this file; a check here
 * followed by a write there is the time-of-check/time-of-use window ADR 0019 rejects.
 */
async function saveDesign(
  request: NextRequest,
  { id }: { id: string },
): Promise<NextResponse> {
  // Before the credential, whose account arm reads the session under it; a host that resolves to nothing is answered
  // before any credential is judged.
  const requested = await readDesignRouteOrganization("save");
  if (requested.kind === "refused") return requested.response;
  const { organization, organizationKind } = requested;
  const credential = await saveCredentialOf(organization, request, id);
  if (credential === undefined) return writeForbiddenResponse(organization);
  // After the credential check and before the body is read: an unauthorised caller must not be able
  // to tell this refusal from the 403.
  const expectedRevision = readExpectedRevision(request);
  if (expectedRevision === undefined)
    return revisionRequiredResponse(organization);

  // Counted after the two refusals that are not, and before the body is read: a refusal reads no body, writes no row
  // and touches no cookie, and nothing of the limiter runs between the write and its answer. An exempt session is not
  // counted.
  const limited = await refusalOfSaveLimitUnlessExempt(
    organization,
    request,
    credential,
  );
  if (limited) return limited;
  // The account arm is the session's, and `saveCredentialOf` already answered a cross-site request as no credential.
  // After the limiter, so a refusal writes no row; bookkeeping that fails never fails the save.
  if (credential.kind === "account") {
    await touchCurrentSession(organization, request.cookies);
  }

  try {
    // Inside the try: `readDesign` is not expected to throw, but nothing above a `try` has a handler.
    const body = await readDesign(organization, request);
    if (!body.ok) return body.response;
    const locked = await refusalOfLockedAdditionsIn(organizationKind, {
      organization,
      request,
      id,
      candidate: body.design,
      credential,
      expectedRevision,
    });
    if (locked !== undefined) return locked;

    const saved = await getRepository(organization).saveAuthorized({
      id,
      design: body.design,
      credential,
      expectedRevision,
      requestVisitor: requestVisitorOf(request, credential),
    });

    const response = NextResponse.json({
      id: saved.id,
      revision: saved.revision,
    });
    if (credential.kind === "write-token") {
      refreshCookiesAfterTokenSave({ request, response }, id, saved);
    }
    return response;
  } catch (error) {
    return designErrorResponse({
      organizationId: organization,
      operation: "save",
      error,
    });
  }
}

/**
 * What a consumer organization's save may not add (M21 W4). Asked after the body is valid and before `saveAuthorized`,
 * which stays the only authority to write. A manufacturer is never asked: it reads no row, no session and no pass. A
 * kind outside the union throws, and the save's own handler answers it.
 */
function refusalOfLockedAdditionsIn(
  organizationKind: OrganizationKind,
  save: PremiumSave,
): Promise<NextResponse | undefined> {
  switch (organizationKind) {
    case "consumer":
      return refusalOfLockedAdditions(save);
    case "manufacturer":
      return Promise.resolve(undefined);
    default:
      return Promise.reject(unplacedKindFailure("A save", organizationKind));
  }
}

/**
 * The credential a save presents, or `undefined`. The write token, when the request carries one, exactly as before: the
 * session is not read, and nothing about this arm depends on whether there is one. Otherwise the session of an account
 * that may edit (ADR 0172 D9), and only for a request from this site, asked first: a cross-site request is answered as
 * one with no credential, so a sibling origin learns nothing from it and the session is not even read. Every cause of
 * "no credential" is the same `undefined`; whether the design is that account's is the repository's predicate to say.
 */
async function saveCredentialOf(
  organization: OrganizationId,
  request: NextRequest,
  id: string,
): Promise<SaveCredential | undefined> {
  const writeTokenHash = readWriteTokenHash(request, id);
  if (writeTokenHash !== undefined) {
    return { kind: "write-token", hash: writeTokenHash };
  }
  if (isCrossSiteRequest(request)) return undefined;
  const accountId = await editingAccountIdOf(organization, request.cookies);
  return accountId === undefined ? undefined : { kind: "account", accountId };
}

const ABSENT_VISITOR: RequestVisitor = { kind: "absent" };

/** The visitor the token arm checks `ownsVisitor` against. The account arm names none: it refreshes no visitor cookie,
 *  so there is nothing to own. */
function requestVisitorOf(
  request: NextRequest,
  credential: SaveCredential,
): RequestVisitor {
  return credential.kind === "write-token"
    ? resolveRequestVisitor(request.cookies)
    : ABSENT_VISITOR;
}

/**
 * A token save keeps edit access and the visitor identity alive on the same clock. `refreshVisitorCookie`
 * re-emits only the request's own well-formed value and never mints one (no save changes ownership), and only when
 * `saved.ownsVisitor`, so a value another tab has rotated away is not re-emitted (ADR 0114 Amendment H3). A session
 * save never calls this: it sets no cookie at all.
 */
function refreshCookiesAfterTokenSave(
  context: { request: NextRequest; response: NextResponse },
  id: string,
  saved: SaveOutcome,
): void {
  refreshWriteTokenCookie(context, id);
  if (saved.ownsVisitor) refreshVisitorCookie(context);
}

/** The revision the caller claims to be editing, or `undefined`. Absent and malformed are one case on
 *  purpose: telling them apart would describe this route's parser to a caller. */
function readExpectedRevision(
  request: NextRequest,
): DesignRevision | undefined {
  const header = request.headers.get(EXPECTED_REVISION_HEADER);
  if (header === null || !isDesignRevision(header)) return undefined;
  return header;
}

/**
 * The `Design` the request body carries, or the response that refuses it. Three gates, in the order
 * their cost demands: the size gate reads the stream itself, so an oversized body is cut off rather
 * than parsed; then the parse, which throws on a truncated or empty body; then the executable
 * contract, since a document can pass `CurrentDesignSchema` and still name a body no catalogue entry
 * covers, which every reader of the shared link would then crash on.
 *
 * The client is told only that the payload was rejected, with a stable code, never why. Reasons are
 * logged as bounded shapes, not the body, which is attacker-supplied and unbounded.
 */
async function readDesign(
  organization: OrganizationId,
  request: NextRequest,
): Promise<ReadDesignOutcome> {
  const raw = await readUtf8BodyWithLimit(request.body, MAX_DESIGN_BYTES);
  if (!raw.ok)
    return { ok: false, response: refuseUnreadBody(organization, raw.failure) };

  const parsed = parseJson(raw.value);
  if (!parsed.ok) {
    return {
      ok: false,
      response: invalidBodyResponse({
        organizationId: organization,
        reason: "request body was not parseable JSON",
      }),
    };
  }

  const result = CurrentDesignSchema.safeParse(parsed.value);
  if (!result.success) {
    return {
      ok: false,
      response: invalidBodyResponse({
        organizationId: organization,
        reason: describeSchemaIssues(result.error.issues),
      }),
    };
  }
  return (
    refuseUnexecutableDesign(organization, result.data) ?? {
      ok: true,
      design: result.data,
    }
  );
}

/** A body that never arrived, as a handled response: an oversized payload answers 413; a stream that
 *  broke mid-flight produced no document and answers 400, like truncated JSON. */
function refuseUnreadBody(
  organization: OrganizationId,
  failure: BoundedBodyFailure,
): NextResponse {
  return failure === "too-large"
    ? payloadTooLargeResponse()
    : invalidBodyResponse({
        organizationId: organization,
        reason: "request body stream failed before it completed",
      });
}

/** The load path's validator, at the write seam: reject here, not on every later read. */
function refuseUnexecutableDesign(
  organization: OrganizationId,
  design: Design,
): { readonly ok: false; readonly response: NextResponse } | undefined {
  const issues = fatalDesignValidationIssues(
    validateDesignForCatalog(
      design,
      buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
    ),
  );
  if (issues.length === 0) return undefined;
  return {
    ok: false,
    response: invalidBodyResponse({
      organizationId: organization,
      reason: describeDesignValidationIssues(issues),
    }),
  };
}

/** `JSON.parse` as a value rather than a throw, so `readDesign` reads as three gates in a row. */
function parseJson(
  text: string,
): { readonly ok: true; readonly value: unknown } | { readonly ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}
