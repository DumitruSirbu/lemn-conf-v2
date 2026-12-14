import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  presetRoomOf,
  refusalOfPresetCandidate,
  type Design,
} from "@lemnaria/configurator-domain";
import {
  isWithinPresetDesignBound,
  PresetLibraryFullError,
  PresetRepositoryError,
  StaffPresetStoreError,
  type OrganizationId,
  type PresetToRecord,
  type ReplacePresetContentRequest,
  type ReplacePresetContentResult,
} from "@lemnaria/persistence";
import { NextResponse, type NextRequest } from "next/server";

import {
  designErrorResponse,
  designNotFoundResponse,
} from "@/lib/server/design-errors";
import { reportAccountEvent } from "@/lib/server/account/account-log";
import {
  reportDesignFailure,
  reportDesignRefusal,
} from "@/lib/server/design-failure-log";
import { isCrossSiteRequest } from "@/lib/server/cross-site-request";
import { organizationOfFailedRequest } from "@/lib/server/organization/organization-of-failed-request";
import { mayAuthorPresets } from "@/lib/server/preset/preset-authoring-policy";
import {
  checkPresetSubmission,
  expectedContentRevisionOf,
  readPresetSaveBody,
  type PresetSaveBody,
  type PresetSubmission,
} from "@/lib/server/preset/preset-save-body";
import {
  PRESET_AUTHORING_REFUSED,
  PRESET_CROSS_SITE_REFUSED,
  PRESET_UPDATE_DESIGN_STALE,
  PRESET_UPDATE_NO_BINDING,
  PRESET_UPDATE_NOT_PERMITTED,
  PRESET_UPDATE_ROOM_REFUSED,
  PRESET_UPDATE_TARGET_GONE,
  presetCandidateRefusedResponse,
  presetChangedResponse,
  presetLibraryFullResponse,
  presetRequestInvalidResponse,
  presetRoomDiffersResponse,
  presetSavedResponse,
  presetStaleResponse,
  presetTooLargeResponse,
  presetUpdatedResponse,
  presetUpdateRefusedAsNotFound,
  writesPresetSaveLine,
  type RefusalWriter,
} from "@/lib/server/preset/preset-save-responses";
import {
  judgeUpdateTarget,
  liveBindingOf,
  presetManagerSessionOf,
  type PresetUpdateTarget,
} from "@/lib/server/preset/preset-update-target";
import { readDesignRouteOrganization } from "@/lib/server/design-route-organization";
import { refusalOfPresetCreationCap } from "@/lib/server/rate-limit/judge-preset-creation";
import { refusalOfSaveLimitUnlessExempt } from "@/lib/server/rate-limit/limits-unless-exempt";
import { presetUnavailableResponse } from "@/lib/server/rate-limit/rate-limited-response";
import { getPresetRepository } from "@/lib/server/preset/preset-repository-instance";
import { getAuthorizedDesignRepository } from "@/lib/server/repository";
import { actingSessionOf } from "@/lib/server/staff/staff-acting-session";
import { refusalOfBucket } from "@/lib/server/staff/staff-preset-request";
import { getStaffPresetStore } from "@/lib/server/staff/staff-preset-store-instance";
import { readVisitorHash } from "@/lib/server/visitor";
import { readWriteTokenHash } from "@/lib/server/write-token";

interface RouteParams {
  params: Promise<{ id: string }>;
}

/** The pair the credential check requires (ADR 0114 decision G4), present together or not at all. */
interface AuthorCredentials {
  readonly writeTokenHash: string;
  readonly visitorHash: string;
}

/**
 * Saves the design's stored kitchen as a preset (ADR 0112 decisions 3 and 4, Amendment A). It
 * lives under the design's own path because the write-token cookie is scoped to it: only the browser that holds both
 * credentials can publish this design, and the credentials are compared in SQL by the load. The request names the
 * revision the editor shows, an optional name and the image, and never a document: what is kept is the stored design.
 *
 * The order is the share route's, then the rest, and every refusal before the insert leaves no row. A credential
 * refusal, a cross-site request and a policy refusal answer `designNotFoundResponse` byte for byte (ADR 0114 G4).
 * The day's cap over every caller is asked last, immediately before the insert, so a save that is refused before it
 * spends nothing. A save that reaches the insert spends one token even when a full library then refuses it
 * (`PRESET_LIBRARY_FULL`), because the cap is taken before the insert: an accepted cost, provisional.
 */
