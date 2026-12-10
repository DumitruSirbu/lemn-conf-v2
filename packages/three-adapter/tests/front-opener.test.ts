// The open-fronts view (`front-opener.ts`): each front moves by the motion its builder tagged, the carcass is hollowed
// only while open, and closing gives back exactly the body that was built.
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import { setHandlesVisible } from "../src/decomposed-bodies.js";
import {
  createFrontOpener,
  DRAWER_TRAVEL_SHARE,
  drawerTravelShare,
  frontGroupsOf,
  PUSH_POP_M,
  shelfHeightsFor,
  UNDAMPED_FRONT_MOTION,
} from "../src/front-opener.js";
import { frontOpeningOf, hingeSideFor } from "../src/front-opening-kind.js";
import { makeKit, type Kit } from "../src/kitchen-parts.js";
import {
  createHeadlessCanvas,
  installHeadlessDocument,
} from "./support/headless-canvas.js";

let kit: Kit;

beforeAll(() => {
  installHeadlessDocument();
  kit = makeKit({ createCanvas: createHeadlessCanvas });
});

/** A `solids` root holding one body under a placement id, as `scene-sync.ts` mounts it. */
function mount(
  key: "base-2door" | "base-3drawer" | "wall-lift" | "base-dishwasher",
) {
  const solids = new THREE.Group();
  const body = kit.builders[key]();
  body.userData["placementId"] = "p1";
  solids.add(body);
  solids.updateMatrixWorld(true);
  return { solids, body };
}

function runToRest(opener: ReturnType<typeof createFrontOpener>): number {
  let frames = 0;
  while (opener.step(1 / 60)) {
    frames += 1;
    if (frames > 600) throw new Error("the fronts never came to rest");
  }
  return frames;
}

function snapshot(body: THREE.Object3D): string {
  const parts: string[] = [];
  body.traverse((node) => {
    parts.push(
      `${node.name}|${String(node.visible)}|${node.position
        .toArray()
        .map((v) => v.toFixed(6))
        .join(",")}|${node.quaternion
        .toArray()
        .map((v) => v.toFixed(6))
        .join(",")}`,
    );
  });
  return parts.join("\n");
}

describe("the builders tag how each front opens", () => {
  it("a two-door base opens outward from the middle", () => {
    const kinds = frontGroupsOf(kit.builders["base-2door"]()).map(
      frontOpeningOf,
    );
    expect(kinds).toEqual(["hinge-left", "hinge-right"]);
  });

  it("drawers, lift-up flaps and the dishwasher door are told apart", () => {
    expect(
      frontGroupsOf(kit.builders["base-3drawer"]()).map(frontOpeningOf),
    ).toEqual(["drawer", "drawer", "drawer"]);
    expect(
      frontGroupsOf(kit.builders["wall-lift"]()).map(frontOpeningOf),
    ).toEqual(["lift"]);
    expect(
      frontGroupsOf(kit.builders["base-dishwasher"]()).map(frontOpeningOf),
    ).toEqual(["drop"]);
  });

  it("a bar on one edge puts the hinges on the other; no side bar falls back to the seat", () => {
    expect(hingeSideFor("right", 0)).toBe("hinge-left");
    expect(hingeSideFor("left", 0)).toBe("hinge-right");
    expect(hingeSideFor("top", -0.2)).toBe("hinge-left");
    expect(hingeSideFor("none", 0.2)).toBe("hinge-right");
    expect(hingeSideFor("bottom", 0)).toBe("hinge-left");
  });
});

