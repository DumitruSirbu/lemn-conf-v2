import { KITCHEN_L_DESIGN, presetRoomOf } from "@lemnaria/configurator-domain";
import type { Design } from "@lemnaria/configurator-domain";
import type {
  HeldStaffPreset,
  LoadOwnedOutcome,
  StaffActingSession,
} from "@lemnaria/persistence";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";

import {
  accountRequest,
  aDesignId,
  sha256Hex,
  type AccountRequestInit,
  type SeededSession,
} from "./account-world";
import { base64Of, pngOf } from "./png-fixture";
import {
  currentStaffPresetWorld,
  plantStaffPreset,
} from "./staff-preset-world";

// The design table a preset update's route reads, and the helpers that build a working copy of a preset in it. A test
// mocks `@/lib/server/repository` with `presetUpdateRepositoryModule()` and the two instance modules the staff preset
// routes' tests mock, and calls `freshDesignTable()` after `freshAccountWorld()` and `freshStaffPresetWorld()`.

export const WRITE_TOKEN = "a-write-token-for-a-working-copy-under-test";
export const VISITOR_VALUE = "v".repeat(43);
export const VISITOR_COOKIE = `__Host-lemnaria_visitor=${VISITOR_VALUE}`;
/** The revision a working copy is stored at, and the one a valid update's body names. */
export const STORED_REVISION = "7";

interface StoredDesign {
  design: Design;
  revision: string;
  readonly writeTokenHash: string;
}

export interface WorkingCopy {
  readonly id: string;
  /** The write-token and visitor cookies of the browser that holds the copy. */
  readonly credentialsCookie: string;
  readonly writeTokenCookie: string;
}

let table = new Map<string, StoredDesign>();

/** Every id the table was asked to authorise or to read, in order: what "no design query" is asserted against. */
export const designCalls: string[] = [];

/** The organization each repository getter was asked for, in order. */
export const organizationsAsked: unknown[] = [];

export function freshDesignTable(): void {
  table = new Map();
  designCalls.length = 0;
  organizationsAsked.length = 0;
}

export function presetUpdateRepositoryModule() {
  return {
    getAuthorizedDesignRepository: (organization: unknown) => ({
      loadAuthorized: ({
        id,
        writeTokenHash,
        visitorHash,
      }: {
        id: string;
        writeTokenHash: string;
        visitorHash: string;
      }): Promise<LoadOwnedOutcome> => {
        organizationsAsked.push(organization);
        designCalls.push(`loadAuthorized:${id}`);
        const stored = table.get(id);
        const isAuthorised =
          stored !== undefined &&
          stored.writeTokenHash === writeTokenHash &&
          visitorHash === sha256Hex(VISITOR_VALUE);
        return Promise.resolve(
          isAuthorised
            ? {
                kind: "found",
                design: stored.design,
                revision: stored.revision,
              }
            : { kind: "none" },
        );
      },
    }),
    getRepository: () => ({
      loadOwned: ({
        id,
        accessor,
      }: {
        id: string;
        accessor: { visitorHash?: string };
      }): Promise<LoadOwnedOutcome> => {
        designCalls.push(`loadOwned:${id}`);
        const stored = table.get(id);
        const isOwner =
          stored !== undefined &&
          accessor.visitorHash === sha256Hex(VISITOR_VALUE);
        return Promise.resolve(
          isOwner
            ? {
                kind: "found",
                design: stored.design,
                revision: stored.revision,
              }
            : { kind: "none" },
        );
      },
    }),
  };
}

/** The document a preset is planted with and a working copy starts as: the product's own L-shaped kitchen. */
export const PRESET_DESIGN: Design = KITCHEN_L_DESIGN;

/** What a working copy holds once edited: the same room with its last cabinet taken off, so an update visibly changes
 *  the preset. */
export const EDITED_DESIGN: Design = {
  ...KITCHEN_L_DESIGN,
  placements: KITCHEN_L_DESIGN.placements.slice(0, -1),
  updatedAt: "2026-11-01T00:00:00.000Z",
};

/** A live preset holding `design`, in that design's own room, in the staff preset world's fake. */
export function plantPresetOf(
  design: Design = PRESET_DESIGN,
  fields: Partial<HeldStaffPreset> = {},
): HeldStaffPreset {
  const { shape, walls, heightMm } = presetRoomOf(design);
  return plantStaffPreset({ shape, walls, heightMm, design, ...fields });
}

/** A design in the table held by a browser with its own write token; `presetId` of the stored design is left as it is. */
export function plantDesign(
  design: Design,
  fields: { readonly id?: string; readonly revision?: string } = {},
): WorkingCopy {
  const id = fields.id ?? aDesignId();
  table.set(id, {
    design,
    revision: fields.revision ?? STORED_REVISION,
    writeTokenHash: sha256Hex(`${WRITE_TOKEN}-${id}`),
  });
  const writeTokenCookie = `lemnaria_write_token_${id}=${WRITE_TOKEN}-${id}`;
  return {
    id,
    writeTokenCookie,
    credentialsCookie: `${writeTokenCookie}; ${VISITOR_COOKIE}`,
  };
}

/** Replaces the stored document of a planted design, as an edit in the editor does. */
export function storeDesign(id: string, design: Design): void {
  const stored = table.get(id);
  if (stored === undefined) throw new Error("no such planted design");
  stored.design = design;
}

/** The document a planted design holds now. */
export function storedDesignOf(id: string): Design {
  const stored = table.get(id);
  if (stored === undefined) throw new Error("no such planted design");
  return stored.design;
}

/** A design bound to `presetId` as the working-copy route binds it, by the session of the one who made it. */
export async function plantWorkingCopyOf(
  presetId: string,
  session: SeededSession,
  design: Design = EDITED_DESIGN,
): Promise<WorkingCopy> {
  const copy = plantDesign(design);
  const bound = await currentStaffPresetWorld().fake.bindWorkingCopy({
    session: actingSessionOf(session),
    designId: copy.id,
    presetId,
  });
  if (bound.kind !== "bound") throw new Error("seed: binding refused");
  return copy;
}

function actingSessionOf(session: SeededSession): StaffActingSession {
  return {
    sessionTokenHash: session.tokenHash,
    idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
  };
}

const THUMBNAIL_WIDTH_PX = 1280;
const THUMBNAIL_HEIGHT_PX = 960;

/** The one valid update body: the stored revision, a name and an image, and the members a caller may add. */
export function validUpdateBody(
  more: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
  return {
    revision: STORED_REVISION,
    expectedContentRevision: 1,
    name: "Updated kitchen",
    imageType: "image/png",
    image: base64Of(pngOf(THUMBNAIL_WIDTH_PX, THUMBNAIL_HEIGHT_PX)),
    ...more,
  };
}

/** `PUT /api/designs/{id}/preset` as a browser sends it; the caller names the cookies. */
export function updateRequestFor(
  id: string,
  init: Pick<AccountRequestInit, "cookie" | "json" | "secFetchSite">,
) {
  return accountRequest(`/api/designs/${id}/preset`, {
    method: "PUT",
    headers: { "x-forwarded-for": "192.0.2.10" },
    json: validUpdateBody(),
    ...init,
  });
}

/** The cookies of an update that has everything: the copy's credentials and the administrator's session. */
export function cookieOf(copy: WorkingCopy, session: SeededSession): string {
  return `${copy.credentialsCookie}; ${session.cookie}`;
}