export async function POST(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  const { id } = await params;
  if (isCrossSiteRequest(request)) {
    reportDesignRefusal({
      organizationId: await organizationOfFailedRequest(),
      operation: "preset-save",
      refusal: PRESET_CROSS_SITE_REFUSED,
    });
    return designNotFoundResponse(id);
  }
  // Before the authoring policy, which takes the organization resolved here: a host that resolves to nothing is the
  // framework's `404` and one that cannot be told is `503`, never a save refused as unauthorised.
  const requested = await readDesignRouteOrganization("preset-save");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const credentials = authorCredentialsFor(request, id);
  if (!credentials) return designNotFoundResponse(id);
  if (!(await mayAuthorPresets(request, organization))) {
    reportDesignRefusal({
      organizationId: organization,
      operation: "preset-save",
      refusal: PRESET_AUTHORING_REFUSED,
    });
    return designNotFoundResponse(id);
  }
  const limited = await refusalOfSaveLimitUnlessExempt(organization, request, {
    kind: "write-token",
    hash: credentials.writeTokenHash,
  });
  if (limited) return limited;

  try {
    return await saveAsPreset({ organization, request, id, credentials });
  } catch (error) {
    return failureResponseFor(organization, error);
  }
}

/** Absent either credential, the repository is never asked, so the refusal costs no query and does not reveal
 *  whether the other would have mattered. */
function authorCredentialsFor(
  request: NextRequest,
  id: string,
): AuthorCredentials | undefined {
  const writeTokenHash = readWriteTokenHash(request, id);
  const visitorHash = readVisitorHash(request.cookies);
  if (writeTokenHash === undefined || visitorHash === undefined) {
    return undefined;
  }
  return { writeTokenHash, visitorHash };
}

interface PresetSave {
  readonly organization: OrganizationId;
  readonly request: NextRequest;
  readonly id: string;
  readonly credentials: AuthorCredentials;
}

async function saveAsPreset({
  organization,
  request,
  id,
  credentials,
}: PresetSave): Promise<NextResponse> {
  const write = writesPresetSaveLine(organization);
  const read = await readPresetSaveBody(organization, request);
  if (!read.ok) return read.response;

  const stored = await getAuthorizedDesignRepository(
    organization,
  ).loadAuthorized({
    id,
    ...credentials,
  });
  if (stored.kind === "none") return designNotFoundResponse(id);
  if (stored.revision !== read.body.revision) return presetStaleResponse(write);

  const unkeepable = refusalOfUnkeepableDesign(write, stored.design);
  if (unkeepable) return unkeepable;

  const checked = checkPresetSubmission(organization, read.body);
  if (!checked.ok) return checked.response;

  const capped = await refusalOfPresetCreationCap(organization);
  if (capped) return capped;

  const recorded = await getPresetRepository(organization).record(
    presetToRecord(stored.design, checked.submission),
  );
  return presetSavedResponse(recorded.id);
}

/**
 * The refusals a stored design can earn as a preset, shared by the save and the update (ADR 0112 decision 4 and the size
 * bound): the kitchen is not one the product would propose, or it is larger than a preset may be.
 */
function refusalOfUnkeepableDesign(
  write: RefusalWriter,
  design: Design,
): NextResponse | undefined {
  const candidateRefusal = refusalOfPresetCandidate(
    design,
    buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  );
  if (candidateRefusal) {
    return presetCandidateRefusedResponse(candidateRefusal, write);
  }
  if (!isWithinPresetDesignBound(design)) return presetTooLargeResponse(write);
  return undefined;
}

/** The stored design as read, never the body's: the room's columns are copied from it, and the repository refuses a
 *  preset whose columns and document disagree. */
function presetToRecord(
  design: Design,
  { typedName, image, imageType }: PresetSubmission,
): PresetToRecord {
  const { shape, walls, heightMm } = presetRoomOf(design);
  return {
    shape,
    walls,
    heightMm,
    design,
    ...(typedName === undefined ? {} : { typedName }),
    thumbnail: image,
    thumbnailType: imageType,
  };
}

