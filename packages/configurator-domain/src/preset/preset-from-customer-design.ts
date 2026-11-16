// The kitchen of a customer, projected into the document of a preset (M13 P-20, ADR 0186 decision 13). Every Step 1
// shows a preset, so no free text a customer could have written may survive into it. The output is built field by field
// from the input and never by a copy, so a member this projection does not name cannot reach it. I/O-free: the
// catalogue, the tier ids the active price book holds, the clock and the id source are handed in.

import {
  DesignRoomShapeSchema,
  DesignWallSchema,
  HandleSchema,
  type CabinetBody,
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type DesignSettings,
  type EmptyColumn,
  type Handle,
} from "../design.js";
import {
  FREE_COLOUR_PATTERN,
  PALETTE_ENTRY_IDS,
  type Finish,
} from "../materials.js";
import { pickDefined } from "../pick-defined.js";
import type { BodyCatalog } from "../void-engine.js";

export interface CustomerDesignProjectionContext {
  /** The current catalogue: a build id it does not hold refuses the projection, and a `depthFromBuildId` it does not
   *  hold is dropped. */
  readonly catalog: BodyCatalog;
  /** The tier ids the active price book holds. A tier id outside them is dropped from the settings, so the kitchen
   *  is priced at the book's default tier of that group (an absent tier is the default, `DesignSettingsSchema`). */
  readonly heldMaterialTierIds: readonly string[];
  readonly heldHardwareTierIds: readonly string[];
  /** One new instance identifier per call, never one the customer's document holds. */
  readonly freshPlacementId: () => string;
  /** The timestamp both `createdAt` and `updatedAt` become. */
  readonly occurredAt: string;
}

/** `UNKNOWN_BUILD_ID`: a body the catalogue does not hold. `NOT_A_CLOSED_VALUE`: a wall or a room shape outside its
 *  enum, where the member is required and there is nothing to drop. */
export type CustomerDesignRefusal = "UNKNOWN_BUILD_ID" | "NOT_A_CLOSED_VALUE";

export type CustomerDesignProjection =
  | { readonly ok: true; readonly design: Design }
  | { readonly ok: false; readonly code: CustomerDesignRefusal };

const CORNER_DIRECTIONS: readonly unknown[] = ["left", "right"];

/**
 * The preset document of a customer's kitchen, or a refusal.
 *
 * - A body whose build id the catalogue does not hold refuses the projection (`UNKNOWN_BUILD_ID`).
 * - A closed value outside its vocabulary does not survive, whatever parsed the document before. A required one (a
 *   wall, the room's shape) refuses the projection (`NOT_A_CLOSED_VALUE`); an optional one (a handle, a corner
 *   direction, a finish whose colour is not `#rrggbb` or whose palette entry is not declared) is dropped.
 * - Every placement gets a fresh identifier (identifiers are free strings, `MAX_IDENTIFIER_LENGTH`).
 * - A `depthFromBuildId` is kept only when the catalogue holds it; otherwise the key is dropped.
 * - A tier id is kept only when the book holds it; otherwise the key is dropped.
 * - `presetId` is `null` and both timestamps are `occurredAt`.
 *
 * The geometry and the order of every list are the customer's own. A refused document mints no identifier.
 */
export function presetFromCustomerDesign(
  design: Design,
  context: CustomerDesignProjectionContext,
): CustomerDesignProjection {
  if (!holdsEveryBuildId(design, context.catalog)) {
    return { ok: false, code: "UNKNOWN_BUILD_ID" };
  }
  if (!holdsEveryRequiredWord(design)) {
    return { ok: false, code: "NOT_A_CLOSED_VALUE" };
  }
  return { ok: true, design: projectedDesign(design, context) };
}

function holdsEveryBuildId(design: Design, catalog: BodyCatalog): boolean {
  return design.placements.every(({ body }) => catalog.has(body.buildId));
}

/** The room's shape and every wall are required members of a closed vocabulary: there is nothing to drop. */
function holdsEveryRequiredWord({
  room,
  placements,
  emptyColumns = [],
  columnExtents = [],
}: Design): boolean {
  const walls = [...placements, ...emptyColumns, ...columnExtents].map(
    ({ wall }) => wall,
  );
  return (
    DesignRoomShapeSchema.safeParse(room.shape).success &&
    walls.every((wall) => DesignWallSchema.safeParse(wall).success)
  );
}

