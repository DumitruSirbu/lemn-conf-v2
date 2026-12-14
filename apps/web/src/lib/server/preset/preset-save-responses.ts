import "server-only";

import {
  PRESET_HAS_FINDINGS,
  type PresetRefusal,
} from "@lemnaria/configurator-domain";
import { NextResponse } from "next/server";

import {
  designNotFoundResponse,
  PER_CREDENTIAL_HEADERS,
} from "@/lib/server/design-errors";
import {
  reportDesignRefusal,
  type DesignRefusal,
} from "@/lib/server/design-failure-log";
import type {
  LineOrganization,
  LoggedOrganization,
} from "@/lib/server/organization/log-organization";
import {
  PRESET_CHANGED_CODE,
  PRESET_IMAGE_REFUSED_CODE,
  PRESET_LIBRARY_FULL_CODE,
  PRESET_MATERIAL_NOT_OFFERED_CODE,
  PRESET_NAME_REFUSED_CODE,
  PRESET_REQUEST_INVALID_CODE,
  PRESET_ROOM_DIFFERS_CODE,
  PRESET_STALE_CODE,
  PRESET_TOO_LARGE_CODE,
} from "@/preset/preset-wire-contract";

/**
 * The answers of `POST /api/designs/{id}/preset` that are the route's own. Every one carries a stable code and a fixed
 * sentence: nothing of the body, the name, the image or the stored design is echoed, and each refusal is written down
 * as a fixed-size line (`reportDesignRefusal`) that carries nothing the caller chose.
 *
 * The credential refusals are not here: they answer `designNotFoundResponse`, byte for byte (ADR 0114 decision G4).
 */

/** Where a refusal is written down. The customer's save writes every one as a `preset-save` line; a route that logs its
 *  own event (the staff preset from a kitchen) passes `writesNoLine`, so its refusals are not counted as customers'. */
export type RefusalWriter = (refusal: DesignRefusal) => void;

export function writesPresetSaveLine(
  organizationId: LoggedOrganization,
): RefusalWriter {
  return (refusal) => {
    reportDesignRefusal({
      organizationId,
      operation: "preset-save",
      refusal,
    });
  };
}

export const writesNoLine: RefusalWriter = () => undefined;

/** The log-only codes of the refusals that answer as a design that does not exist. */
export const PRESET_CROSS_SITE_REFUSED = {
  code: "PRESET_CROSS_SITE_REFUSED",
  status: 404,
} as const;
export const PRESET_AUTHORING_REFUSED = {
  code: "PRESET_AUTHORING_REFUSED",
  status: 404,
} as const;

export const PRESET_UPDATE_NOT_PERMITTED = {
  code: "PRESET_UPDATE_NOT_PERMITTED",
  status: 404,
} as const;
export const PRESET_UPDATE_NO_BINDING = {
  code: "PRESET_UPDATE_NO_BINDING",
  status: 404,
} as const;
export const PRESET_UPDATE_DESIGN_STALE = {
  code: "PRESET_UPDATE_DESIGN_STALE",
  status: 404,
} as const;
export const PRESET_UPDATE_ROOM_REFUSED = {
  code: "PRESET_UPDATE_ROOM_REFUSED",
  status: 404,
} as const;
export const PRESET_UPDATE_TARGET_GONE = {
  code: "PRESET_UPDATE_TARGET_GONE",
  status: 404,
} as const;

const BAD_REQUEST_STATUS = 400;
const CONFLICT_STATUS = 409;
const UNPROCESSABLE_STATUS = 422;
const CREATED_STATUS = 201;

/** `400`: the body is not the request this route reads. */
export function presetRequestInvalidResponse(
  write: RefusalWriter,
): NextResponse {
  return refusal(
    {
      code: PRESET_REQUEST_INVALID_CODE,
      status: BAD_REQUEST_STATUS,
      sentence: "The preset request was not understood.",
    },
    write,
  );
}

/** `422`: the typed name fails the name rule. The rule is the dialog's to state, not this answer's. */
export function presetNameRefusedResponse(write: RefusalWriter): NextResponse {
  return refusal(
    {
      code: PRESET_NAME_REFUSED_CODE,
      status: UNPROCESSABLE_STATUS,
      sentence: "The preset name was refused.",
    },
    write,
  );
}

/** `422`: the image is not a thumbnail this route accepts, whichever check ended it. */
export function presetImageRefusedResponse(
  write: RefusalWriter,
): NextResponse {
  return refusal(
    {
      code: PRESET_IMAGE_REFUSED_CODE,
      status: UNPROCESSABLE_STATUS,
      sentence: "The preset image was refused.",
    },
    write,
  );
}