describe("opening and closing", () => {
  it("a hinged leaf swings into the room about its hinge edge, which stays put", () => {
    const { solids, body } = mount("base-2door");
    const [left] = frontGroupsOf(body);
    const slab = left?.getObjectByName("door_front") as THREE.Mesh | undefined;
    if (!left || !slab) throw new Error("no leaf");
    slab.geometry.computeBoundingBox();
    const local = slab.geometry.boundingBox ?? new THREE.Box3();
    // The hinge line: the slab's back face on its left edge, in the leaf's own frame.
    const hinge = new THREE.Vector3(local.min.x, 0, local.min.z).add(
      slab.position,
    );
    const hingeBefore = hinge.clone().applyMatrix4(left.matrixWorld);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    solids.updateMatrixWorld(true);

    const hingeAfter = hinge.clone().applyMatrix4(left.matrixWorld);
    expect(hingeAfter.distanceTo(hingeBefore)).toBeLessThan(1e-9);
    // Swung past square: the free edge now stands in front of the carcass, not beside it.
    const open = new THREE.Box3().setFromObject(slab);
    expect(open.max.z - open.min.z).toBeGreaterThan(0.25);
    expect(open.max.x).toBeLessThan(hingeBefore.x + 0.03);
  });

  it("hollows the carcass while open and gives back the identical body once shut", () => {
    const { solids, body } = mount("base-2door");
    const before = snapshot(body);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    const shell = body.getObjectByName("carcass_shell");
    expect(shell?.visible).toBe(false);
    expect(body.getObjectByName("open_interior")).toBeDefined();
    expect(body.getObjectByName("interior_shelf")).toBeDefined();

    opener.setOpen(new Set(), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    expect(body.getObjectByName("open_interior")).toBeUndefined();
    expect(snapshot(body)).toBe(before);
  });

  it("a drawer stack opens as a cascade: the top drawer runs out furthest, each one below less", () => {
    const { solids, body } = mount("base-3drawer");
    const drawers = frontGroupsOf(body).sort(
      (a, b) => b.position.y - a.position.y,
    );
    const rest = drawers.map((d) => d.position.z);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);

    const runs = drawers.map((d, i) => d.position.z - (rest[i] ?? 0));
    expect(runs[0]).toBeGreaterThan(runs[1] ?? Infinity);
    expect(runs[1]).toBeGreaterThan(runs[2] ?? Infinity);
    expect(runs[2]).toBeGreaterThan(0);
    expect(drawerTravelShare(0)).toBe(DRAWER_TRAVEL_SHARE);
  });

  it("the top drawer runs out by its share of the carcass depth, with a box behind it and no shelves", () => {
    const { solids, body } = mount("base-3drawer");
    const [drawer] = frontGroupsOf(body).sort(
      (a, b) => b.position.y - a.position.y,
    );
    if (!drawer) throw new Error("no drawer");
    const restZ = drawer.position.z;
    const shell = body.getObjectByName("carcass_shell") as THREE.Mesh;
    shell.geometry.computeBoundingBox();
    const box = shell.geometry.boundingBox ?? new THREE.Box3();
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);

    expect(drawer.position.z - restZ).toBeCloseTo(
      (box.max.z - box.min.z) * DRAWER_TRAVEL_SHARE,
      6,
    );
    expect(drawer.getObjectByName("open_drawer_box")).toBeDefined();
    expect(body.getObjectByName("interior_shelf")).toBeUndefined();
  });

  it("a lift-up flap rises above the carcass it covered", () => {
    const { solids, body } = mount("wall-lift");
    const [flap] = frontGroupsOf(body);
    if (!flap) throw new Error("no flap");
    const closedTop = new THREE.Box3().setFromObject(flap).max.y;
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    solids.updateMatrixWorld(true);

    expect(new THREE.Box3().setFromObject(flap).max.y).toBeGreaterThan(
      closedTop + 0.05,
    );
  });

  it("a push-to-open front pops out of its latch before it swings", () => {
    const { solids, body } = mount("base-2door");
    setHandlesVisible(body, false);
    const [leaf] = frontGroupsOf(body);
    if (!leaf) throw new Error("no leaf");
    const rest = leaf.position.clone();
    const restQuaternion = leaf.quaternion.clone();
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    // A few frames in: straight out, not yet turned.
    opener.step(0.05);
    expect(leaf.quaternion.angleTo(restQuaternion)).toBeLessThan(1e-6);
    expect(leaf.position.z - rest.z).toBeGreaterThan(0);
    expect(leaf.position.z - rest.z).toBeLessThanOrEqual(PUSH_POP_M + 1e-9);
  });

  it("a damped (soft-close) front takes longer to shut than an undamped one", () => {
    const close = (isDamped: boolean) => {
      const { solids } = mount("base-2door");
      const opener = createFrontOpener({ kit, solidsRoot: solids });
      opener.setOpen(new Set(["p1"]), { isDamped });
      runToRest(opener);
      opener.setOpen(new Set(), { isDamped });
      return runToRest(opener);
    };
    expect(close(true)).toBeGreaterThan(close(false));
  });

  it("a body rebuilt while open is shown open at once, and dispose shuts everything", () => {
    const { solids, body } = mount("base-2door");
    const opener = createFrontOpener({ kit, solidsRoot: solids });
    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);

    // The scene re-mounts the body (a finish change, a resize): a new instance under the same id.
    solids.remove(body);
    const rebuilt = kit.builders["base-2door"]();
    rebuilt.userData["placementId"] = "p1";
    solids.add(rebuilt);
    const closedSnapshot = snapshot(rebuilt);
    opener.resync();
    expect(opener.step(1 / 60)).toBe(false);
    expect(rebuilt.getObjectByName("carcass_shell")?.visible).toBe(false);

    opener.dispose();
    expect(snapshot(rebuilt)).toBe(closedSnapshot);
  });
});

describe("shelves", () => {
  it("none in a short box, one in a base or wall carcass, several in a tall one", () => {
    expect(shelfHeightsFor(0, 0.4)).toEqual([]);
    expect(shelfHeightsFor(0.1, 0.72)).toEqual([0.1 + 0.36]);
    expect(shelfHeightsFor(0, 2.1).length).toBe(5);
  });
});
