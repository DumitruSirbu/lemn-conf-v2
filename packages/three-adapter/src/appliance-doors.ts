// The oven's and the microwave's doors in the open-fronts view (`front-opener.ts`). Their builders draw each appliance
// as a solid cavity behind a one-piece front, so while the body is open the front and the solid cavity are hidden, and
// in their place stand a door the opener can move and the hollow inside it opens onto (ADR 0195 A7):
// - an oven's door drops on its bottom edge under a fixed control strip, onto an enamel cavity with two wire racks, the
//   fan on its back wall and a lamp;
// - a microwave's door swings on its left edge, its control panel staying fixed on the right, onto a steel cavity with
//   a glass turntable and a lamp.
// A view only: nothing here is in the catalogue or priced, and closing puts the built appliance back exactly.
import * as THREE from "three";

import { SHARED_GEOMETRY_KEY } from "./fold-up-front.js";
import { markFrontOpening } from "./front-opening-kind.js";
import type { KitMaterials } from "./kitchen-parts.js";
import { isMesh } from "./three-guards.js";

const OVEN_GROUP_NAME = "oven";
const MICROWAVE_GROUP_NAME = "microwave";
const APPLIANCE_DOOR_NAME = "open_appliance_door";
const APPLIANCE_INSIDE_NAME = "open_appliance_inside";
/** On a front the opener moves but draws no cabinet hardware for: an appliance hangs its own door. */
export const APPLIANCE_DOOR_KEY = "isApplianceDoor";

/** The oven's control strip over its door, and the microwave's control panel beside its own. */
const OVEN_CONTROL_STRIP_M = 0.1;
const MICROWAVE_PANEL_M = 0.135;
const WALL_M = 0.008;
const RACK_WIRE_M = 0.004;
const RACK_WIRE_PITCH_M = 0.03;
const FAN_RADIUS_M = 0.09;
const LAMP_RADIUS_M = 0.012;
const TURNTABLE_RADIUS_M = 0.14;
const SEGMENTS = 24;

const LAMP = new THREE.MeshBasicMaterial({ color: "#ffc46b" });
const TURNTABLE_GLASS = new THREE.MeshPhysicalMaterial({
  color: "#cfd8dc",
  roughness: 0.05,
  transparent: true,
  opacity: 0.55,
});

export interface OpenedAppliances {
  readonly hidden: readonly THREE.Object3D[];
  readonly added: readonly THREE.Object3D[];
}

export function hasAppliances(body: THREE.Object3D): boolean {
  return (
    body.getObjectByName(OVEN_GROUP_NAME) !== undefined ||
    body.getObjectByName(MICROWAVE_GROUP_NAME) !== undefined
  );
}

/** Opens every oven and microwave in `body`; the doors it adds are tagged fronts the opener finds and moves. */
export function openAppliances(
  body: THREE.Object3D,
  materials: KitMaterials,
): OpenedAppliances {
  const hidden: THREE.Object3D[] = [];
  const added: THREE.Object3D[] = [];
  const appliances: THREE.Object3D[] = [];
  body.traverse((node) => {
    if (node.name === OVEN_GROUP_NAME || node.name === MICROWAVE_GROUP_NAME) {
      appliances.push(node);
    }
  });
  for (const appliance of appliances) {
    if (!appliance.visible) continue;
    const opened =
      appliance.name === OVEN_GROUP_NAME
        ? openOven(appliance, materials)
        : openMicrowave(appliance, materials);
    if (!opened) continue;
    hidden.push(...opened.hidden);
    added.push(...opened.added);
  }
  for (const node of hidden) node.visible = false;
  return { hidden, added };
}

/** Puts the built appliances back: their own parts shown, the door and the inside removed and freed. */
export function closeAppliances(opened: OpenedAppliances): void {
  for (const node of opened.added) {
    node.removeFromParent();
    node.traverse((part) => {
      if (isMesh(part) && part.userData[SHARED_GEOMETRY_KEY] !== true) {
        part.geometry.dispose();
      }
    });
  }
  for (const node of opened.hidden) node.visible = true;
}

interface Parts {
  readonly cavity: THREE.Mesh;
  readonly front: THREE.Mesh;
  readonly glass: THREE.Mesh | undefined;
  readonly handle: THREE.Object3D | undefined;
  readonly frontBox: THREE.Box3;
  readonly cavityBox: THREE.Box3;
}

function partsOf(
  appliance: THREE.Object3D,
  names: { cavity: string; front: string; glass: string },
): Parts | undefined {
  const cavity = appliance.getObjectByName(names.cavity);
  const front = appliance.getObjectByName(names.front);
  if (!cavity || !isMesh(cavity) || !front || !isMesh(front)) return undefined;
  const glass = appliance.getObjectByName(names.glass);
  return {
    cavity,
    front,
    glass: glass && isMesh(glass) ? glass : undefined,
    handle: appliance.children.find((child) => child.name === "handle"),
    frontBox: localBoxOf(front),
    cavityBox: localBoxOf(cavity),
  };
}

