// Instruments for the *Poziție* row's move over a corner in a browser (ADR 0196 decision 11; DEVELOPMENT-SPEC §9 2a).
// Shared by the phone spec and the desktop spec. No assertion about the product lives here: only the documents the
// journeys seed, which column of them is which, and what the server and the scene say after a press. A document's
// expected verdict is asked of `positionActionsFor` in the journey, so a room that stopped offering the jump fails in
// setup and not as a confusing miss later.
import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  deriveRecordedColumns,
  derivePlacementRecords,
  positionActionsFor,
  toMetres,
  type Design,
  type DesignWall,
  type MoveSide,
  type MoveVerdict,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import type { Page } from "@playwright/test";

import { readScene, type SceneBodyBounds } from "./mirror-flow";
import { composeKitchen } from "./u-design";

/** The owner's case: a right-hand L of 3600 x 2400 mm, generated at the default depth of 600 mm. */
export const OWNERS_ROOM = {
  shape: "L",
  widthMm: 3600,
  depthMm: 2400,
  heightMm: 2600,
  cornerDirection: "right",
} as const;

export function composeOwnersKitchen(): Design {
  return composeKitchen(OWNERS_ROOM);
}

/** One column of a document: the placements that stand over each other on one wall. */
export interface ColumnOfADocument {
  readonly wall: DesignWall;
  readonly ids: readonly string[];
  /** The id of its floor-standing body, the one a customer taps. */
  readonly baseId: string;
}

/** The sink's column on wall A and the dishwasher's on wall B: the two the owner's press exchanges. */
export interface TheOwnersColumns {
  readonly sink: ColumnOfADocument;
  readonly dishwasher: ColumnOfADocument;
}

export function recordsOf(design: Design): PlacementRecord[] {
  return derivePlacementRecords(
    design,
    buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
  );
}

/** The column whose floor-standing body is the first `buildId` on `wall`. Throws by name when the document has none,
 *  so a room the generator changed fails in setup. */
export function columnOfBase(
  design: Design,
  wall: DesignWall,
  buildId: string,
): ColumnOfADocument {
  const records = recordsOf(design);
  const base = records.find(
    (record) =>
      record.wall === wall &&
      design.placements.some(
        (placement) =>
          placement.id === record.id &&
          placement.body.buildId === buildId &&
          placement.y0Mm === 0,
      ),
  );
  if (!base) {
    throw new Error(`the document has no ${buildId} on the floor of ${wall}`);
  }
  return {
    wall,
    baseId: base.id,
    ids: records
      .filter((record) => record.wall === wall && record.col === base.col)
      .map((record) => record.id),
  };
}

export function theOwnersColumns(design: Design): TheOwnersColumns {
  return {
    sink: columnOfBase(design, "A", "base-sink"),
    dishwasher: columnOfBase(design, "B", "base-dishwasher"),
  };
}

/** What the engine says about pressing `towards` on `id` in `design`, asked the way the panel asks it. */
export function verdictOf(
  design: Design,
  id: string,
  towards: MoveSide,
): MoveVerdict {
  const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(design));
  const records = derivePlacementRecords(design, catalog);
  const columns = deriveRecordedColumns(
    records,
    design,
    toMetres(design.room.widthMm),
  );
  const actions = positionActionsFor({
    design,
    catalog,
    columns,
    target: { kind: "placement", id },
  });
  if (!actions) throw new Error(`the engine has no actions for ${id}`);
  return actions.move[towards];
}

export interface StoredMember {
  readonly id: string;
  readonly wall: string;
  readonly alongMm: number;
  readonly widthMm: number;
}

/** The document the server holds, read through the page's own credentials. */
export async function storedMembers(
  page: Page,
  designId: string,
): Promise<Map<string, StoredMember>> {
  const members = await page.evaluate(async (id) => {
    const response = await fetch(`/api/designs/${id}`, {
      credentials: "same-origin",
    });
    if (!response.ok)
      throw new Error(`GET /api/designs/${id}: ${String(response.status)}`);
    const payload = (await response.json()) as {
      design: {
        placements: {
          id: string;
          wall: string;
          alongMm: number;
          body: { widthMm: number };
        }[];
      };
    };
    return payload.design.placements.map((placement) => ({
      id: placement.id,
      wall: placement.wall,
      alongMm: placement.alongMm,
      widthMm: placement.body.widthMm,
    }));
  }, designId);
  return new Map(members.map((member) => [member.id, member]));
}

export function memberIn(
  members: ReadonlyMap<string, StoredMember>,
  id: string,
): StoredMember {
  const found = members.get(id);
  if (!found) throw new Error(`the stored document holds no placement ${id}`);
  return found;
}

/** What a stored member stands on: its wall and the two edges of its span, in whole millimetres. */
export function spanOf(member: StoredMember): {
  readonly wall: string;
  readonly fromMm: number;
  readonly toMm: number;
} {
  return {
    wall: member.wall,
    fromMm: member.alongMm - member.widthMm / 2,
    toMm: member.alongMm + member.widthMm / 2,
  };
}

/** How long the camera must hold still before a reading of it means "it is not moving": longer than the 0.7 s ease. */
const QUIET_MS = 1000;
const MAXIMUM_QUIET_ATTEMPTS = 10;

/** The camera's published matrices and its settle counter, once no further ease lands. Opening the rail narrows the
 *  canvas and can land one late, so the reading is taken only after the counter has held for a quiet period. */
export interface CameraReading {
  readonly matrices: string;
  readonly settleCount: string;
}

export async function readQuietCamera(page: Page): Promise<CameraReading> {
  const readout = page.getByTestId("selection-debug");
  let previous: CameraReading | undefined;
  for (let attempt = 0; attempt < MAXIMUM_QUIET_ATTEMPTS; attempt++) {
    const reading: CameraReading = {
      matrices: (await readout.getAttribute("data-scene-camera")) ?? "",
      settleCount:
        (await readout.getAttribute("data-scene-settle-count")) ?? "",
    };
    if (
      previous?.settleCount === reading.settleCount &&
      previous.matrices === reading.matrices
    )
      return reading;
    previous = reading;
    await page.waitForTimeout(QUIET_MS);
  }
  throw new Error("the camera never held still");
}

/** The body the scene mounted for `id`, as the published readout reports it. Read after a reload: the readout
 *  republishes bodies only when a camera ease lands, and a move never lands one. */
export async function mountedBody(
  page: Page,
  id: string,
): Promise<SceneBodyBounds> {
  const { bodies } = await readScene(page);
  const body = bodies.find((candidate) => candidate.placementId === id);
  if (!body) throw new Error(`the scene mounted no body for ${id}`);
  return body;
}
