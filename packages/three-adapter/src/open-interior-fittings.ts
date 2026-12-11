// What the open-fronts view (`front-opener.ts`) shows inside a body beyond bare boards: the plate drainer in the wall
// cabinet over the sink, the tub, racks and spray arm of a dishwasher whose decor door has dropped, and the built-in
// fridge-freezer of a fridge housing — the fridge on top with glass shelves and crispers, the freezer's drawers below.
//
// A view only, like the rest of the open-fronts view: none of it is in the catalogue, priced or saved. Each fitting is
// many thin wires, so its pieces are merged into one geometry and drawn as one mesh; the opener frees it on close.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

import type { Kit } from "./kitchen-parts.js";

const WIRE_M = 0.004;
const WIRE_PITCH_M = 0.028;
const PLATE_PIN_PITCH_M = 0.024;
const PLATE_PIN_HEIGHT_M = 0.09;

/** A fridge's own surfaces: white liner, glass shelves, frosted drawers. Shared by every open fridge and never freed,
 *  as the kit's materials are not. */
const FRIDGE_LINER = new THREE.MeshStandardMaterial({
  color: "#f3f5f6",
  roughness: 0.45,
});
const FRIDGE_GLASS = new THREE.MeshPhysicalMaterial({
  color: "#dbe7ec",
  roughness: 0.05,
  transparent: true,
  opacity: 0.4,
});
const FRIDGE_FROST = new THREE.MeshStandardMaterial({
  color: "#e6eef2",
  roughness: 0.3,
  transparent: true,
  opacity: 0.75,
});
const FRIDGE_SHEET_M = 0.006;
const FRIDGE_DIVIDER_M = 0.05;
const CRISPER_HEIGHT_M = 0.18;
const FRIDGE_SHELF_PITCH_M = 0.3;
const FREEZER_DRAWER_PITCH_M = 0.2;
/** Shelves stop short of the front, so the door's bins close in front of them. */
const SHELF_FRONT_CLEARANCE_M = 0.09;
const DOOR_BIN_DEPTH_M = 0.07;
/** The appliance's own door panel, fixed to the back of the housing's door. */
const FRIDGE_DOOR_PANEL_M = 0.03;
/** A door taller than this is the fridge's; shorter ones down to `DOOR_BIN_MIN_DOOR_M` are the freezer's. */
const FRIDGE_DOOR_MIN_M = 1;
const FRIDGE_DOOR_BINS = 4;
const FREEZER_RIB_PITCH_M = 0.06;
const DOOR_BIN_LIP_M = 0.06;
/** A door this short (a housing's top flap) is cabinet, not fridge, and carries no bins. */
const DOOR_BIN_MIN_DOOR_M = 0.3;

const DISH_RACK_NAME = "open_dish_rack";
const FRIDGE_INTERIOR_NAME = "open_fridge_interior";
const FRIDGE_DOOR_LINER_NAME = "open_fridge_door_liner";
const DISHWASHER_INTERIOR_NAME = "open_dishwasher_interior";
const DISHWASHER_DOOR_LINER_NAME = "open_dishwasher_door_liner";

/** A box to be merged: its size and its centre, in the fitting's frame. */
interface WirePiece {
  readonly size: THREE.Vector3Tuple;
  readonly centre: THREE.Vector3Tuple;
}

/**
 * A two-tier plate drainer filling a cabinet's inside (`box`, in the frame its boards are built in: x across, y up, z
 * out of the carcass): a plate rack with two rows of pins at about half height, and a shallow bowl-and-cup basket over
 * a drip tray near the bottom.
 */
export function buildDishRack(box: THREE.Box3, kit: Kit): THREE.Group {
  const group = new THREE.Group();
  group.name = DISH_RACK_NAME;
  const heightM = box.max.y - box.min.y;
  const plateRackFloor = box.min.y + heightM * 0.5;
  const basketFloor = box.min.y + heightM * 0.1;
  const plateRack = rackBasket(box, plateRackFloor, 0.11);
  const plateRows = [0.38, 0.62].map((share) =>
    lerp(box.min.z, box.max.z, share),
  );
  for (const z of plateRows) {
    plateRack.push(...pinRow(box, plateRackFloor, z));
  }
  group.add(wireMesh(plateRack, kit.M.steel, "dish_rack_plates"));
  group.add(
    wireMesh(
      rackBasket(box, basketFloor, 0.07),
      kit.M.steel,
      "dish_rack_basket",
    ),
  );
  group.add(
    wireMesh([dripTray(box, basketFloor - 0.02)], kit.M.dark, "dish_rack_tray"),
  );
  return group;
}