function projectedDesign(
  design: Design,
  context: CustomerDesignProjectionContext,
): Design {
  const { occurredAt } = context;
  return {
    room: projectedRoom(design.room),
    presetId: null,
    placements: design.placements.map((placement) =>
      projectedPlacement(placement, context.freshPlacementId()),
    ),
    ...(design.emptyColumns === undefined
      ? {}
      : {
          emptyColumns: columnsKeepingHeldDepths(design.emptyColumns, context),
        }),
    ...(design.columnExtents === undefined
      ? {}
      : {
          columnExtents: columnsKeepingHeldDepths(
            design.columnExtents,
            context,
          ),
        }),
    ...(design.settings === undefined
      ? {}
      : { settings: projectedSettings(design.settings, context) }),
    createdAt: occurredAt,
    updatedAt: occurredAt,
  };
}

function projectedRoom(room: DesignRoom): DesignRoom {
  const { shape, widthMm, depthMm, heightMm, cornerDirection } = room;
  // The direction is carried as stored, never interpreted (`cornerDirectionOf` is its one reader): only its vocabulary
  // is checked, and a word outside it is dropped.
  const closedDirection = CORNER_DIRECTIONS.includes(cornerDirection)
    ? pickDefined(room, ["cornerDirection"])
    : {};
  return {
    shape,
    widthMm,
    depthMm,
    heightMm,
    ...pickDefined(room, ["wallCMm"]),
    ...closedDirection,
  };
}

function projectedPlacement(
  { wall, alongMm, y0Mm, body }: DesignPlacement,
  freshId: string,
): DesignPlacement {
  return { id: freshId, wall, alongMm, y0Mm, body: projectedBody(body) };
}

function projectedBody(body: CabinetBody): CabinetBody {
  const { buildId, widthMm, heightMm, finish, handle, seatDepthMm } = body;
  return {
    buildId,
    widthMm,
    heightMm,
    ...(seatDepthMm === undefined ? {} : { seatDepthMm }),
    ...finishMember(finish),
    ...handleMember(handle),
  };
}

/** The finish as members to spread: none when it is absent or outside the closed vocabulary. */
function finishMember(finish: Finish | undefined): { finish?: Finish } {
  const closed = closedFinishOf(finish);
  return closed === undefined ? {} : { finish: closed };
}

function closedFinishOf(finish: Finish | undefined): Finish | undefined {
  if (finish?.kind === "palette-entry") {
    return PALETTE_ENTRY_IDS.some((id) => id === finish.entryId)
      ? { kind: "palette-entry", entryId: finish.entryId }
      : undefined;
  }
  if (finish?.kind === "free-colour") {
    return typeof finish.value === "string" &&
      FREE_COLOUR_PATTERN.test(finish.value)
      ? { kind: "free-colour", value: finish.value }
      : undefined;
  }
  return undefined;
}

function handleMember(handle: unknown): { handle?: Handle } {
  const parsed = HandleSchema.safeParse(handle);
  return parsed.success ? { handle: parsed.data } : {};
}

function topRowHandleMember(handle: unknown): { topRowHandle?: Handle } {
  const parsed = HandleSchema.safeParse(handle);
  return parsed.success ? { topRowHandle: parsed.data } : {};
}

function columnsKeepingHeldDepths(
  columns: readonly EmptyColumn[],
  { catalog }: CustomerDesignProjectionContext,
): EmptyColumn[] {
  return columns.map((column) => {
    const { wall, alongMm, widthMm, y0Mm, topMm, depthMm } = column;
    const { depthFromBuildId } = column;
    const isHeldDepth =
      depthFromBuildId !== undefined && catalog.has(depthFromBuildId);
    return {
      wall,
      alongMm,
      widthMm,
      y0Mm,
      topMm,
      depthMm,
      ...(isHeldDepth ? { depthFromBuildId } : {}),
    };
  });
}

function projectedSettings(
  settings: DesignSettings,
  context: CustomerDesignProjectionContext,
): DesignSettings {
  const { materialTierId, hardwareTierId, finish, handle, topRowHandle } =
    settings;
  return {
    ...pickDefined(settings, ["cabinetDepthMm"]),
    ...finishMember(finish),
    ...handleMember(handle),
    ...topRowHandleMember(topRowHandle),
    ...(isHeldTier(materialTierId, context.heldMaterialTierIds)
      ? { materialTierId }
      : {}),
    ...(isHeldTier(hardwareTierId, context.heldHardwareTierIds)
      ? { hardwareTierId }
      : {}),
  };
}

function isHeldTier(
  tierId: string | undefined,
  heldTierIds: readonly string[],
): tierId is string {
  return tierId !== undefined && heldTierIds.includes(tierId);
}
