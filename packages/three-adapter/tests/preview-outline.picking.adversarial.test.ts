// The dotted preview outline must change no pick, wherever it is mounted and however the room is reflected.
//
// `preview-outline.test.ts` aims one ray through one box. What it cannot see is the sweep: a click anywhere across
// bodies, voids and empty air, from the front and from above, with the outline over every one of them, in a mirrored
// room, must answer exactly what the same click answers with no outline at all (DEVELOPMENT-SPEC §6.1: a dashed outline
// once stole clicks from its neighbours; §11 rows 2 and 22). The outline is mounted both where the stage puts it
// (beside the picked subtrees) and in the worst place there is (inside the solids), so the property holds because no
// line can be a hit, not merely because of where it stands.
import { fc, test as propertyTest } from "@fast-check/vitest";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { applyCornerDirection } from "../src/corner-direction.js";
import { createPickingRaycaster, pick } from "../src/picking.js";
import { buildPreviewOutline } from "../src/preview-outline.js";
import { buildVoidMesh } from "../src/void-mesh.js";

const CABINET_WIDTH_M = 0.6;
const CABINET_HEIGHT_M = 0.86;
const CABINET_DEPTH_M = 0.56;

interface Room {
  readonly root: THREE.Group;
  readonly solids: THREE.Group;
  readonly voids: THREE.Group;
}

function cabinet(id: string, x: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(CABINET_WIDTH_M, CABINET_HEIGHT_M, CABINET_DEPTH_M),
  );
  mesh.position.set(x, CABINET_HEIGHT_M / 2, CABINET_DEPTH_M / 2);
  mesh.userData["placementId"] = id;
  return mesh;
}

/** Two cabinets, a void between them and a void above the second, as the stage draws a room with a gap. */
function roomWith(options: {
  readonly direction: "left" | "right";
  readonly outlineAt: "none" | "beside-the-subtrees" | "inside-the-solids";
}): Room {
  const root = new THREE.Group();
  const solids = new THREE.Group();
  solids.add(cabinet("p-a", 0.3), cabinet("p-b", 1.5));
  const voids = new THREE.Group();
  for (const [x, y0, h] of [
    [0.9, 0, CABINET_HEIGHT_M],
    [1.5, 1.5, 0.7],
  ] as const) {
    const { group } = buildVoidMesh({
      id: `A|${x.toFixed(2)}:v0:${y0.toFixed(2)}`,
      col: `A|${x.toFixed(2)}`,
      wall: "A",
      x,
      z: CABINET_DEPTH_M / 2,
      ry: 0,
      w: CABINET_WIDTH_M,
      d: CABINET_DEPTH_M,
      y0,
      h,
      spanY0: y0,
      spanH: h,
    });
    voids.add(group);
  }
  root.add(solids, voids);
  if (options.outlineAt !== "none") {
    // Over every body and every void, and over the cabinets' predicted places.
    const { group } = buildPreviewOutline(
      [0.3, 0.9, 1.5, 2.1].flatMap((x) => [
        { frame: frameAt(x, 0, CABINET_HEIGHT_M) },
        { frame: frameAt(x, 1.5, 0.7) },
      ]),
    );
    (options.outlineAt === "inside-the-solids" ? solids : root).add(group);
  }
  applyCornerDirection(root, options.direction);
  root.updateWorldMatrix(true, true);
  return { root, solids, voids };
}

function frameAt(x: number, y0: number, h: number) {
  return {
    x,
    z: CABINET_DEPTH_M / 2,
    ry: 0,
    y0,
    w: CABINET_WIDTH_M,
    h,
    d: CABINET_DEPTH_M,
  };
}

function pickFrom(
  room: Room,
  origin: readonly [number, number, number],
  direction: readonly [number, number, number],
) {
  const raycaster = createPickingRaycaster();
  raycaster.set(
    new THREE.Vector3(...origin),
    new THREE.Vector3(...direction).normalize(),
  );
  return pick(raycaster, room.solids, room.voids);
}

const MOUNTINGS = ["beside-the-subtrees", "inside-the-solids"] as const;
const DIRECTIONS = ["left", "right"] as const;

describe.each(DIRECTIONS)("in a %s-hand room", (direction) => {
  const bare = roomWith({ direction, outlineAt: "none" });
  const sign = direction === "right" ? -1 : 1;

  describe.each(MOUNTINGS)("with the outline %s", (outlineAt) => {
    const outlined = roomWith({ direction, outlineAt });

    propertyTest.prop([
      fc.double({ min: -0.3, max: 2.6, noNaN: true }),
      fc.double({ min: 0.02, max: 2.3, noNaN: true }),
    ])(
      "answers a ray from the front, at any height and across the whole wall, as it does with no outline",
      (alongM, heightM) => {
        const origin = [sign * alongM, heightM, 3] as const;
        const toward = [0, 0, -1] as const;

        expect(pickFrom(outlined, origin, toward)).toEqual(
          pickFrom(bare, origin, toward),
        );
      },
    );

    propertyTest.prop([
      fc.double({ min: -0.3, max: 2.6, noNaN: true }),
      fc.double({ min: 0, max: 0.56, noNaN: true }),
    ])(
      "answers a ray from above, over the whole wall and its depth, as it does with no outline",
      (alongM, depthM) => {
        const origin = [sign * alongM, 3, depthM] as const;
        const toward = [0, -1, 0] as const;

        expect(pickFrom(outlined, origin, toward)).toEqual(
          pickFrom(bare, origin, toward),
        );
      },
    );

    propertyTest.prop([
      fc.double({ min: -0.3, max: 2.6, noNaN: true }),
      fc.double({ min: 0.02, max: 2.3, noNaN: true }),
      fc.double({ min: -0.4, max: 0.4, noNaN: true }),
    ])(
      "answers a slanted ray, as a camera above and in front of the room casts, as it does with no outline",
      (alongM, heightM, slant) => {
        const origin = [sign * (alongM + 2 * slant), heightM + 1.5, 3] as const;
        const toward = [-sign * slant, -0.5, -1] as const;

        expect(pickFrom(outlined, origin, toward)).toEqual(
          pickFrom(bare, origin, toward),
        );
      },
    );
  });

  it("is non-vacuous: the sweep's rays reach a placement, a void and empty air", () => {
    const answers = [0.3, 0.9, 1.5, 2.4].flatMap((alongM) =>
      [0.4, 1.8].map((heightM) =>
        pickFrom(bare, [sign * alongM, heightM, 3], [0, 0, -1]),
      ),
    );

    expect(answers.some((answer) => answer?.kind === "placement")).toBe(true);
    expect(answers.some((answer) => answer?.kind === "void")).toBe(true);
    expect(answers.some((answer) => answer === null)).toBe(true);
  });
});
