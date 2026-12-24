import "server-only";

import { isDeepStrictEqual } from "node:util";

import {
  cornerDirectionOf,
  isShowablePresetName,
  type Design,
  type DesignRoom,
} from "@lemnaria/configurator-domain";
import type { LivePresetContent, OrganizationId } from "@lemnaria/persistence";

import {
  type CurrentSession,
  type SignedInSession,
} from "@/lib/server/account/current-session";
import { isCapabilityHeld } from "@/lib/server/account/require-capability";
import { reportDesignFailure } from "@/lib/server/design-failure-log";
import {
  readSessionFailingClosed,
  type PresetAuthoringRequest,
} from "@/lib/server/preset/preset-authoring-policy";
import { getStaffPresetStore } from "@/lib/server/staff/staff-preset-store-instance";
import { staffPresetImageUrl } from "@/staff/staff-preset-wire";

/** What the editor shows of its target, and the revision it was read at. */
export interface PresetUpdateTarget {
  readonly presetId: string;
  readonly typedName?: string;
  readonly position: number;
  readonly contentRevision: number;
}

/** `GET /api/designs/{id}`'s `presetToUpdate` member. */
export interface PresetToUpdateWire {
  readonly id: string;
  readonly typedName?: string;
  readonly position: number;
  readonly contentRevision: number;
  readonly thumbnailUrl: string;
}

/** What `presetToUpdateOf` reads: the design, as loaded, in the organization its route resolved. */
export interface PresetToUpdateRequest {
  readonly organization: OrganizationId;
  readonly designId: string;
  readonly design: Design;
  readonly session: CurrentSession;
}

export type PresetUpdateJudgement =
  | { readonly kind: "target"; readonly target: PresetUpdateTarget }
  | { readonly kind: "refused" };

/** The session when it holds `preset.manage` on a confirmed address, else `undefined`. */
export function presetManagerOf(
  session: CurrentSession,
): SignedInSession | undefined {
  const holdsCapability =
    session.kind === "signed-in" && isCapabilityHeld(session, "preset.manage");
  return holdsCapability ? session : undefined;
}

/** The request's session, read under the organization its route resolved, when it holds `preset.manage`. A session
 *  store that is down is no session. */
export async function presetManagerSessionOf(
  request: Pick<PresetAuthoringRequest, "cookies">,
  organization: OrganizationId,
): Promise<SignedInSession | undefined> {
  return presetManagerOf(await readSessionFailingClosed(request, organization));
}

/** The live preset a design is the working copy of in the organization's library, or `undefined` (no binding, or a
 *  deleted preset). Throws `StaffPresetStoreError`. Asks no session: the caller holds `preset.manage` first. */
export async function liveBindingOf(
  organization: OrganizationId,
  designId: string,
): Promise<string | undefined> {
  const binding = await getStaffPresetStore(organization).bindingOf(designId);
  return binding.kind === "bound" ? binding.presetId : undefined;
}

/** The preset's target when it is live in the organization's library and its room is the design's, whole. Content and
 *  revision come from one read. Throws `StaffPresetStoreError`. */
export async function judgeUpdateTarget(
  organization: OrganizationId,
  presetId: string,
  design: Design,
): Promise<PresetUpdateJudgement> {
  const lookup =
    await getStaffPresetStore(organization).loadLiveContent(presetId);
  if (lookup.kind === "none") return REFUSED;
  const { content } = lookup;
  if (!isSameWholeRoom(content.design.room, design.room)) return REFUSED;
  return { kind: "target", target: targetOf(presetId, content) };
}

/**
 * `presetToUpdate` for `GET /api/designs/{id}`, or `null` on any doubt. `session` is the one the caller read for a
 * request carrying the design's write token cookie; "holds the write token" means the cookie is present, as for
 * `canWrite`, and the PUT proves the token in SQL. No binding is read unless the session holds `preset.manage`, and
 * every read is in the organization the route resolved.
 */
export async function presetToUpdateOf({
  organization,
  designId,
  design,
  session,
}: PresetToUpdateRequest): Promise<PresetToUpdateWire | null> {
  if (presetManagerOf(session) === undefined) return null;
  try {
    const presetId = await liveBindingOf(organization, designId);
    if (presetId === undefined) return null;
    const judgement = await judgeUpdateTarget(organization, presetId, design);
    return judgement.kind === "target" ? wireOf(judgement.target) : null;
  } catch (error) {
    reportDesignFailure({
      organizationId: organization,
      operation: "load",
      error,
    });
    return null;
  }
}

const REFUSED: PresetUpdateJudgement = Object.freeze({ kind: "refused" });

function targetOf(
  presetId: string,
  { position, typedName, contentRevision }: LivePresetContent,
): PresetUpdateTarget {
  return {
    presetId,
    ...(isShowablePresetName(typedName) ? { typedName } : {}),
    position,
    contentRevision,
  };
}

function wireOf(target: PresetUpdateTarget): PresetToUpdateWire {
  const { presetId, typedName, position, contentRevision } = target;
  return {
    id: presetId,
    ...(typedName === undefined ? {} : { typedName }),
    position,
    contentRevision,
    thumbnailUrl: staffPresetImageUrl(presetId, contentRevision),
  };
}

/** An absent corner direction is left-hand, so it is read through `cornerDirectionOf`. */
function isSameWholeRoom(stored: DesignRoom, proposed: DesignRoom): boolean {
  return isDeepStrictEqual(wholeRoomOf(stored), wholeRoomOf(proposed));
}

function wholeRoomOf(room: DesignRoom): DesignRoom {
  return { ...room, cornerDirection: cornerDirectionOf(room) };
}
