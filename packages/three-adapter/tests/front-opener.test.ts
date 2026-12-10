// The open-fronts view (`front-opener.ts`): each front moves by the motion its builder tagged, the carcass is hollowed
// only while open, and closing gives back exactly the body that was built.
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import { markTopCabinet, tagBodyWidth } from "../src/body-tags.js";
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
import { orientFridgeDoors } from "../src/fridge-door-side.js";
import { tagWall } from "../src/wall-tag.js";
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
  key:
    | "base-2door"
    | "base-3drawer"
    | "wall-lift"
    | "base-dishwasher"
    | "tall-fridge-housing"
    | "tall-oven-tower",
) {
  const solids = new THREE.Group();
  const body = kit.builders[key]();
  body.userData["placementId"] = "p1";
  solids.add(body);
  solids.updateMatrixWorld(true);
  return { solids, body };
}

/** A `solids` root holding `body` under a placement id, seated at `floorM` as `scene-sync.ts` seats a frame's floor. */
function mountAt<T extends THREE.Object3D>(body: T, floorM: number) {
  const solids = new THREE.Group();
  body.userData["placementId"] = "p1";
  body.position.y = floorM;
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

  it("drawers, fold-up flaps and the dishwasher door are told apart", () => {
    expect(
      frontGroupsOf(kit.builders["base-3drawer"]()).map(frontOpeningOf),
    ).toEqual(["drawer", "drawer", "drawer"]);
    expect(
      frontGroupsOf(kit.builders["wall-lift"]()).map(frontOpeningOf),
    ).toEqual(["fold-up"]);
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

  it("a fold-up flap parks its folded pair above the carcass and in front of its front plane, and shuts back to the body as built", () => {
    const { solids, body } = mount("wall-lift");
    const [flap] = frontGroupsOf(body);
    if (!flap) throw new Error("no flap");
    const before = snapshot(body);
    const closedBox = new THREE.Box3().setFromObject(flap);
    const closedBottom = closedBox.min.y;
    const closedTop = closedBox.max.y;
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    // Halfway, the lower panel hangs parallel to the carcass's front: a slab as thin as it is, not tilted towards it.
    opener.step(0.9);
    solids.updateMatrixWorld(true);
    const lowerMidway = new THREE.Box3().setFromObject(
      body.getObjectByName("fold_panel_lower") ?? new THREE.Object3D(),
    );
    expect(lowerMidway.max.z - lowerMidway.min.z).toBeLessThan(0.03);
    expect(lowerMidway.min.y).toBeGreaterThan(closedBottom + 0.05);

    runToRest(opener);
    solids.updateMatrixWorld(true);

    const lowerOpen = new THREE.Box3().setFromObject(
      body.getObjectByName("fold_panel_lower") ?? new THREE.Object3D(),
    );
    const closedHeight = closedTop - closedBottom;
    // At its stop the lower panel still hangs parallel to the front, well out in the room...
    expect(lowerOpen.max.z - lowerOpen.min.z).toBeLessThan(0.03);
    expect(lowerOpen.min.z).toBeGreaterThan(closedBox.max.z + 0.1);
    // ...with its foot just under the carcass's top: nearly all the opening is clear.
    expect(lowerOpen.min.y).toBeGreaterThan(closedTop - closedHeight * 0.15);
    expect(lowerOpen.min.y).toBeLessThan(closedTop);
    expect(flap.getObjectByName("door_front")?.visible).toBe(false);
    // The Aventos hardware is drawn: two lift boxes, and each arm reaches from inside the carcass up to its bracket.
    const lifted = body.getObjectByName("open_fold_panels");
    const named = (name: string): THREE.Object3D[] => {
      const found: THREE.Object3D[] = [];
      lifted?.traverse((node) => {
        if (node.name === name) found.push(node);
      });
      return found;
    };
    expect(named("fold_lift_box")).toHaveLength(2);
    expect(named("fold_hinge")).toHaveLength(4);
    const [bracket] = named("fold_lift_bracket");
    const [arm] = named("fold_lift_arm");
    if (!bracket || !arm) throw new Error("no lift arm");
    const armBox = new THREE.Box3().setFromObject(arm);
    const bracketBox = new THREE.Box3().setFromObject(bracket);
    expect(armBox.min.z).toBeLessThan(closedBox.min.z);
    expect(armBox.intersectsBox(bracketBox.expandByScalar(0.01))).toBe(true);

    opener.setOpen(new Set(), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    expect(body.getObjectByName("open_fold_panels")).toBeUndefined();
    expect(snapshot(body)).toBe(before);
  });

  it("draws the hardware that moves each front: hinges that stay joined to the door, runners that run out, lift arms", () => {
    const named = (root: THREE.Object3D, name: string): THREE.Object3D[] => {
      const found: THREE.Object3D[] = [];
      root.traverse((node) => {
        if (node.name === name) found.push(node);
      });
      return found;
    };
    const openFully = (solids: THREE.Group) => {
      const opener = createFrontOpener({ kit, solidsRoot: solids });
      opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
      runToRest(opener);
      solids.updateMatrixWorld(true);
      return opener;
    };

    const doors = mount("base-2door");
    const before = snapshot(doors.body);
    const opener = openFully(doors.solids);
    expect(named(doors.body, "hinge_leaf_half")).toHaveLength(4);
    const [knuckle] = named(doors.body, "hinge_knuckle");
    const [leafHalf] = named(doors.body, "hinge_leaf_half");
    if (!knuckle || !leafHalf) throw new Error("no hinge");
    // The knuckle still reaches the cup on the swung door.
    expect(
      new THREE.Box3()
        .setFromObject(knuckle)
        .intersectsBox(
          new THREE.Box3().setFromObject(leafHalf).expandByScalar(0.01),
        ),
    ).toBe(true);
    opener.setOpen(new Set(), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    expect(snapshot(doors.body)).toBe(before);

    const drawers = mount("base-3drawer");
    openFully(drawers.solids);
    const [carcassRail] = named(drawers.body, "runner_carcass_rail");
    const [drawerRail] = named(drawers.body, "runner_drawer_rail");
    if (!carcassRail || !drawerRail) throw new Error("no runner");
    expect(new THREE.Box3().setFromObject(drawerRail).max.z).toBeGreaterThan(
      new THREE.Box3().setFromObject(carcassRail).max.z + 0.1,
    );

    const top = mountAt(kit.make.wallLift(0.6, 0.4), 2.2);
    openFully(top.solids);
    // One mechanism at each carcass side.
    expect(named(top.body, "lift_box")).toHaveLength(2);
    expect(named(top.body, "lift_arm")).toHaveLength(2);
  });

  it("an oven tower's oven drops its door onto racks and a fan, its microwave swings its door onto a turntable", () => {
    const { solids, body } = mount("tall-oven-tower");
    const before = snapshot(body);
    const ovenFront = body.getObjectByName("oven_front");
    const mwFront = body.getObjectByName("mw_front");
    if (!ovenFront || !mwFront) throw new Error("no appliance fronts");
    const ovenClosed = new THREE.Box3().setFromObject(ovenFront);
    const mwClosed = new THREE.Box3().setFromObject(mwFront);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    solids.updateMatrixWorld(true);

    const named = (name: string): THREE.Object3D[] => {
      const found: THREE.Object3D[] = [];
      body.traverse((node) => {
        if (node.name === name) found.push(node);
      });
      return found;
    };
    expect(ovenFront.visible).toBe(false);
    expect(named("oven_rack")).toHaveLength(2);
    expect(named("oven_fan")).toHaveLength(1);
    expect(named("mw_turntable")).toHaveLength(1);
    const [ovenDoor, mwDoor] = named("open_appliance_door").sort(
      (a, b) =>
        new THREE.Box3().setFromObject(a).min.y -
        new THREE.Box3().setFromObject(b).min.y,
    );
    if (!ovenDoor || !mwDoor) throw new Error("no appliance doors");
    // The oven's door has dropped: it now lies out in the room, no higher than a hand's width over its hinge.
    const ovenOpen = new THREE.Box3().setFromObject(ovenDoor);
    expect(ovenOpen.max.y).toBeLessThan(ovenClosed.min.y + 0.15);
    expect(ovenOpen.max.z).toBeGreaterThan(ovenClosed.max.z + 0.3);
    // The microwave's door has swung on its left edge, out into the room.
    const mwOpen = new THREE.Box3().setFromObject(mwDoor);
    expect(mwOpen.max.z).toBeGreaterThan(mwClosed.max.z + 0.3);
    expect(mwOpen.min.x).toBeLessThan(mwClosed.min.x + 0.05);

    opener.setOpen(new Set(), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    expect(snapshot(body)).toBe(before);
  });

  it("a fridge housing opens onto a fridge-freezer: the fridge's glass shelves on top, the freezer's drawers below, the appliance's doors on its own", () => {
    const { solids, body } = mount("tall-fridge-housing");
    // Oriented first, as `scene-sync.ts` orients every fridge on mount: closing re-orients it, which must change nothing.
    orientFridgeDoors(solids);
    const before = snapshot(body);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    solids.updateMatrixWorld(true);

    expect(body.getObjectByName("fridge_interior")?.visible).toBe(false);
    const part = (name: string) => {
      const node = body.getObjectByName(name);
      if (!node) throw new Error(`no ${name}`);
      return new THREE.Box3().setFromObject(node);
    };
    const shelves = part("fridge_glass_shelves");
    const drawers = part("fridge_drawers");
    // The freezer's drawers reach well below every fridge shelf: the freezer is at the bottom.
    expect(drawers.min.y).toBeLessThan(shelves.min.y - 0.2);
    // The appliance's own door panel on the fridge door and on the freezer door, none on the short flap above them.
    let doorsWithBins = 0;
    for (const door of frontGroupsOf(body)) {
      if (door.getObjectByName("open_fridge_door_liner")) doorsWithBins += 1;
    }
    expect(doorsWithBins).toBe(2);

    opener.setOpen(new Set(), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    expect(snapshot(body)).toBe(before);
  });

  it("a fridge housing hinges on the side nearer its wall's end, its bar on the other edge, closed and open", () => {
    const hingeSideAt = (fridgeX: number, neighbourX: number) => {
      const solids = new THREE.Group();
      const fridge = kit.builders["tall-fridge-housing"]();
      fridge.userData["placementId"] = "p1";
      fridge.position.x = fridgeX;
      const neighbour = kit.builders["base-2door"]();
      neighbour.userData["placementId"] = "p2";
      neighbour.position.x = neighbourX;
      for (const body of [fridge, neighbour]) {
        tagWall(body, "A");
        solids.add(body);
      }
      orientFridgeDoors(solids);
      // Every door of the column, the top box's flap included, hinges the same way.
      const sides = new Set(
        frontGroupsOf(fridge).map((door) => frontOpeningOf(door)),
      );
      expect(sides.size).toBe(1);
      const tallest = frontGroupsOf(fridge).reduce((tall, door) => {
        const height = (node: THREE.Object3D) => {
          const box = new THREE.Box3().setFromObject(node);
          return box.max.y - box.min.y;
        };
        return height(door) > height(tall) ? door : tall;
      });
      const bar = tallest.getObjectByName("handle");
      if (!bar) throw new Error("no bar on the fridge door");
      const barSide = bar.position.x < 0 ? "left" : "right";
      const lowest = frontGroupsOf(fridge).reduce((low, door) =>
        new THREE.Box3().setFromObject(door).min.y <
        new THREE.Box3().setFromObject(low).min.y
          ? door
          : low,
      );
      const closed = new THREE.Box3().setFromObject(lowest);
      const opener = createFrontOpener({ kit, solidsRoot: solids });
      opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
      runToRest(opener);
      solids.updateMatrixWorld(true);
      const open = new THREE.Box3().setFromObject(lowest);
      // The swung door stands at its hinge edge.
      const hinge =
        Math.abs(open.max.x - closed.max.x) <
        Math.abs(open.min.x - closed.min.x)
          ? "right"
          : "left";
      return { hinge, barSide };
    };

    expect(hingeSideAt(1.2, 0)).toEqual({ hinge: "right", barSide: "left" });
    expect(hingeSideAt(0, 1.2)).toEqual({ hinge: "left", barSide: "right" });
  });

  it("a fold-up rising into the top row, over a fridge, lifts in one piece like a top cabinet", () => {
    const { solids, body } = mountAt(kit.make.wallLift(0.7, 0.75, 0.66), 1.85);
    const [flap] = frontGroupsOf(body);
    if (!flap) throw new Error("no flap");
    const closed = new THREE.Box3().setFromObject(flap);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    solids.updateMatrixWorld(true);

    expect(body.getObjectByName("open_fold_panels")).toBeUndefined();
    const lifted = new THREE.Box3().setFromObject(flap);
    expect(lifted.min.y).toBeGreaterThan(
      closed.min.y + (closed.max.y - closed.min.y) * 0.5,
    );
  });

  it("a push-to-open door on the top row swings on its hinges: only a lift-up cabinet lifts", () => {
    const { solids, body } = mountAt(kit.make.wallCabinet(0.6, 2, 0.4), 2.2);
    setHandlesVisible(body, false);
    const [leaf] = frontGroupsOf(body);
    if (!leaf) throw new Error("no leaf");
    const closed = new THREE.Box3().setFromObject(leaf);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    solids.updateMatrixWorld(true);

    const open = new THREE.Box3().setFromObject(leaf);
    expect(open.max.y).toBeLessThan(closed.max.y + 0.01);
    expect(open.max.z).toBeGreaterThan(closed.max.z + 0.1);
  });

  it("a lift-up on the top row lifts in one piece, not folded in two", () => {
    const { solids, body } = mountAt(kit.make.wallLift(0.6, 0.4), 2.2);
    const [flap] = frontGroupsOf(body);
    if (!flap) throw new Error("no flap");
    const closed = new THREE.Box3().setFromObject(flap);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    solids.updateMatrixWorld(true);

    expect(body.getObjectByName("open_fold_panels")).toBeUndefined();
    expect(new THREE.Box3().setFromObject(flap).max.y).toBeGreaterThan(
      closed.max.y + 0.05,
    );
  });

  it("the same push-to-open leaf on the wall row still swings on its hinges", () => {
    const { solids, body } = mountAt(kit.make.wallCabinet(0.6, 2, 0.4), 1.5);
    setHandlesVisible(body, false);
    const [leaf] = frontGroupsOf(body);
    if (!leaf) throw new Error("no leaf");
    const closed = new THREE.Box3().setFromObject(leaf);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    solids.updateMatrixWorld(true);

    expect(new THREE.Box3().setFromObject(leaf).max.y).toBeLessThan(
      closed.max.y + 0.01,
    );
  });

  it("opening takes over a second, and a lift-up flap is slower still than a hinged leaf", () => {
    const framesToOpen = (key: "base-2door" | "wall-lift") => {
      const { solids } = mount(key);
      const opener = createFrontOpener({ kit, solidsRoot: solids });
      opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
      return runToRest(opener);
    };
    expect(framesToOpen("base-2door")).toBeGreaterThan(60);
    expect(framesToOpen("wall-lift")).toBeGreaterThan(
      framesToOpen("base-2door"),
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

describe("fittings inside", () => {
  /** A sink base at the origin and a two-door wall cabinet on the wall row, `wallX` along the same wall. */
  function sinkRun(wallX: number) {
    const solids = new THREE.Group();
    const sink = kit.builders["base-sink"]();
    sink.userData["placementId"] = "sink";
    solids.add(sink);
    const wall = kit.make.wallCabinet(0.8, 2);
    wall.userData["placementId"] = "p1";
    wall.position.set(wallX, 1.45, 0);
    solids.add(wall);
    solids.updateMatrixWorld(true);
    return { solids, wall };
  }

  it("the wall cabinet over the sink opens on a plate drainer, not a shelf", () => {
    const { solids, wall } = sinkRun(0);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);

    expect(wall.getObjectByName("open_dish_rack")).toBeDefined();
    expect(wall.getObjectByName("interior_shelf")).toBeUndefined();
  });

  it("a wall cabinet beside the sink keeps its shelf", () => {
    const { solids, wall } = sinkRun(1.2);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);

    expect(wall.getObjectByName("open_dish_rack")).toBeUndefined();
    expect(wall.getObjectByName("interior_shelf")).toBeDefined();
  });

  it("an open dishwasher shows its tub, racks and steel door, and shuts back to the machine as built", () => {
    const { solids, body } = mount("base-dishwasher");
    const before = snapshot(body);
    const opener = createFrontOpener({ kit, solidsRoot: solids });

    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    expect(body.getObjectByName("dw_body")?.visible).toBe(false);
    expect(body.getObjectByName("dishwasher_lower_rack")).toBeDefined();
    expect(body.getObjectByName("open_dishwasher_door_liner")).toBeDefined();

    opener.setOpen(new Set(), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    expect(snapshot(body)).toBe(before);
  });
});

describe("shelves", () => {
  it("none in a short box, one in a base or wall carcass, several in a tall one", () => {
    expect(shelfHeightsFor(0, 0.4)).toEqual([]);
    expect(shelfHeightsFor(0.1, 0.72)).toEqual([0.1 + 0.36]);
    expect(shelfHeightsFor(0, 2.1).length).toBe(5);
  });
});

describe("what the view reads from the record, not from moving geometry (review of ADR 0195 A3, A6)", () => {
  const sideOf = (body: THREE.Object3D) =>
    new Set(frontGroupsOf(body).map((door) => frontOpeningOf(door)));

  /** Fridge `p1` at `fridgeX` between two 600 mm bodies on wall A, every body tagged with its declared width. */
  function fridgeRun(fridgeX: number, neighbourXs: readonly number[]) {
    const solids = new THREE.Group();
    const fridge = kit.builders["tall-fridge-housing"]();
    fridge.userData["placementId"] = "p1";
    fridge.position.x = fridgeX;
    const neighbours = neighbourXs.map((x, index) => {
      const body = kit.builders["base-2door"]();
      body.userData["placementId"] = `n${String(index)}`;
      body.position.x = x;
      return body;
    });
    for (const body of [fridge, ...neighbours]) {
      tagWall(body, "A");
      tagBodyWidth(body, 0.6);
      solids.add(body);
    }
    solids.updateMatrixWorld(true);
    return { solids, fridge, neighbours };
  }

  it("a top-row lift re-mounted while open (`resync`) still lifts in one piece", () => {
    const { solids } = mountAt(kit.builders["wall-lift"](), 2.2);
    const opener = createFrontOpener({ kit, solidsRoot: solids });
    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);

    solids.clear();
    const rebuilt = kit.builders["wall-lift"]();
    rebuilt.userData["placementId"] = "p1";
    rebuilt.position.y = 2.2;
    solids.add(rebuilt);
    solids.updateMatrixWorld(true);
    opener.resync();

    expect(rebuilt.getObjectByName("open_fold_panels")).toBeUndefined();
  });

  it("the record's top-cabinet tag decides the lift over the body's measured height", () => {
    const { solids, body } = mountAt(kit.builders["wall-lift"](), 1.5);
    markTopCabinet(body, true);
    const opener = createFrontOpener({ kit, solidsRoot: solids });
    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);

    expect(body.getObjectByName("open_fold_panels")).toBeUndefined();
  });

  it("a neighbour's open door does not move the fridge's wall end", () => {
    // Fridge in the middle of three equal bodies: a tie, which keeps the right.
    const { solids, fridge, neighbours } = fridgeRun(0.6, [0, 1.2]);
    orientFridgeDoors(solids);
    expect(sideOf(fridge)).toEqual(new Set(["hinge-right"]));
    const rightNeighbourDoor = frontGroupsOf(neighbours[1] ?? fridge)[0];
    if (!rightNeighbourDoor) throw new Error("no neighbour door");
    rightNeighbourDoor.position.x += 0.5;
    solids.updateMatrixWorld(true);

    orientFridgeDoors(solids);

    expect(sideOf(fridge)).toEqual(new Set(["hinge-right"]));
  });

  it("a fridge held open keeps its side when its wall end changes, and takes the new one once shut", () => {
    const { solids, fridge, neighbours } = fridgeRun(0.6, [0]);
    orientFridgeDoors(solids);
    expect(sideOf(fridge)).toEqual(new Set(["hinge-right"]));
    const opener = createFrontOpener({ kit, solidsRoot: solids });
    opener.setOpen(new Set(["p1"]), UNDAMPED_FRONT_MOTION);
    runToRest(opener);

    const neighbour = neighbours[0];
    if (!neighbour) throw new Error("no neighbour");
    neighbour.position.x = 1.2;
    solids.updateMatrixWorld(true);
    orientFridgeDoors(solids);
    expect(sideOf(fridge)).toEqual(new Set(["hinge-right"]));

    opener.setOpen(new Set(), UNDAMPED_FRONT_MOTION);
    runToRest(opener);
    expect(sideOf(fridge)).toEqual(new Set(["hinge-left"]));
  });
});