/** The machine's inside, in the frame of its body box: steel tub walls, an upper and a lower basket, and a spray arm. */
export function buildDishwasherInterior(
  body: THREE.Box3,
  kit: Kit,
): THREE.Group {
  const group = new THREE.Group();
  group.name = DISHWASHER_INTERIOR_NAME;
  group.add(wireMesh(tubWalls(body), kit.M.steel, "dishwasher_tub"));
  const inner = body.clone().expandByScalar(-0.02);
  const heightM = inner.max.y - inner.min.y;
  const lowerFloor = inner.min.y + heightM * 0.12;
  const upperFloor = inner.min.y + heightM * 0.58;
  const lower = rackBasket(inner, lowerFloor, 0.12);
  for (const share of [0.3, 0.5, 0.7]) {
    lower.push(
      ...pinRow(inner, lowerFloor, lerp(inner.min.z, inner.max.z, share)),
    );
  }
  group.add(wireMesh(lower, kit.M.steel, "dishwasher_lower_rack"));
  group.add(
    wireMesh(
      rackBasket(inner, upperFloor, 0.1),
      kit.M.steel,
      "dishwasher_upper_rack",
    ),
  );
  group.add(wireMesh([sprayArm(inner)], kit.M.dark, "dishwasher_spray_arm"));
  return group;
}

/** The steel inner skin of a dishwasher's door, on the slab's back face, so the dropped door shows the machine's side. */
export function buildDishwasherDoorLiner(
  slab: THREE.Box3,
  kit: Kit,
): THREE.Mesh {
  const inset = 0.03;
  const widthM = slab.max.x - slab.min.x - 2 * inset;
  const heightM = slab.max.y - slab.min.y - 2 * inset;
  const liner = wireMesh(
    [
      {
        size: [widthM, heightM, 0.006],
        centre: [
          (slab.min.x + slab.max.x) / 2,
          (slab.min.y + slab.max.y) / 2,
          slab.min.z - 0.003,
        ],
      },
    ],
    kit.M.steel,
    DISHWASHER_DOOR_LINER_NAME,
  );
  return liner;
}

/** A wire basket: a rim at its floor and top, a grid of floor wires running front to back, and uprights on its four
 *  sides. */
function rackBasket(
  box: THREE.Box3,
  floorY: number,
  heightM: number,
): WirePiece[] {
  const inset = 0.012;
  const minX = box.min.x + inset;
  const maxX = box.max.x - inset;
  const minZ = box.min.z + inset;
  const maxZ = box.max.z - inset;
  const widthM = maxX - minX;
  const depthM = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const pieces: WirePiece[] = [];
  for (const y of [floorY, floorY + heightM]) {
    pieces.push(
      { size: [widthM, WIRE_M, WIRE_M], centre: [cx, y, minZ] },
      { size: [widthM, WIRE_M, WIRE_M], centre: [cx, y, maxZ] },
      { size: [WIRE_M, WIRE_M, depthM], centre: [minX, y, cz] },
      { size: [WIRE_M, WIRE_M, depthM], centre: [maxX, y, cz] },
    );
  }
  for (const x of stepsBetween(minX, maxX, WIRE_PITCH_M)) {
    pieces.push({ size: [WIRE_M, WIRE_M, depthM], centre: [x, floorY, cz] });
    for (const z of [minZ, maxZ]) {
      pieces.push({
        size: [WIRE_M, heightM, WIRE_M],
        centre: [x, floorY + heightM / 2, z],
      });
    }
  }
  for (const z of stepsBetween(minZ, maxZ, WIRE_PITCH_M * 2)) {
    for (const x of [minX, maxX]) {
      pieces.push({
        size: [WIRE_M, heightM, WIRE_M],
        centre: [x, floorY + heightM / 2, z],
      });
    }
  }
  return pieces;
}

