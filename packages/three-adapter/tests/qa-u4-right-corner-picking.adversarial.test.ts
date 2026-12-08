// M7B wave U4 adversarial QA — picking and the outline on the right X-leg and the base return, swept
// (ADR 0132 d2; criterion 3).
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import { createPickingRaycaster, pick } from "../src/picking.js";
import {
  buildSelectionOutline,
  SELECTION_MARK_OFFSET_M,
} from "../src/selection-outline.js";
import { installHeadlessDocument } from "./support/headless-canvas.js";
import {
  FRAME_TO_DRAWN_BODY_GAP_M,
  selectionOfPlacement,
  worldBoxOfFrame,
} from "./support/selection-frames.js";
import {
  labelOf,
  mountedById,
  mountU,
  namedMeshBox,
  recordsOf,
  SWEPT_US,
  worldBox,
  type MountedU,
} from "./support/u-scene.js";

const EXACT_M = 1e-6;
const IN_FRONT_OF_THE_RETURN_M = 0.05;

beforeAll(() => {
  installHeadlessDocument();
});

function clickAlong(
  scene: MountedU,
  origin: THREE.Vector3,
  direction: THREE.Vector3,
): string | undefined {
  const raycaster = createPickingRaycaster();
  raycaster.set(origin, direction.clone().normalize());
  return pick(raycaster, scene.stage.solidsRoot, new THREE.Group())?.id;
}

function centreOf(box: THREE.Box3): THREE.Vector3 {
  return box.getCenter(new THREE.Vector3());
}

describe.each(
  SWEPT_US.map((dimensions) => [labelOf(dimensions), dimensions] as const),
)(
  "%s: picking and the outline on the right corner (criterion 3)",
  (_label, dimensions) => {
    const scene = mountU(dimensions);

    /** Above the worktop and below the wall row's 1.5 m, so the click is the base row's to answer. */
    const ABOVE_THE_WORKTOP_M = 1.2;

    it("selects the right X-leg from above its worktop, over the part the return does not cover", () => {
      const worktop = namedMeshBox(
        mountedById(scene, "right-p25"),
        "countertop",
      );
      const returnTop = namedMeshBox(
        mountedById(scene, "right-p26"),
        "countertop",
      );
      const aim = new THREE.Vector3(
        centreOf(worktop).x,
        ABOVE_THE_WORKTOP_M,
        (worktop.min.z + returnTop.min.z) / 2,
      );

      expect(clickAlong(scene, aim, new THREE.Vector3(0, -1, 0))).toBe(
        "right-p25",
      );
    });

    it("selects the right base return from above its worktop", () => {
      const aim = centreOf(
        namedMeshBox(mountedById(scene, "right-p26"), "countertop"),
      ).setY(ABOVE_THE_WORKTOP_M);

      expect(clickAlong(scene, aim, new THREE.Vector3(0, -1, 0))).toBe(
        "right-p26",
      );
    });

    it("selects the right base return from the room side, never its wall or its X-leg", () => {
      const box = worldBox(mountedById(scene, "right-p26"));
      // Just in front of the return's face, and not a metre: in the narrowest U a metre in front of
      // the right return is inside the left one, and since ADR 0135 that body has a fixed front for
      // a ray leaving its carcass to hit from behind.
      const aim = new THREE.Vector3(
        box.min.x - IN_FRONT_OF_THE_RETURN_M,
        0.4,
        centreOf(box).z,
      );

      expect(clickAlong(scene, aim, new THREE.Vector3(1, 0, 0))).toBe(
        "right-p26",
      );
    });

    it.each(["right-p25", "right-p26"])(
      "marks %s at its record frame's corners, DoubleSide on the line only, the frame holding where the body is drawn",
      (id) => {
        const stageRoot = new THREE.Group();
        stageRoot.add(scene.stage.solidsRoot);
        const selection = selectionOfPlacement(recordsOf(scene.design), id);

        const outline = buildSelectionOutline(selection);
        stageRoot.add(outline.group);
        stageRoot.updateMatrixWorld(true);
        const frameBox = worldBoxOfFrame(selection.frame);
        const body = worldBox(mountedById(scene, id));
        const marks = worldBox(outline.line);

        // The marks reach the frame's face plus the offset, along the wall and up the body, and no further.
        expect(marks.min.y).toBeCloseTo(
          frameBox.min.y - SELECTION_MARK_OFFSET_M,
          4,
        );
        expect(marks.max.y).toBeCloseTo(
          frameBox.max.y + SELECTION_MARK_OFFSET_M,
          4,
        );
        // The frame lies inside the drawn body, short of it by the worktop and its overhang at most, so a mark
        // anchored to the frame stands on the body the customer sees.
        expect(
          body.containsBox(frameBox.clone().expandByScalar(-EXACT_M)),
        ).toBe(true);
        for (const axis of ["x", "y", "z"] as const) {
          expect(frameBox.min[axis] - body.min[axis]).toBeLessThan(
            FRAME_TO_DRAWN_BODY_GAP_M,
          );
          expect(body.max[axis] - frameBox.max[axis]).toBeLessThan(
            FRAME_TO_DRAWN_BODY_GAP_M,
          );
        }
        expect(outline.line.material.side).toBe(THREE.DoubleSide);
      },
    );
  },
);
