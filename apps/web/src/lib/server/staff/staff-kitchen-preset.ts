import "server-only";

import { randomUUID } from "node:crypto";

import type { NextRequest, NextResponse } from "next/server";

import {
  CurrentDesignSchema,
  isDesignId,
  isItemDisabled,
  isKitchenViewed3dVersion,
  PRESET_HAS_FINDINGS,
  presetFromCustomerDesign,
  presetRoomOf,
  refusalOfPresetCandidate,
  staffKitchenVisibilityOf,
  tierRef,
  type BodyCatalog,
  type CustomerDesignRefusal,
  type Design,
  type KitchenViewed3dVersion,
  type PresetRefusal,
  type StaffKitchenVisibility,
} from "@lemnaria/configurator-domain";
import {
  isWithinPresetDesignBound,
  PresetLibraryFullError,
  type OrganizationId,
  type PresetToRecord,
  type RecordPresetFromKitchenRequest,
  type StaffKitchenDetail,
} from "@lemnaria/persistence";

import {
  reportAccountEvent,
  type AccountEvent,
} from "@/lib/server/account/account-log";
import {
  forbiddenResponse,
  unavailableResponse,
} from "@/lib/server/account/account-responses";
import { isCapabilityHeld } from "@/lib/server/account/require-capability";
import { readActivePriceBook } from "@/lib/server/active-price-book";
import {
  designNotFoundResponse,
  payloadTooLargeResponse,
} from "@/lib/server/design-errors";
import {
  checkPresetImage,
  MAX_PRESET_SAVE_BODY_BYTES,
  type CheckedPresetImage,
} from "@/lib/server/preset/preset-save-body";
import {
  presetCandidateRefusedResponse,
  presetImageRefusedResponse,
  presetLibraryFullResponse,
  presetMaterialNotOfferedResponse,
  presetRequestInvalidResponse,
  presetSavedResponse,
  presetTooLargeResponse,
  writesNoLine,
} from "@/lib/server/preset/preset-save-responses";
import { refusalOfPresetCreationCap } from "@/lib/server/rate-limit/judge-preset-creation";
import { readUtf8BodyWithLimit } from "@/lib/server/read-body-with-limit";
import { actingSessionOf } from "@/lib/server/staff/staff-acting-session";
import { admitStaff } from "@/lib/server/staff/staff-admission";
import { onlyMembersOf } from "@/lib/server/staff/staff-body-judgement";
import { getStaffKitchenReader } from "@/lib/server/staff/staff-kitchen-reader-instance";
import { refusalOfBucket } from "@/lib/server/staff/staff-preset-request";
import { getStaffPresetStore } from "@/lib/server/staff/staff-preset-store-instance";
import { staffKitchenUnreadableResponse } from "@/lib/server/staff/staff-responses";
import {
  buildCatalogAtDepthOf,
  type ActivePriceBook,
} from "@/price/price-book-root";
import { shownDesignOf } from "@/staff/shown-design";

// A preset from a customer's kitchen (M13 P-20, ADR 0186 decision 13). Only the design document is read from the
// kitchen, through the projection: its name, client, request, notes and contact never reach the preset row, and the
// audit row's detail is the preset's id alone. The preset and its audit row are one write of the staff preset store, so
// neither can exist without the other (ADR 0173 P-L3-3). Every refusal is built with `writesNoLine`: this route logs
// its own account event, and the customer's `preset-save` line counts only the customer's saves.

/** The log event of the route, defined once: the route names its failure wrapper by it too. */
export const STAFF_PRESET_FROM_KITCHEN_EVENT =
  "staff-preset-from-kitchen" as const satisfies AccountEvent;

export interface StaffPresetFromKitchenRequest {
  readonly organization: OrganizationId;
  /** Read for its cookies, headers and body. The route has checked the origin. */
  readonly request: NextRequest;
  /** The URL segment as it arrived: its shape is judged here. */
  readonly designId: string;
}

/** The kitchen's copy the preset is made from, as the 3D view's `version` names it, and the image the page captured. */
interface KitchenPresetBody {
  readonly version: KitchenViewed3dVersion;
  readonly image: CheckedPresetImage;
}

const DEFAULT_VERSION: KitchenViewed3dVersion = "sent";

/**
 * In order: `preset.create` and `design.read.any` (an operator is `403` before anything is read); the id's shape
 * (`404`, no bucket); the account's own bucket, which fails closed and is not lifted by `rate-limit.exempt`; the body
 * and its image, before any kitchen is read; the kitchen; the price book; the projection, which must parse as a
 * current design; the preset checks on the projected document; the creation cap, last and immediately before the
 * insert; the one write of the preset and its audit row, never retried. A store that cannot write both writes neither and answers `503`, a
 * session that is no longer live at the batch included (it was live at admission, so that is the route's own race, not
 * a caller's refusal).
 */