function openOven(
  oven: THREE.Object3D,
  materials: KitMaterials,
): OpenedAppliances | undefined {
  const parts = partsOf(oven, {
    cavity: "oven_cavity",
    front: "oven_front",
    glass: "oven_glass",
  });
  if (!parts) return undefined;
  const { frontBox, cavityBox } = parts;
  const doorTop = frontBox.max.y - OVEN_CONTROL_STRIP_M;
  const door = applianceDoor("drop");
  const doorBox = frontBox.clone();
  doorBox.max.y = doorTop;
  door.add(slabMesh(doorBox, materials.steel, "oven_door_slab"));
  door.add(...clonesOf([parts.glass, parts.handle]));
  door.add(innerGlass(doorBox, materials.glassDark));

  const inside = new THREE.Group();
  inside.name = APPLIANCE_INSIDE_NAME;
  const strip = frontBox.clone();
  strip.min.y = doorTop;
  inside.add(slabMesh(strip, materials.steel, "oven_control_strip"));
  const room = cavityBox.clone();
  room.max.y = Math.min(room.max.y, doorTop - WALL_M);
  room.max.z = frontBox.min.z;
  inside.add(hollowWalls(room, materials.dark, "oven_enamel"));
  const height = room.max.y - room.min.y;
  for (const share of [0.3, 0.62]) {
    inside.add(wireRack(room, room.min.y + height * share, materials.steel));
  }
  inside.add(fanCover(room, materials));
  inside.add(lamp(room.max.x - 0.04, room.max.y - 0.04, room.min.z + 0.03));

  oven.add(door, inside);
  return {
    hidden: [parts.cavity, parts.front, parts.glass, parts.handle].filter(
      (node): node is THREE.Object3D => node !== undefined,
    ),
    added: [door, inside],
  };
}

function openMicrowave(
  microwave: THREE.Object3D,
  materials: KitMaterials,
): OpenedAppliances | undefined {
  const parts = partsOf(microwave, {
    cavity: "mw_cavity",
    front: "mw_front",
    glass: "mw_glass",
  });
  if (!parts) return undefined;
  const { frontBox, cavityBox } = parts;
  const doorRight = frontBox.max.x - MICROWAVE_PANEL_M;
  const door = applianceDoor("hinge-left");
  const doorBox = frontBox.clone();
  doorBox.max.x = doorRight;
  door.add(slabMesh(doorBox, materials.steel, "mw_door_slab"));
  door.add(...clonesOf([parts.glass, parts.handle]));
  door.add(innerGlass(doorBox, materials.glassDark));

  const inside = new THREE.Group();
  inside.name = APPLIANCE_INSIDE_NAME;
  const panel = frontBox.clone();
  panel.min.x = doorRight;
  inside.add(slabMesh(panel, materials.steel, "mw_control_fascia"));
  const room = cavityBox.clone();
  room.max.x = Math.min(room.max.x, doorRight - WALL_M);
  room.max.z = frontBox.min.z;
  inside.add(hollowWalls(room, materials.steelIn, "mw_cavity_walls"));
  inside.add(turntable(room));
  inside.add(lamp(room.max.x - 0.03, room.max.y - 0.05, room.min.z + 0.05));

  microwave.add(door, inside);
  return {
    hidden: [parts.cavity, parts.front, parts.glass, parts.handle].filter(
      (node): node is THREE.Object3D => node !== undefined,
    ),
    added: [door, inside],
  };
}

function applianceDoor(kind: "drop" | "hinge-left"): THREE.Group {
  const door = new THREE.Group();
  door.name = APPLIANCE_DOOR_NAME;
  door.userData[APPLIANCE_DOOR_KEY] = true;
  return markFrontOpening(door, kind);
}

/** The built glass and bar, cloned onto the door so they move with it; their geometry stays the scene's. */
function clonesOf(
  parts: readonly (THREE.Object3D | undefined)[],
): THREE.Object3D[] {
  return parts
    .filter((part): part is THREE.Object3D => part !== undefined)
    .map((part) => {
      const copy = part.clone();
      copy.visible = true;
      copy.traverse((node) => {
        node.userData[SHARED_GEOMETRY_KEY] = true;
      });
      return copy;
    });
}