/** `422`: the stored kitchen is larger than a preset may be, the size a listing sends. Reached only by the design's author. */
export function presetTooLargeResponse(
  write: RefusalWriter,
): NextResponse {
  return refusal(
    {
      code: PRESET_TOO_LARGE_CODE,
      status: UNPROCESSABLE_STATUS,
      sentence: "The design is too large to be kept as a preset.",
    },
    write,
  );
}

/** `422`: the kitchen's material is one the price book does not offer, so the preset would not be that kitchen. */
export function presetMaterialNotOfferedResponse(
  write: RefusalWriter,
): NextResponse {
  return refusal(
    {
      code: PRESET_MATERIAL_NOT_OFFERED_CODE,
      status: UNPROCESSABLE_STATUS,
      sentence: "The kitchen's material is not offered.",
    },
    write,
  );
}

/** `409`: the kitchen the editor shows is not the one stored, so no row was made. Reached only by the design's author. */
export function presetStaleResponse(write: RefusalWriter): NextResponse {
  return refusal(
    {
      code: PRESET_STALE_CODE,
      status: CONFLICT_STATUS,
      sentence: "The design changed since it was loaded.",
    },
    write,
  );
}

/** `409`: the library holds as many live presets as it may, so no row was made. Deleting one frees a slot. */
export function presetLibraryFullResponse(
  write: RefusalWriter,
): NextResponse {
  return refusal(
    {
      code: PRESET_LIBRARY_FULL_CODE,
      status: CONFLICT_STATUS,
      sentence: "The preset library is full.",
    },
    write,
  );
}

/** `409`: a stale edit or a lost race: the preset's content is no longer the revision the editor was built from. */
export function presetChangedResponse(write: RefusalWriter): NextResponse {
  return refusal(
    {
      code: PRESET_CHANGED_CODE,
      status: CONFLICT_STATUS,
      sentence: "The preset changed since it was loaded.",
    },
    write,
  );
}

/** `409`: the preset's room columns were edited outside the app, so they are no longer the design's room. */
export function presetRoomDiffersResponse(write: RefusalWriter): NextResponse {
  return refusal(
    {
      code: PRESET_ROOM_DIFFERS_CODE,
      status: CONFLICT_STATUS,
      sentence: "The preset's room is not the design's room.",
    },
    write,
  );
}

/** `404` as `designNotFoundResponse` (ADR 0114 G4), with the reason written down as a fixed-size line. */
export function presetUpdateRefusedAsNotFound(
  { organizationId, id }: LineOrganization & { readonly id: string },
  reason: DesignRefusal,
): NextResponse {
  reportDesignRefusal({
    organizationId,
    operation: "preset-save",
    refusal: reason,
  });
  return designNotFoundResponse(id);
}

/** `200`: the content was replaced; the revision is the new one. */
export function presetUpdatedResponse(
  id: string,
  contentRevision: number,
): NextResponse {
  return NextResponse.json(
    { id, contentRevision },
    { status: 200, headers: PER_CREDENTIAL_HEADERS },
  );
}

/**
 * `422`: the stored kitchen is not one the product would propose (ADR 0112 decision 4). The domain's code, and the first
 * finding or the parts missing, are a short closed list of codes the dialog shows in the owner's language.
 */
export function presetCandidateRefusedResponse(
  candidateRefusal: PresetRefusal,
  write: RefusalWriter,
): NextResponse {
  write({
    code: candidateRefusal.code,
    status: UNPROCESSABLE_STATUS,
  });
  const detail =
    candidateRefusal.code === PRESET_HAS_FINDINGS
      ? { finding: candidateRefusal.finding }
      : { missing: candidateRefusal.missing };
  return NextResponse.json(
    {
      code: candidateRefusal.code,
      error: "This kitchen cannot be saved as a preset.",
      ...detail,
    },
    { status: UNPROCESSABLE_STATUS },
  );
}

/** `201`: the new preset's id. Like every answer of an author's route, it is never cached for another caller. */
export function presetSavedResponse(id: string): NextResponse {
  return NextResponse.json(
    { id },
    { status: CREATED_STATUS, headers: PER_CREDENTIAL_HEADERS },
  );
}

interface Refusal {
  readonly code: string;
  readonly status: number;
  readonly sentence: string;
}

function refusal(
  { code, status, sentence }: Refusal,
  write: RefusalWriter,
): NextResponse {
  write({ code, status });
  return NextResponse.json({ code, error: sentence }, { status });
}