export async function makePresetFromKitchenAsStaff(
  fromKitchen: StaffPresetFromKitchenRequest,
): Promise<NextResponse> {
  const { organization, request, designId } = fromKitchen;
  const admission = await admitStaff({
    cookies: request.cookies,
    event: STAFF_PRESET_FROM_KITCHEN_EVENT,
    capability: "preset.create",
  });
  if (admission.kind === "refused") return admission.response;
  if (!isCapabilityHeld(admission.session, "design.read.any")) {
    return refused(organization, forbiddenResponse());
  }
  if (!isDesignId(designId))
    return refused(organization, designNotFoundResponse(designId));
  const limited = await refusalOfBucket(
    organization,
    "staff-preset-from-kitchen",
    admission.session,
    request.headers,
  );
  if (limited !== undefined) return limited;
  const body = await readBody(request);
  if (body.kind === "refused") return refused(organization, body.response);
  return makeFromKitchen(
    fromKitchen,
    body.value,
    staffKitchenVisibilityOf(admission.organizationKind),
  );
}

type BodyReading =
  | { readonly kind: "read"; readonly value: KitchenPresetBody }
  | { readonly kind: "refused"; readonly response: NextResponse };

async function readBody(request: NextRequest): Promise<BodyReading> {
  const raw = await readUtf8BodyWithLimit(
    request.body,
    MAX_PRESET_SAVE_BODY_BYTES,
  );
  if (!raw.ok) {
    return refusedBody(
      raw.failure === "too-large"
        ? payloadTooLargeResponse()
        : presetRequestInvalidResponse(writesNoLine),
    );
  }
  const members = onlyMembersOf(raw.value, ["version", "imageType", "image"]);
  if (members.kind === "refused") return refusedBody(members.response);
  const { version, imageType, image } = members.value;
  const chosen = version ?? DEFAULT_VERSION;
  if (!isKitchenViewed3dVersion(chosen) || typeof image !== "string") {
    return refusedBody(presetRequestInvalidResponse(writesNoLine));
  }
  const checked = checkPresetImage({ imageType, image });
  if (!checked.ok) {
    return refusedBody(presetImageRefusedResponse(writesNoLine));
  }
  return { kind: "read", value: { version: chosen, image: checked } };
}

function refusedBody(response: NextResponse): BodyReading {
  return { kind: "refused", response };
}

async function makeFromKitchen(
  fromKitchen: StaffPresetFromKitchenRequest,
  body: KitchenPresetBody,
  visibility: StaffKitchenVisibility,
): Promise<NextResponse> {
  const { designId, organization } = fromKitchen;
  const reading = await getStaffKitchenReader(organization).readOne(
    designId,
    visibility,
  );
  if (reading.kind === "none")
    return refused(organization, designNotFoundResponse(designId));
  const { kitchen } = reading;
  const shown = shownDesignOf(kitchen, body.version);
  if (shown === undefined)
    return refused(organization, staffKitchenUnreadableResponse());
  const projected = await projectedPresetDesign(organization, shown.design);
  if (projected.kind === "refused")
    return refused(organization, projected.response);
  return recordWithAudit(fromKitchen, kitchen, projected.design, body.image);
}

type Projection =
  | { readonly kind: "projected"; readonly design: Design }
  | { readonly kind: "refused"; readonly response: NextResponse };

/**
 * The customer's design as a preset document, held to what the customer's own save holds a preset to. No readable price
 * book is unavailable, never a reset of the tiers to a guess. A material the book does not hold is refused, not reset:
 * the default material would be another kitchen, and its finish could be one that material does not offer.
 */
async function projectedPresetDesign(
  organization: OrganizationId,
  design: Design,
): Promise<Projection> {
  const root = await readActivePriceBook();
  const catalog = buildCatalogAtDepthOf(design);
  if (root.kind === "none")
    return { kind: "refused", response: unavailable(organization) };
  if (catalog === undefined) {
    return { kind: "refused", response: staffKitchenUnreadableResponse() };
  }
  const held = heldTierIdsOf(root);
  if (isMaterialNotHeld(design, held.heldMaterialTierIds)) {
    return {
      kind: "refused",
      response: presetMaterialNotOfferedResponse(writesNoLine),
    };
  }
  const projection = presetFromCustomerDesign(design, {
    catalog,
    ...held,
    freshPlacementId: randomUUID,
    occurredAt: new Date().toISOString(),
  });
  if (!projection.ok) return refusedProjection(projection.code);
  return checkedProjection(projection.design, catalog);
}

function isMaterialNotHeld(
  design: Design,
  heldMaterialTierIds: readonly string[],
): boolean {
  const materialTierId = design.settings?.materialTierId;
  return (
    materialTierId !== undefined &&
    !heldMaterialTierIds.includes(materialTierId)
  );
}