/** The door's inner glass, on its back face: what an opened door shows the room. */
function innerGlass(door: THREE.Box3, material: THREE.Material): THREE.Mesh {
  const inset = 0.04;
  const glass = new THREE.Box3(
    new THREE.Vector3(
      door.min.x + inset,
      door.min.y + inset,
      door.min.z - 0.004,
    ),
    new THREE.Vector3(door.max.x - inset, door.max.y - inset, door.min.z),
  );
  return slabMesh(glass, material, "appliance_door_inner_glass");
}

function slabMesh(
  box: THREE.Box3,
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  const size = box.getSize(new THREE.Vector3());
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(size.x, size.y, size.z),
    material,
  );
  mesh.name = name;
  box.getCenter(mesh.position);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Five walls of a box open at its front (+z). */
function hollowWalls(
  room: THREE.Box3,
  material: THREE.Material,
  name: string,
): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  const { min, max } = room;
  const wall = (from: THREE.Vector3Tuple, to: THREE.Vector3Tuple) =>
    group.add(
      slabMesh(
        new THREE.Box3(new THREE.Vector3(...from), new THREE.Vector3(...to)),
        material,
        `${name}_wall`,
      ),
    );
  wall([min.x, min.y, min.z], [min.x + WALL_M, max.y, max.z]);
  wall([max.x - WALL_M, min.y, min.z], [max.x, max.y, max.z]);
  wall([min.x, min.y, min.z], [max.x, min.y + WALL_M, max.z]);
  wall([min.x, max.y - WALL_M, min.z], [max.x, max.y, max.z]);
  wall([min.x, min.y, min.z], [max.x, max.y, min.z + WALL_M]);
  return group;
}

/** A wire shelf across the cavity: a rim and wires running front to back. */
function wireRack(
  room: THREE.Box3,
  y: number,
  material: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "oven_rack";
  const inset = WALL_M + 0.004;
  const minX = room.min.x + inset;
  const maxX = room.max.x - inset;
  const minZ = room.min.z + inset;
  const maxZ = room.max.z - 0.01;
  const wire = (from: THREE.Vector3Tuple, to: THREE.Vector3Tuple) =>
    group.add(
      slabMesh(
        new THREE.Box3(new THREE.Vector3(...from), new THREE.Vector3(...to)),
        material,
        "oven_rack_wire",
      ),
    );
  const half = RACK_WIRE_M / 2;
  wire([minX, y - half, maxZ - RACK_WIRE_M], [maxX, y + half, maxZ]);
  wire([minX, y - half, minZ], [maxX, y + half, minZ + RACK_WIRE_M]);
  const count = Math.max(2, Math.round((maxX - minX) / RACK_WIRE_PITCH_M));
  for (let index = 0; index <= count; index += 1) {
    const x = minX + ((maxX - minX) * index) / count;
    wire([x - half, y - half, minZ], [x + half, y + half, maxZ]);
  }
  return group;
}

/** The fan's round cover on the cavity's back wall: a steel ring round a dark grille. */
function fanCover(room: THREE.Box3, materials: KitMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = "oven_fan";
  const centre = room.getCenter(new THREE.Vector3());
  centre.z = room.min.z + WALL_M;
  const disc = (radius: number, depth: number, material: THREE.Material) => {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius, depth, SEGMENTS),
      material,
    );
    mesh.rotation.x = Math.PI / 2;
    mesh.position.copy(centre).setZ(centre.z + depth / 2);
    mesh.name = "oven_fan_part";
    group.add(mesh);
  };
  disc(FAN_RADIUS_M, 0.006, materials.steel);
  disc(FAN_RADIUS_M * 0.75, 0.01, materials.steelDeep);
  return group;
}

function lamp(x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(LAMP_RADIUS_M, 12, 8),
    LAMP,
  );
  mesh.name = "appliance_lamp";
  mesh.position.set(x, y, z);
  return mesh;
}

/** The glass plate on the microwave's floor. */
function turntable(room: THREE.Box3): THREE.Mesh {
  const radius = Math.min(
    TURNTABLE_RADIUS_M,
    (room.max.z - room.min.z) / 2 - 0.02,
    (room.max.x - room.min.x) / 2 - 0.02,
  );
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, 0.008, SEGMENTS * 2),
    TURNTABLE_GLASS,
  );
  mesh.name = "mw_turntable";
  const centre = room.getCenter(new THREE.Vector3());
  mesh.position.set(centre.x, room.min.y + WALL_M + 0.015, centre.z);
  return mesh;
}

/** A built part's box in its parent's frame: its geometry's box, scaled and moved as it stands (never turned). */
function localBoxOf(mesh: THREE.Mesh): THREE.Box3 {
  const geometry = mesh.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = (geometry.boundingBox ?? new THREE.Box3()).clone();
  box.min.multiply(mesh.scale);
  box.max.multiply(mesh.scale);
  return box.translate(mesh.position);
}