/** A library already full is a `409` and nothing was stored; a preset store that gave no trustworthy answer is
 *  unavailable and nothing was stored; a stored design this build cannot read is the load's own answer; anything else is
 *  a defect, logged and rethrown. */
function failureResponseFor(
  organization: OrganizationId,
  error: unknown,
): NextResponse {
  if (error instanceof PresetLibraryFullError) {
    return presetLibraryFullResponse(writesPresetSaveLine(organization));
  }
  if (error instanceof PresetRepositoryError) {
    reportDesignFailure({
      organizationId: organization,
      operation: "preset-save",
      error,
    });
    return presetUnavailableResponse();
  }
  return designErrorResponse({
    organizationId: organization,
    operation: "preset-save",
    error,
  });
}

/**
 * Replaces the preset's content with the stored design (ADR 0186 decision 7). In order: cross-site guard, credentials
 * present, `preset.manage`, the account's bucket, the credentials proved in SQL, a live binding, the body (`400` for a bad
 * `expectedContentRevision`), the design revision, the equal whole room, then a stale `expectedContentRevision` is a `409`.
 * Gate refusals answer `designNotFoundResponse` byte for byte (ADR 0114 G4).
 */
export async function PUT(
  request: NextRequest,
  { params }: RouteParams,
): Promise<NextResponse> {
  const { id } = await params;
  if (isCrossSiteRequest(request)) {
    return presetUpdateRefusedAsNotFound(
      { organizationId: await organizationOfFailedRequest(), id },
      PRESET_CROSS_SITE_REFUSED,
    );
  }
  // Before the session read, which is made under this organization and swallows a store failure as anonymous.
  const requested = await readDesignRouteOrganization("preset-save");
  if (requested.kind === "refused") return requested.response;
  const { organization } = requested;
  const credentials = authorCredentialsFor(request, id);
  if (!credentials) return designNotFoundResponse(id);
  const session = await presetManagerSessionOf(request, organization);
  if (session === undefined) {
    return presetUpdateRefusedAsNotFound(
      { organizationId: organization, id },
      PRESET_UPDATE_NOT_PERMITTED,
    );
  }
  const limited = await refusalOfBucket(
    organization,
    "staff-preset-update",
    session,
    request.headers,
  );
  if (limited) return limited;

  try {
    return await updatePreset({ organization, request, id, credentials });
  } catch (error) {
    return updateFailureResponseFor({ organization, error, id });
  }
}

interface PresetUpdate {
  readonly organization: OrganizationId;
  readonly request: NextRequest;
  readonly id: string;
  readonly credentials: AuthorCredentials;
}

async function updatePreset({
  organization,
  request,
  id,
  credentials,
}: PresetUpdate): Promise<NextResponse> {
  const stored = await getAuthorizedDesignRepository(
    organization,
  ).loadAuthorized({
    id,
    ...credentials,
  });
  if (stored.kind === "none") return designNotFoundResponse(id);
  const presetId = await liveBindingOf(organization, id);
  if (presetId === undefined) {
    return presetUpdateRefusedAsNotFound(
      { organizationId: organization, id },
      PRESET_UPDATE_NO_BINDING,
    );
  }

  const write = writesPresetSaveLine(organization);
  const read = await readPresetSaveBody(organization, request);
  if (!read.ok) return read.response;
  const expectedContentRevision = expectedContentRevisionOf(read.body);
  if (expectedContentRevision === undefined) {
    return presetRequestInvalidResponse(write);
  }
  if (stored.revision !== read.body.revision) {
    return presetUpdateRefusedAsNotFound(
      { organizationId: organization, id },
      PRESET_UPDATE_DESIGN_STALE,
    );
  }
  const judgement = await judgeUpdateTarget(
    organization,
    presetId,
    stored.design,
  );
  if (judgement.kind === "refused") {
    return presetUpdateRefusedAsNotFound(
      { organizationId: organization, id },
      PRESET_UPDATE_ROOM_REFUSED,
    );
  }
  // The caller is authorised here, so a stale edit is a conflict and not a gate refusal.
  if (judgement.target.contentRevision !== expectedContentRevision) {
    return presetChangedResponse(write);
  }
  return replaceContentFromStored({
    organization,
    request,
    id,
    design: stored.design,
    target: judgement.target,
    body: read.body,
    expectedContentRevision,
  });
}