/** The projected document, held to the current schema and to what a customer's own save holds a preset to. */
function checkedProjection(design: Design, catalog: BodyCatalog): Projection {
  if (!CurrentDesignSchema.safeParse(design).success) {
    return { kind: "refused", response: staffKitchenUnreadableResponse() };
  }
  const unkeepable = refusalOfUnkeepable(design, catalog);
  if (unkeepable !== undefined)
    return { kind: "refused", response: unkeepable };
  return { kind: "projected", design };
}

/** A body the catalogue does not hold is a finding of the kitchen, as the customer's own save says it; a wall or a room
 *  shape outside its vocabulary is a document this build cannot read. */
function refusedProjection(code: CustomerDesignRefusal): Projection {
  if (code === "NOT_A_CLOSED_VALUE") {
    return { kind: "refused", response: staffKitchenUnreadableResponse() };
  }
  const refusal: PresetRefusal = { code: PRESET_HAS_FINDINGS, finding: code };
  return {
    kind: "refused",
    response: presetCandidateRefusedResponse(refusal, writesNoLine),
  };
}

/** The tiers the book holds and availability has not switched off: a switched-off tier cannot be priced. */
function heldTierIdsOf({ book, availability }: ActivePriceBook): {
  readonly heldMaterialTierIds: readonly string[];
  readonly heldHardwareTierIds: readonly string[];
} {
  return {
    heldMaterialTierIds: book.material.tiers
      .map(({ tierId }) => tierId)
      .filter(
        (tierId) => !isItemDisabled(availability, tierRef("material", tierId)),
      ),
    heldHardwareTierIds: book.hardware.tiers
      .map(({ tierId }) => tierId)
      .filter(
        (tierId) => !isItemDisabled(availability, tierRef("hardware", tierId)),
      ),
  };
}

function refusalOfUnkeepable(
  design: Design,
  catalog: BodyCatalog,
): NextResponse | undefined {
  const candidateRefusal = refusalOfPresetCandidate(design, catalog);
  if (candidateRefusal !== undefined) {
    return presetCandidateRefusedResponse(candidateRefusal, writesNoLine);
  }
  return isWithinPresetDesignBound(design)
    ? undefined
    : presetTooLargeResponse(writesNoLine);
}

async function recordWithAudit(
  { organization, request }: StaffPresetFromKitchenRequest,
  kitchen: StaffKitchenDetail,
  design: Design,
  { image, imageType }: CheckedPresetImage,
): Promise<NextResponse> {
  const capped = await refusalOfPresetCreationCap(organization);
  if (capped !== undefined) return refused(organization, capped);
  const recording = await recordPreset(organization, {
    session: actingSessionOf(request.cookies),
    preset: presetToRecord(design, image, imageType),
    kitchen: {
      designId: kitchen.id,
      subjectAccountId: kitchen.client?.id ?? null,
    },
  });
  if (recording.kind === "full") {
    return refused(organization, presetLibraryFullResponse(writesNoLine));
  }
  reportAccountEvent({
    organizationId: organization,
    event: STAFF_PRESET_FROM_KITCHEN_EVENT,
    outcome: "succeeded",
  });
  return presetSavedResponse(recording.id);
}

type Recording =
  | { readonly kind: "recorded"; readonly id: string }
  | { readonly kind: "full" };

/** A full library is a `409`. Every refusal or failure of the store (a session no longer live at the batch included:
 *  it was live at admission, so that is this route's own race) is rethrown to the route's wrapper, which answers `503`
 *  with no detail. */
async function recordPreset(
  organization: OrganizationId,
  request: RecordPresetFromKitchenRequest,
): Promise<Recording> {
  try {
    const { id } =
      await getStaffPresetStore(organization).recordPresetFromKitchen(request);
    return { kind: "recorded", id };
  } catch (error) {
    if (error instanceof PresetLibraryFullError) return { kind: "full" };
    throw error;
  }
}

/** The room's columns are copied from the projected document, which the repository holds them to. No `typedName`: the
 *  name starts empty, and the kitchen's own name is never read. */
function presetToRecord(
  design: Design,
  image: Uint8Array,
  imageType: PresetToRecord["thumbnailType"],
): PresetToRecord {
  const { shape, walls, heightMm } = presetRoomOf(design);
  return {
    shape,
    walls,
    heightMm,
    design,
    thumbnail: image,
    thumbnailType: imageType,
  };
}

function refused(
  organization: OrganizationId,
  response: NextResponse,
): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event: STAFF_PRESET_FROM_KITCHEN_EVENT,
    outcome: "refused",
  });
  return response;
}

function unavailable(organization: OrganizationId): NextResponse {
  reportAccountEvent({
    organizationId: organization,
    event: STAFF_PRESET_FROM_KITCHEN_EVENT,
    outcome: "unavailable",
  });
  return unavailableResponse();
}