/** A row of upright pins across the basket, the plates standing between them. */
function pinRow(box: THREE.Box3, floorY: number, z: number): WirePiece[] {
  const inset = 0.03;
  return stepsBetween(
    box.min.x + inset,
    box.max.x - inset,
    PLATE_PIN_PITCH_M,
  ).map((x) => ({
    size: [WIRE_M, PLATE_PIN_HEIGHT_M, WIRE_M],
    centre: [x, floorY + PLATE_PIN_HEIGHT_M / 2, z],
  }));
}

function dripTray(box: THREE.Box3, y: number): WirePiece {
  const inset = 0.014;
  return {
    size: [
      box.max.x - box.min.x - 2 * inset,
      0.008,
      box.max.z - box.min.z - 2 * inset,
    ],
    centre: [(box.min.x + box.max.x) / 2, y, (box.min.z + box.max.z) / 2],
  };
}

function tubWalls(body: THREE.Box3): WirePiece[] {
  const sheet = 0.006;
  const widthM = body.max.x - body.min.x;
  const heightM = body.max.y - body.min.y;
  const depthM = body.max.z - body.min.z;
  const cx = (body.min.x + body.max.x) / 2;
  const cy = (body.min.y + body.max.y) / 2;
  const cz = (body.min.z + body.max.z) / 2;
  return [
    {
      size: [sheet, heightM, depthM],
      centre: [body.min.x + sheet / 2, cy, cz],
    },
    {
      size: [sheet, heightM, depthM],
      centre: [body.max.x - sheet / 2, cy, cz],
    },
    { size: [widthM, sheet, depthM], centre: [cx, body.min.y + sheet / 2, cz] },
    { size: [widthM, sheet, depthM], centre: [cx, body.max.y - sheet / 2, cz] },
    {
      size: [widthM, heightM, sheet],
      centre: [cx, cy, body.min.z + sheet / 2],
    },
  ];
}

function sprayArm(inner: THREE.Box3): WirePiece {
  const lengthM = (inner.max.x - inner.min.x) * 0.7;
  return {
    size: [lengthM, 0.012, 0.035],
    centre: [
      (inner.min.x + inner.max.x) / 2,
      inner.min.y + 0.03,
      (inner.min.z + inner.max.z) / 2,
    ],
  };
}