interface StoredContentUpdate {
  readonly organization: OrganizationId;
  readonly request: NextRequest;
  readonly id: string;
  /** The stored design as read, never the body's. */
  readonly design: Design;
  readonly target: PresetUpdateTarget;
  readonly body: PresetSaveBody;
  /** The client's revision: the write's `WHERE` is held to it, so a race after the comparison still ends in a `409`. */
  readonly expectedContentRevision: number;
}

async function replaceContentFromStored({
  organization,
  request,
  id,
  design,
  target,
  body,
  expectedContentRevision,
}: StoredContentUpdate): Promise<NextResponse> {
  const unkeepable = refusalOfUnkeepableDesign(
    writesPresetSaveLine(organization),
    design,
  );
  if (unkeepable) return unkeepable;
  const checked = checkPresetSubmission(organization, body);
  if (!checked.ok) return checked.response;

  const result = await getStaffPresetStore(organization).replaceContent(
    replacementOf({
      session: actingSessionOf(request.cookies),
      target,
      expectedContentRevision,
      design,
      submission: checked.submission,
    }),
  );
  return answerOfReplacement(result, { organization, id, target });
}

interface ReplacementInput {
  readonly session: ReplacePresetContentRequest["session"];
  readonly target: PresetUpdateTarget;
  readonly expectedContentRevision: number;
  readonly design: Design;
  readonly submission: PresetSubmission;
}

/** A cleared name is an absent key, never `null`: the store reads an absent name as "generate it again". */
function replacementOf({
  session,
  target,
  expectedContentRevision,
  design,
  submission,
}: ReplacementInput): ReplacePresetContentRequest {
  const { typedName, image, imageType } = submission;
  return {
    session,
    presetId: target.presetId,
    expectedRevision: expectedContentRevision,
    design,
    ...(typedName === undefined ? {} : { typedName }),
    thumbnail: image,
    thumbnailType: imageType,
  };
}

/** The store's outcomes after the gate: a lost race is a `409`, and a preset removed in between answers as a design that
 *  does not exist. */
function answerOfReplacement(
  result: ReplacePresetContentResult,
  {
    organization,
    id,
    target,
  }: {
    organization: OrganizationId;
    id: string;
    target: PresetUpdateTarget;
  },
): NextResponse {
  switch (result.kind) {
    case "replaced":
      reportAccountEvent({
        organizationId: organization,
        event: "staff-preset-update",
        outcome: "succeeded",
      });
      return presetUpdatedResponse(target.presetId, result.revision);
    case "preset-not-found":
      return presetUpdateRefusedAsNotFound(
        { organizationId: organization, id },
        PRESET_UPDATE_TARGET_GONE,
      );
    case "revision-changed":
      return presetChangedResponse(writesPresetSaveLine(organization));
    case "room-differs":
      return presetRoomDiffersResponse(writesPresetSaveLine(organization));
    default:
      return unavailableForUnknownReplacement(result);
  }
}

/** A result this route does not know is never taken for a saved update. */
function unavailableForUnknownReplacement(unknownResult: never): NextResponse {
  void unknownResult;
  return presetUnavailableResponse();
}

/**
 * What a staff store that failed becomes: no live session behind the call is the third gate's refusal; a content the store
 * will not keep is `400`; every other kind is `503` with no detail. Anything else is the save's own mapping.
 */
function updateFailureResponseFor({
  organization,
  error,
  id,
}: {
  readonly organization: OrganizationId;
  readonly error: unknown;
  readonly id: string;
}): NextResponse {
  if (!(error instanceof StaffPresetStoreError)) {
    return failureResponseFor(organization, error);
  }
  if (error.failure === "not-recorded") {
    return presetUpdateRefusedAsNotFound(
      { organizationId: organization, id },
      PRESET_UPDATE_NOT_PERMITTED,
    );
  }
  reportDesignFailure({
    organizationId: organization,
    operation: "preset-save",
    error,
  });
  return error.failure === "invalid-request"
    ? presetRequestInvalidResponse(writesPresetSaveLine(organization))
    : presetUnavailableResponse();
}
