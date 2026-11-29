import {
  PRESET_MINIMUM_NOT_MET,
  type KitchenViewed3dVersion,
} from "@lemnaria/configurator-domain";

import { readJsonOrNothing } from "@/account/send-account-request";
import { SAVE_LIMIT_REACHED_STATUS } from "@/persistence/design-request-errors";
import { missingPartsReason } from "@/preset/missing-parts-reason";
import {
  PAYLOAD_TOO_LARGE_STATUS,
  PRESET_IMAGE_REFUSED_CODE,
  PRESET_LIBRARY_FULL_CODE,
  PRESET_LIMIT_REACHED_CODE,
  PRESET_MATERIAL_NOT_OFFERED_CODE,
  SERVICE_UNAVAILABLE_STATUS,
} from "@/preset/preset-wire-contract";
import type { EncodedPresetImage } from "@/scene/capture-scene-image";

import { ownValueOf } from "./staff-kitchens-wire-reading";

// The browser half of `POST /api/staff/kitchens/{id}/preset` (ADR 0186 decision 13). The body is the copy of the
// kitchen the page shows and the captured image; it carries no name (the preset starts unnamed) and no document (the
// server projects the kitchen's own). Nothing here keeps state, logs, or echoes the image: every answer is told to the
// dialog as one of a closed list of reasons, and a request that got no answer is a failure like any other, never a
// throw.

const UNAUTHENTICATED_STATUS = 401;
const CONFLICT_STATUS = 409;
const UNPROCESSABLE_STATUS = 422;
/** `no-referrer` could send an `Origin` of `null`, which the cross-site guard refuses (as `staff-preset-write.ts`). */
const SAME_ORIGIN_REFERRER_POLICY: ReferrerPolicy = "same-origin";

/** What the dialog is asking for: this kitchen's preset, from the copy of it the page shows. */
export interface PresetFromKitchenRequest {
  readonly kitchenId: string;
  readonly version: KitchenViewed3dVersion;
  readonly image: EncodedPresetImage;
}

/** Why a preset was not made, each one a sentence the dialog has in the person's language. */
export type PresetFromKitchenRefusal =
  | "missingSink"
  | "missingHob"
  | "missingSinkAndHob"
  /** No answer is told as this one now: a kitchen too large for a preset is `failed` (see `unprocessableReasonOf`). */
  | "tooLarge"
  | "imageRefused"
  | "libraryFull"
  | "materialNotOffered"
  | "presetLimit"
  | "saveLimit"
  | "unavailable"
  | "failed";

export type PresetFromKitchenOutcome =
  | { readonly kind: "saved" }
  | { readonly kind: "unauthenticated" }
  | {
      readonly kind: "refused";
      readonly reason: PresetFromKitchenRefusal;
    };

export async function sendPresetFromKitchen(
  request: PresetFromKitchenRequest,
): Promise<PresetFromKitchenOutcome> {
  try {
    return await outcomeOf(await post(request));
  } catch {
    return refused("failed");
  }
}

function post({
  kitchenId,
  version,
  image,
}: PresetFromKitchenRequest): Promise<Response> {
  return fetch(`/api/staff/kitchens/${encodeURIComponent(kitchenId)}/preset`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      version,
      imageType: image.imageType,
      image: image.base64,
    }),
    referrerPolicy: SAME_ORIGIN_REFERRER_POLICY,
  });
}

async function outcomeOf(
  response: Response,
): Promise<PresetFromKitchenOutcome> {
  if (response.ok) return { kind: "saved" };
  if (response.status === UNAUTHENTICATED_STATUS) {
    return { kind: "unauthenticated" };
  }
  return refused(reasonOf(response.status, await readJsonOrNothing(response)));
}

function reasonOf(status: number, body: unknown): PresetFromKitchenRefusal {
  const code = ownValueOf(body, "code");
  if (status === PAYLOAD_TOO_LARGE_STATUS) return "imageRefused";
  if (status === SERVICE_UNAVAILABLE_STATUS) return "unavailable";
  if (status === SAVE_LIMIT_REACHED_STATUS) {
    return code === PRESET_LIMIT_REACHED_CODE ? "presetLimit" : "saveLimit";
  }
  if (status === CONFLICT_STATUS) {
    return code === PRESET_LIBRARY_FULL_CODE ? "libraryFull" : "failed";
  }
  return status === UNPROCESSABLE_STATUS
    ? unprocessableReasonOf(body)
    : "failed";
}

/** The refusals of the kitchen itself. A kitchen with findings, one too large for a preset, or one this build cannot
 *  read is `failed`: the administrator cannot mend or trim a customer's kitchen, so the editor's "resolve them" and
 *  "remove a few elements" lines would send them nowhere. */
function unprocessableReasonOf(body: unknown): PresetFromKitchenRefusal {
  switch (ownValueOf(body, "code")) {
    case PRESET_MATERIAL_NOT_OFFERED_CODE:
      return "materialNotOffered";
    case PRESET_IMAGE_REFUSED_CODE:
      return "imageRefused";
    case PRESET_MINIMUM_NOT_MET:
      return missingPartsReason(ownValueOf(body, "missing"));
    default:
      return "failed";
  }
}

function refused(reason: PresetFromKitchenRefusal): PresetFromKitchenOutcome {
  return { kind: "refused", reason };
}