function wireMesh(
  pieces: readonly WirePiece[],
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  const geometries = pieces.map(({ size, centre }) =>
    new THREE.BoxGeometry(...size).translate(...centre),
  );
  const merged = mergeGeometries(geometries);
  for (const geometry of geometries) geometry.dispose();
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Evenly pitched positions strictly inside `[from, to]`, at most `pitch` apart. */
function stepsBetween(from: number, to: number, pitch: number): number[] {
  const count = Math.max(1, Math.round((to - from) / pitch));
  const step = (to - from) / count;
  return Array.from({ length: count - 1 }, (_, i) => from + step * (i + 1));
}

function lerp(from: number, to: number, share: number): number {
  return from + (to - from) * share;
}

/**
 * A built-in fridge-freezer filling `zone` (the housing's inside behind its two doors, in the frame its boards are built
 * in), as fitted kitchens build it (ADR 0195 A6): the freezer below `splitY` with frosted drawers, a
 * divider, and the fridge above with glass shelves, two crisper drawers on its floor and a light unit under its roof.
 * Shelves and drawers carry a steel strip on their front edge, the way the appliance's own do.
 */
export function buildFridgeInterior(
  zone: THREE.Box3,
  splitY: number,
  kit: Kit,
): THREE.Group {
  const group = new THREE.Group();
  group.name = FRIDGE_INTERIOR_NAME;
  const cx = (zone.min.x + zone.max.x) / 2;
  const cz = (zone.min.z + zone.max.z) / 2;
  const widthM = zone.max.x - zone.min.x;
  const depthM = zone.max.z - zone.min.z;
  const inner = zone.clone().expandByScalar(-FRIDGE_SHEET_M);
  const freezerRoof = splitY - FRIDGE_DIVIDER_M / 2;
  const fridgeFloor = splitY + FRIDGE_DIVIDER_M / 2;
  const fridge = inner.clone();
  fridge.min.y = fridgeFloor;
  const freezer = inner.clone();
  freezer.max.y = freezerRoof;

  group.add(
    wireMesh(
      [
        ...tubWalls(zone),
        {
          size: [widthM, FRIDGE_DIVIDER_M, depthM],
          centre: [cx, splitY, cz],
        },
        lightUnit(fridge),
      ],
      FRIDGE_LINER,
      "fridge_liner",
    ),
  );
  const shelves = fridgeShelves(fridge);
  group.add(wireMesh(shelves, FRIDGE_GLASS, "fridge_glass_shelves"));
  const drawers = [...crispers(fridge), ...freezerDrawers(freezer)];
  group.add(
    wireMesh(
      drawers.flatMap((drawer) => drawer.bin),
      FRIDGE_FROST,
      "fridge_drawers",
    ),
  );
  group.add(
    wireMesh(
      [
        ...shelves.map((shelf) => frontStrip(shelf)),
        ...drawers.map((drawer) => drawer.trim),
      ],
      kit.M.steel,
      "fridge_trims",
    ),
  );
  return group;
}

/** The appliance's own door on the back of a housing's door, so it swings with it; `null` for a door too short to be
 *  the appliance's (the top flap). The fridge's tall door carries four bins with steel lips; the freezer's is a plain
 *  ribbed panel. */
export function buildFridgeDoorBins(
  slab: THREE.Box3,
  kit: Kit,
): THREE.Group | null {
  const heightM = slab.max.y - slab.min.y;
  if (heightM < DOOR_BIN_MIN_DOOR_M) return null;
  const group = new THREE.Group();
  group.name = FRIDGE_DOOR_LINER_NAME;
  const inset = 0.03;
  const widthM = slab.max.x - slab.min.x - 2 * inset;
  const cx = (slab.min.x + slab.max.x) / 2;
  const panelBack = slab.min.z - FRIDGE_DOOR_PANEL_M;
  const panel: WirePiece = {
    size: [widthM, heightM - 2 * inset, FRIDGE_DOOR_PANEL_M],
    centre: [
      cx,
      (slab.min.y + slab.max.y) / 2,
      slab.min.z - FRIDGE_DOOR_PANEL_M / 2,
    ],
  };
  const isFridgeDoor = heightM > FRIDGE_DOOR_MIN_M;
  const binWidth = widthM - 0.05;
  const binFloors = isFridgeDoor
    ? stepsBetween(
        slab.min.y + inset,
        slab.max.y - inset,
        heightM / (FRIDGE_DOOR_BINS + 1),
      )
    : [];
  const ribs = isFridgeDoor
    ? []
    : stepsBetween(slab.min.y + inset, slab.max.y - inset, FREEZER_RIB_PITCH_M);
  const liner: WirePiece[] = [
    panel,
    ...ribs.map(
      (y): WirePiece => ({
        size: [widthM - 0.04, 0.008, 0.006],
        centre: [cx, y, panelBack - 0.003],
      }),
    ),
    ...binFloors.flatMap((floorY): WirePiece[] => [
      {
        size: [binWidth, FRIDGE_SHEET_M, DOOR_BIN_DEPTH_M],
        centre: [cx, floorY, panelBack - DOOR_BIN_DEPTH_M / 2],
      },
      {
        size: [binWidth, DOOR_BIN_LIP_M, FRIDGE_SHEET_M],
        centre: [cx, floorY + DOOR_BIN_LIP_M / 2, panelBack - DOOR_BIN_DEPTH_M],
      },
    ]),
  ];
  group.add(wireMesh(liner, FRIDGE_LINER, "fridge_door_liner"));
  if (binFloors.length > 0) {
    group.add(
      wireMesh(
        binFloors.map(
          (floorY): WirePiece => ({
            size: [binWidth, 0.012, 0.004],
            centre: [
              cx,
              floorY + DOOR_BIN_LIP_M - 0.006,
              panelBack - DOOR_BIN_DEPTH_M - 0.004,
            ],
          }),
        ),
        kit.M.steel,
        "fridge_door_bin_trims",
      ),
    );
  }
  return group;
}

/** The light and control unit under the fridge's roof, at the front. */
function lightUnit(fridge: THREE.Box3): WirePiece {
  return {
    size: [fridge.max.x - fridge.min.x, 0.05, 0.12],
    centre: [
      (fridge.min.x + fridge.max.x) / 2,
      fridge.max.y - 0.025,
      fridge.max.z - 0.06 - SHELF_FRONT_CLEARANCE_M,
    ],
  };
}

/** Glass shelves from the crispers' lid up to under the light unit, about 300 mm apart, short of the front. */
function fridgeShelves(fridge: THREE.Box3): WirePiece[] {
  const cx = (fridge.min.x + fridge.max.x) / 2;
  const depthM = fridge.max.z - fridge.min.z - SHELF_FRONT_CLEARANCE_M;
  const z = fridge.min.z + depthM / 2;
  const lidY = fridge.min.y + CRISPER_HEIGHT_M + 0.01;
  const shelfY = [
    lidY,
    ...stepsBetween(lidY, fridge.max.y - 0.06, FRIDGE_SHELF_PITCH_M),
  ];
  return shelfY.map((y) => ({
    size: [fridge.max.x - fridge.min.x, 0.006, depthM],
    centre: [cx, y, z],
  }));
}

/** A thin steel strip along a shelf's front edge. */
function frontStrip(shelf: WirePiece): WirePiece {
  const [width, , depth] = shelf.size;
  const [x, y, z] = shelf.centre;
  return { size: [width, 0.014, 0.006], centre: [x, y, z + depth / 2] };
}

interface Drawer {
  readonly bin: WirePiece[];
  readonly trim: WirePiece;
}

/** Two crisper drawers side by side on the fridge's floor. */
function crispers(fridge: THREE.Box3): Drawer[] {
  const gap = 0.01;
  const halfWidth = (fridge.max.x - fridge.min.x - gap) / 2;
  return [fridge.min.x + halfWidth / 2, fridge.max.x - halfWidth / 2].map((x) =>
    drawerAt({
      centreX: x,
      widthM: halfWidth,
      floorY: fridge.min.y,
      heightM: CRISPER_HEIGHT_M,
      backZ: fridge.min.z,
      frontZ: fridge.max.z - SHELF_FRONT_CLEARANCE_M,
    }),
  );
}

/** Freezer drawers stacked from the freezer's floor to the divider, each about 200 mm deep. */
function freezerDrawers(freezer: THREE.Box3): Drawer[] {
  const heightM = freezer.max.y - freezer.min.y;
  const count = Math.max(1, Math.floor(heightM / FREEZER_DRAWER_PITCH_M));
  const pitch = heightM / count;
  return Array.from({ length: count }, (_, index) =>
    drawerAt({
      centreX: (freezer.min.x + freezer.max.x) / 2,
      widthM: freezer.max.x - freezer.min.x,
      floorY: freezer.min.y + pitch * index,
      heightM: pitch - 0.02,
      backZ: freezer.min.z,
      frontZ: freezer.max.z - 0.02,
    }),
  );
}

function drawerAt(bin: Parameters<typeof openBin>[0]): Drawer {
  return {
    bin: openBin(bin),
    trim: {
      size: [bin.widthM - 0.02, 0.016, 0.006],
      centre: [
        bin.centreX,
        bin.floorY + bin.heightM - 0.01,
        bin.frontZ + 0.003,
      ],
    },
  };
}

/** A drawer open at the top: floor, front, back and two sides. */
function openBin(bin: {
  readonly centreX: number;
  readonly widthM: number;
  readonly floorY: number;
  readonly heightM: number;
  readonly backZ: number;
  readonly frontZ: number;
}): WirePiece[] {
  const depthM = bin.frontZ - bin.backZ;
  const cz = (bin.backZ + bin.frontZ) / 2;
  const cy = bin.floorY + bin.heightM / 2;
  const sheet = FRIDGE_SHEET_M;
  return [
    {
      size: [bin.widthM, sheet, depthM],
      centre: [bin.centreX, bin.floorY + sheet / 2, cz],
    },
    {
      size: [bin.widthM, bin.heightM, sheet],
      centre: [bin.centreX, cy, bin.frontZ - sheet / 2],
    },
    {
      size: [bin.widthM, bin.heightM, sheet],
      centre: [bin.centreX, cy, bin.backZ + sheet / 2],
    },
    {
      size: [sheet, bin.heightM, depthM],
      centre: [bin.centreX - bin.widthM / 2 + sheet / 2, cy, cz],
    },
    {
      size: [sheet, bin.heightM, depthM],
      centre: [bin.centreX + bin.widthM / 2 - sheet / 2, cy, cz],
    },
  ];
}
