// Counterexamples to the selection's corner marks, sought where an implementation that passes the pinned examples could
// still stand a mark in the wrong place: on a real record (not a hand-made frame), on the right face, and at the ends of
// the leg rule's range. The invariant (M16 plan §3.2): four amber L's outside the front rectangle of the record's
// frame, one colour for every finish, nothing on the body; a selected opening is dashed in its own rhythm and unmarked.
//
// What is not decidable without a GPU is in `apps/web/tests/e2e/selection-marks.adversarial.desktop.e2e.spec.ts`.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { fc, test as fcTest } from "@fast-check/vitest";
import {
  derivePlacementRecords,
  freeColourFinish,
  getWallTransform,
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
  PALETTE_ENTRIES,
  paletteFinish,
  toMetres,
  type Design,
  type Finish,
  type PlacementRecord,
  type VoidRecord,
} from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import { applyCornerDirection } from "../src/corner-direction.js";
import { syncSolidBodies } from "../src/scene-sync.js";
import { applyCutaway } from "../src/cutaway.js";
import { createPickingRaycaster, pick } from "../src/picking.js";
import { buildPreviewOutline } from "../src/preview-outline.js";
import {
  buildSelectionOutline,
  cornerMarkLegM,
  SELECTION_HIGHLIGHT_COLOR,
  SELECTION_LINE_WIDTH_PX,
  SELECTION_MARK_LEG_CEILING_FRACTION,
  SELECTION_MARK_LEG_MAX_M,
  SELECTION_MARK_LEG_MIN_M,
  SELECTION_MARK_OFFSET_M,
  type SelectionOutline,
} from "../src/selection-outline.js";
import { buildVoidMesh } from "../src/void-mesh.js";
import { wallOf } from "../src/wall-tag.js";
import { installHeadlessDocument } from "./support/headless-canvas.js";
import { required } from "./support/required.js";
import { selectionOfPlacement } from "./support/selection-frames.js";
import {
  mountedById,
  showDesign,
  stageFor,
  uShell,
  worldBox,
  type Stage,
} from "./support/u-scene.js";

beforeAll(() => {
  installHeadlessDocument();
});

/** `LineSegmentsGeometry` stores float32 positions. */
const FLOAT32_TOLERANCE_M = 1e-5;

/** What a drawn body may stand beyond (or short of) its frame's front plane: a handle, a proud front, the worktop's
 *  front overhang (`FRAME_TO_DRAWN_BODY_GAP_M` in the shared support, 80 mm, is the loosest of those). */
const FRONT_PLANE_TO_DRAWN_FRONT_M = 0.1;

/** A body is far enough along its wall for its marks to be told from its neighbours', in metres. */
const SAME_BODY_ALONG_M = 0.08;

type Segment = readonly [THREE.Vector3, THREE.Vector3];

function worldSegments(
  outline: SelectionOutline,
  room: THREE.Object3D,
): Segment[] {
  room.add(outline.group);
  room.updateMatrixWorld(true);
  const starts = outline.line.geometry.getAttribute("instanceStart");
  const ends = outline.line.geometry.getAttribute("instanceEnd");
  return Array.from({ length: starts.count }, (_, index) => [
    new THREE.Vector3()
      .fromBufferAttribute(starts, index)
      .applyMatrix4(outline.line.matrixWorld),
    new THREE.Vector3()
      .fromBufferAttribute(ends, index)
      .applyMatrix4(outline.line.matrixWorld),
  ]);
}

function localSegments(outline: SelectionOutline): Segment[] {
  const starts = outline.line.geometry.getAttribute("instanceStart");
  const ends = outline.line.geometry.getAttribute("instanceEnd");
  return Array.from({ length: starts.count }, (_, index) => [
    new THREE.Vector3().fromBufferAttribute(starts, index),
    new THREE.Vector3().fromBufferAttribute(ends, index),
  ]);
}

// ---------------------------------------------------------------------------------------------------------------
// The front, not a face: real records, real wall axes, the mounted body beside them.
// ---------------------------------------------------------------------------------------------------------------

/** The coordinate of `point` out from `wall`'s plane, along the wall's own front normal. */
function outOfWallOf(
  point: THREE.Vector3,
  wall: PlacementRecord["wall"],
  roomWidthM: number,
): number {
  const { origin, frontNormal } = getWallTransform(wall, roomWidthM);
  return (
    (point.x - origin.x) * frontNormal.x +
    (point.y - origin.y) * frontNormal.y +
    (point.z - origin.z) * frontNormal.z
  );
}

function alongWallOf(
  point: THREE.Vector3,
  wall: PlacementRecord["wall"],
  roomWidthM: number,
): number {
  const { origin, tangent } = getWallTransform(wall, roomWidthM);
  return (
    (point.x - origin.x) * tangent.x +
    (point.y - origin.y) * tangent.y +
    (point.z - origin.z) * tangent.z
  );
}

function cornersOf(box: THREE.Box3): THREE.Vector3[] {
  return [box.min.x, box.max.x].flatMap((x) =>
    [box.min.y, box.max.y].flatMap((y) =>
      [box.min.z, box.max.z].map((z) => new THREE.Vector3(x, y, z)),
    ),
  );
}

interface DesignUnderTest {
  readonly name: string;
  readonly design: Design;
  readonly stage: Stage;
  readonly records: readonly PlacementRecord[];
}

function mountedDesign(name: string, design: Design): DesignUnderTest {
  const stage = stageFor(design.room);
  const records = showDesign(stage, design);
  return { name, design, stage, records };
}

const SCENES: readonly (() => DesignUnderTest)[] = [
  () => mountedDesign("the seeded L", KITCHEN_L_DESIGN),
  () =>
    mountedDesign(
      "a U 4500 x 3000 x 3600",
      uShell({ widthMm: 4500, depthMm: 3000, wallCMm: 3600, heightMm: 2600 }),
    ),
  () =>
    mountedDesign(
      "a U with wall C longer than B",
      uShell({ widthMm: 3001, depthMm: 1000, wallCMm: 6000, heightMm: 2600 }),
    ),
  () =>
    mountedDesign(
      "a U with wall B longer than C",
      uShell({ widthMm: 3001, depthMm: 6000, wallCMm: 1000, heightMm: 2600 }),
    ),
];

describe("the marks stand on the room-facing front of every real record", () => {
  it.each(SCENES.map((make) => [make().name, make] as const))(
    "%s: every record's marks lie on its front plane, over its drawn body's front, at its own along-wall extent",
    (_name, make) => {
      const scene = make();
      const roomWidthM = toMetres(scene.design.room.widthMm);
      expect(scene.records.length).toBeGreaterThan(0);

      for (const record of scene.records) {
        const outline = buildSelectionOutline(
          selectionOfPlacement(scene.records, record.id),
        );
        const room = new THREE.Group();
        const marks = worldSegments(outline, room);
        const body = worldBox(
          mountedById({ design: scene.design, stage: scene.stage }, record.id),
        );
        const bodyDepths = cornersOf(body).map((corner) =>
          outOfWallOf(corner, record.wall, roomWidthM),
        );
        const bodyFront = Math.max(...bodyDepths);
        const bodyBack = Math.min(...bodyDepths);
        const bodyAlong = cornersOf(body).map((corner) =>
          alongWallOf(corner, record.wall, roomWidthM),
        );
        const label = `${scene.name}, ${record.id} (${record.wall})`;

        for (const point of marks.flatMap((segment) => segment)) {
          const outOfWall = outOfWallOf(point, record.wall, roomWidthM);
          // The frame's own front plane (§3.1), and the face of the drawn body that looks into the room.
          expect(outOfWall, `${label}: out of the wall`).toBeCloseTo(
            record.frame.d,
            4,
          );
          expect(
            Math.abs(outOfWall - bodyFront),
            `${label}: the marks' plane against the drawn body's front`,
          ).toBeLessThanOrEqual(FRONT_PLANE_TO_DRAWN_FRONT_M);
          expect(
            outOfWall,
            `${label}: nearer the front than the back`,
          ).toBeGreaterThan((bodyFront + bodyBack) / 2);
        }
        // The four corners stand about the body's own carcass in the along-wall axis, not mirrored to another run.
        const marksAlong = marks
          .flatMap((segment) => segment)
          .map((point) => alongWallOf(point, record.wall, roomWidthM));
        const marksCentre =
          (Math.min(...marksAlong) + Math.max(...marksAlong)) / 2;
        const bodyCentre =
          (Math.min(...bodyAlong) + Math.max(...bodyAlong)) / 2;
        expect(
          Math.abs(marksCentre - bodyCentre),
          `${label}: along-wall centre of marks against the drawn body`,
        ).toBeLessThanOrEqual(SAME_BODY_ALONG_M);
      }
    },
  );
});

describe("the marks of a record on the U's right-hand side carry the record's own wall", () => {
  it("tags every selection group with the wall its mounted body is tagged with", () => {
    for (const make of SCENES) {
      const scene = make();
      for (const record of scene.records) {
        const body = mountedById(
          { design: scene.design, stage: scene.stage },
          record.id,
        );
        const group = buildSelectionOutline(
          selectionOfPlacement(scene.records, record.id),
        ).group;

        expect(wallOf(group), `${scene.name}, ${record.id}`).toBe(wallOf(body));
      }
    }
  });

  it("hides exactly the marks of the cut wall's records and shows the others', in a U", () => {
    const scene = mountedDesign(
      "U",
      uShell({ widthMm: 4500, depthMm: 3000, wallCMm: 3600, heightMm: 2600 }),
    );
    const room = new THREE.Group();
    const voids = new THREE.Group();
    room.add(scene.stage.solidsRoot, voids);
    const groups = scene.records.map((record) => {
      const { group } = buildSelectionOutline(
        selectionOfPlacement(scene.records, record.id),
      );
      room.add(group);
      return { record, group };
    });

    for (const cut of [["A"], ["B"], ["C"], ["A", "C"], []] as const) {
      applyCutaway(scene.stage.solidsRoot, voids, cut);
      for (const { record, group } of groups)
        expect(
          group.visible,
          `cut ${cut.join("+") || "nothing"}: ${record.id} on ${record.wall}`,
        ).toBe(!(cut as readonly string[]).includes(record.wall));
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The shape, swept over every frame: no mark inside the rectangle or across a midline, in any pose.
// ---------------------------------------------------------------------------------------------------------------

const anyFrame = fc.record({
  x: fc.double({ min: -6, max: 6, noNaN: true }),
  z: fc.double({ min: -6, max: 6, noNaN: true }),
  ry: fc.double({ min: -Math.PI, max: Math.PI, noNaN: true }),
  y0: fc.double({ min: 0, max: 2.6, noNaN: true }),
  w: fc.double({ min: 0.05, max: 3, noNaN: true }),
  h: fc.double({ min: 0.05, max: 3, noNaN: true }),
  d: fc.double({ min: 0.1, max: 0.9, noNaN: true }),
});

describe("the legs, over every size a frame can have", () => {
  fcTest.prop([anyFrame], { numRuns: 400 })(
    "no part of any leg is inside the rectangle or crosses a midline, and the two legs along an edge never meet",
    (frame) => {
      const { line } = buildSelectionOutline({
        kind: "placement",
        frame,
        wall: "A",
      });
      const segments = localSegments({ line } as SelectionOutline);

      expect(segments).toHaveLength(8);
      for (const [from, to] of segments) {
        for (const point of [from, to]) {
          expect(Math.abs(point.x)).toBeGreaterThanOrEqual(
            frame.w / 2 +
              SELECTION_MARK_OFFSET_M -
              FLOAT32_TOLERANCE_M -
              SELECTION_MARK_LEG_MAX_M,
          );
        }
        // A horizontal leg sits at the offset outside the top or bottom edge; a vertical leg outside a side edge.
        const isHorizontal = Math.abs(from.y - to.y) < FLOAT32_TOLERANCE_M;
        const lineCoordinate = isHorizontal
          ? Math.abs(from.y)
          : Math.abs(from.x);
        const half = isHorizontal ? frame.h / 2 : frame.w / 2;
        expect(lineCoordinate).toBeCloseTo(half + SELECTION_MARK_OFFSET_M, 4);
        // Along its edge a leg stays on its own side of the midline.
        const along = isHorizontal ? [from.x, to.x] : [from.y, to.y];
        expect(Math.sign(along[0] ?? 0)).toBe(Math.sign(along[1] ?? 0));
      }
      // The two legs along one edge are separated: their nearest ends are further apart than the line is wide
      // is a pixel claim, in metres it is the gap the ceiling keeps open.
      const leg = cornerMarkLegM(frame);
      expect(2 * leg).toBeLessThan(Math.min(frame.w, frame.h));
    },
  );

  fcTest.prop([anyFrame], { numRuns: 400 })(
    "the marks' vertices are the preview box's front vertices moved out by the offset, on the same plane, in any pose",
    (frame) => {
      const room = new THREE.Group();
      const marks = worldSegments(
        buildSelectionOutline({ kind: "placement", frame, wall: "A" }),
        room,
      );
      const previewGroup = buildPreviewOutline([{ frame }]).group;
      room.add(previewGroup);
      room.updateMatrixWorld(true);
      const box = required(previewGroup.children[0], "the preview box");
      const boxVertices = [-1, 1].flatMap((sx) =>
        [-1, 1].flatMap((sy) =>
          [-1, 1].map((sz) =>
            new THREE.Vector3(
              (sx * frame.w) / 2,
              (sy * frame.h) / 2,
              (sz * frame.d) / 2,
            ).applyMatrix4(box.matrixWorld),
          ),
        ),
      );
      const frontNormal = new THREE.Vector3(0, 0, 1).transformDirection(
        box.matrixWorld,
      );
      const cornerVertices = marks.map(([from]) => from);

      for (const vertex of cornerVertices) {
        const nearest = boxVertices
          .map((corner) => ({ corner, distance: corner.distanceTo(vertex) }))
          .sort((first, second) => first.distance - second.distance)[0];
        const found = required(nearest, "a nearest preview vertex");
        // The nearest box vertex is the front one: the mark stands in the front plane, the offset away diagonally.
        expect(found.distance).toBeCloseTo(
          Math.SQRT2 * SELECTION_MARK_OFFSET_M,
          4,
        );
        expect(vertex.clone().sub(found.corner).dot(frontNormal)).toBeCloseTo(
          0,
          4,
        );
        expect(
          found.corner.clone().sub(box.position).dot(frontNormal),
        ).toBeGreaterThan(0);
      }
    },
  );

  fcTest.prop(
    [
      fc.double({ min: 0.01, max: 3, noNaN: true }),
      fc.double({ min: 0.01, max: 3, noNaN: true }),
    ],
    { numRuns: 500 },
  )(
    "the leg is within its clamp, never beyond the ceiling, and does not shrink as the body grows",
    (w, h) => {
      const leg = cornerMarkLegM({ w, h });
      const shorter = Math.min(w, h);

      expect(leg).toBeGreaterThan(0);
      expect(leg).toBeLessThanOrEqual(SELECTION_MARK_LEG_MAX_M);
      expect(leg).toBeLessThanOrEqual(
        SELECTION_MARK_LEG_CEILING_FRACTION * shorter + 1e-12,
      );
      if (
        shorter * SELECTION_MARK_LEG_CEILING_FRACTION >=
        SELECTION_MARK_LEG_MIN_M
      )
        expect(leg).toBeGreaterThanOrEqual(SELECTION_MARK_LEG_MIN_M);
      expect(
        cornerMarkLegM({ w: w + 0.01, h: h + 0.01 }),
      ).toBeGreaterThanOrEqual(leg - 1e-12);
    },
  );

  it("is continuous across the clamp's transitions: the minimum, the maximum and the ceiling", () => {
    const minimumReached = SELECTION_MARK_LEG_MIN_M / 0.11;
    const maximumReached = SELECTION_MARK_LEG_MAX_M / 0.11;
    const ceilingMeetsMinimum =
      SELECTION_MARK_LEG_MIN_M / SELECTION_MARK_LEG_CEILING_FRACTION;
    const step = 1e-6;

    for (const side of [minimumReached, maximumReached, ceilingMeetsMinimum]) {
      const below = cornerMarkLegM({ w: side - step, h: 5 });
      const above = cornerMarkLegM({ w: side + step, h: 5 });
      expect(Math.abs(above - below)).toBeLessThan(1e-4);
    }
  });

  it("reads the shorter side, whichever of w and h that is", () => {
    // Written out by hand from the rule, 0.11 of the shorter side within [0.03, 0.08]: each pair's longer side would
    // give another leg, so a leg read from the longer side is not the number named here.
    for (const [w, h, expectedLeg] of [
      [0.2, 0.8, 0.03],
      [0.8, 0.2, 0.03],
      [0.45, 0.5, 0.0495],
      [0.5, 0.45, 0.0495],
      [0.6, 3, 0.066],
      [3, 0.6, 0.066],
    ] as const) {
      expect(cornerMarkLegM({ w, h })).toBeCloseTo(expectedLeg, 12);
      expect(cornerMarkLegM({ w, h })).toBe(cornerMarkLegM({ w: h, h: w }));
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// One colour, and the colour of nothing else.
// ---------------------------------------------------------------------------------------------------------------

function sourceFilesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (entry === "node_modules" || entry === "dist" || entry === ".next")
      return [];
    if (statSync(path).isDirectory()) return sourceFilesUnder(path);
    return /\.(ts|tsx|css)$/.test(entry) ? [path] : [];
  });
}

/** Code without its comments: a stale sentence is a documentation defect, and a literal is a behaviour. */
function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const REPOSITORY_ROOT = resolve(import.meta.dirname, "../../..");
const PRODUCTION_SOURCE_ROOTS = [
  "packages/three-adapter/src",
  "packages/configurator-domain/src",
  "apps/web/src",
].map((root) => join(REPOSITORY_ROOT, root));

describe("one colour for every finish: nothing in production source chooses it from the body", () => {
  it.each([
    ["selectionColourFor", /selectionColourFor/],
    ["a dark-front threshold", /DARK_FRONT_LUMINANCE/],
    ["the lighter amber of the rejected rule", /fcd34d/i],
    ["the red outline's constant", /ff2d2d/i],
    ["the removed occluded-ghost opacity", /OCCLUDED_OUTLINE/],
    ["the removed casing width", /SELECTION_OUTLINE_CASING_WIDTH_PX/],
  ])("has no %s anywhere in the production source", (_name, pattern) => {
    const hits = PRODUCTION_SOURCE_ROOTS.flatMap(sourceFilesUnder).filter(
      (file) => pattern.test(withoutComments(readFileSync(file, "utf8"))),
    );

    expect(hits.map((file) => relative(REPOSITORY_ROOT, file))).toEqual([]);
  });

  it("reads no finish, material or palette in the module that draws the selection", () => {
    const source = readFileSync(
      join(REPOSITORY_ROOT, "packages/three-adapter/src/selection-outline.ts"),
      "utf8",
    );

    expect(source).not.toMatch(/from "\.\/finishes/);
    expect(source).not.toMatch(/KitMaterials|finishOf|\.finish\b|luminance/i);
  });

  fcTest.prop(
    [
      fc.constantFrom<"placement" | "void">("placement", "void"),
      fc.constantFrom("A", "B", "C"),
      anyFrame,
    ],
    { numRuns: 100 },
  )(
    "is the one constant for every kind, wall and frame",
    (kind, wall, frame) => {
      const { line } = buildSelectionOutline({ kind, wall, frame });

      expect(line.material.color.getHex()).toBe(SELECTION_HIGHLIGHT_COLOR);
      expect(line.material.linewidth).toBe(SELECTION_LINE_WIDTH_PX);
      expect(line.material.opacity).toBe(1);
    },
  );
});

describe("one colour for every palette entry and for a free colour, through a mounted record that wears it", () => {
  function recordsWearing(finish: Finish): PlacementRecord[] {
    const worn: Design = {
      ...KITCHEN_L_DESIGN,
      settings: { ...KITCHEN_L_DESIGN.settings, finish },
      placements: KITCHEN_L_DESIGN.placements.map((placement) => ({
        ...placement,
        body: { ...placement.body, finish },
      })),
    };
    return derivePlacementRecords(worn, KITCHEN_L_BODY_CATALOG);
  }

  function colourOfTheSelectionOf(records: readonly PlacementRecord[]): number {
    const stage = stageFor(KITCHEN_L_DESIGN.room);
    syncSolidBodies({
      kit: stage.kit,
      solidsRoot: stage.solidsRoot,
      records,
      room: KITCHEN_L_DESIGN.room,
    });
    return buildSelectionOutline(
      selectionOfPlacement(records, "p0"),
    ).line.material.color.getHex();
  }

  it.each(PALETTE_ENTRIES.map((entry) => entry.entryId))(
    "is the one amber on a front wearing %s",
    (entryId) => {
      expect(
        colourOfTheSelectionOf(recordsWearing(paletteFinish(entryId))),
      ).toBe(SELECTION_HIGHLIGHT_COLOR);
    },
  );

  fcTest.prop([fc.integer({ min: 0, max: 0xffffff })], { numRuns: 60 })(
    "is the one amber on a front wearing any free colour, the amber's own included",
    (packed) => {
      const hex = `#${packed.toString(16).padStart(6, "0")}`;
      expect(
        colourOfTheSelectionOf(recordsWearing(freeColourFinish(hex))),
      ).toBe(SELECTION_HIGHLIGHT_COLOR);
    },
  );

  it("is the one amber on a front painted the amber itself", () => {
    const hex = `#${SELECTION_HIGHLIGHT_COLOR.toString(16).padStart(6, "0")}`;
    expect(colourOfTheSelectionOf(recordsWearing(freeColourFinish(hex)))).toBe(
      SELECTION_HIGHLIGHT_COLOR,
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------
// The opening: dashes in its own rhythm, told from the preview's and from the unselected blue.
// ---------------------------------------------------------------------------------------------------------------

const OPENING: VoidRecord = {
  id: "A|1.30:v0:0.00",
  col: "A|1.30",
  wall: "A",
  x: 1.3,
  z: 0.3,
  ry: 0,
  w: 0.6,
  d: 0.56,
  y0: 0,
  h: 0.86,
  spanY0: 0,
  spanH: 0.86,
};

describe("a selected opening", () => {
  it("dashes at a different ratio and a different period from the preview's 7:5", () => {
    const { line } = buildSelectionOutline({
      kind: "void",
      frame: OPENING,
      wall: "A",
    });
    const preview = buildPreviewOutline([{ frame: OPENING }]).group.children[0];
    const previewMaterial = (preview as THREE.Mesh).material as unknown as {
      dashSize: number;
      gapSize: number;
    };

    const voidRatio = line.material.dashSize / line.material.gapSize;
    const previewRatio = previewMaterial.dashSize / previewMaterial.gapSize;
    expect(Math.abs(voidRatio - previewRatio)).toBeGreaterThan(0.1);
    expect(line.material.dashSize + line.material.gapSize).not.toBeCloseTo(
      previewMaterial.dashSize + previewMaterial.gapSize,
      3,
    );
  });

  it("is amber over blue: the selected line's colour is not the unselected void's, by a wide margin", () => {
    const { line } = buildSelectionOutline({
      kind: "void",
      frame: OPENING,
      wall: "A",
    });
    const blue = (
      buildVoidMesh(OPENING).edges.material as THREE.LineDashedMaterial
    ).color;
    const amber = line.material.color;

    expect(amber.getHex()).not.toBe(blue.getHex());
    const distance = Math.hypot(
      amber.r - blue.r,
      amber.g - blue.g,
      amber.b - blue.b,
    );
    expect(distance).toBeGreaterThan(0.5);
  });

  it("is built on the void's own box, 14 mm further out than the blue dashes, so the two never coincide", () => {
    const outline = buildSelectionOutline({
      kind: "void",
      frame: OPENING,
      wall: "A",
    });
    const bounds = new THREE.Box3();
    for (const [from, to] of localSegments(outline))
      bounds.expandByPoint(from).expandByPoint(to);
    const blueEdges = buildVoidMesh(OPENING).edges.geometry;
    blueEdges.computeBoundingBox();
    const blueSize = required(
      blueEdges.boundingBox,
      "the blue edges' box",
    ).getSize(new THREE.Vector3());
    const amberSize = bounds.getSize(new THREE.Vector3());

    expect(amberSize.x - blueSize.x).toBeCloseTo(0.028, 4);
    expect(amberSize.y - blueSize.y).toBeCloseTo(0.028, 4);
  });

  it("selecting it leaves the blue void mesh untouched", () => {
    const void_ = buildVoidMesh(OPENING);
    const before = {
      edgeColour: (
        void_.edges.material as THREE.LineDashedMaterial
      ).color.getHex(),
      fillColour: (
        void_.box.material as THREE.MeshBasicMaterial
      ).color.getHex(),
      fillOpacity: (void_.box.material as THREE.MeshBasicMaterial).opacity,
      visible: void_.group.visible,
    };

    const room = new THREE.Group();
    room.add(void_.group);
    room.add(
      buildSelectionOutline({ kind: "void", frame: OPENING, wall: "A" }).group,
    );
    room.updateMatrixWorld(true);

    expect({
      edgeColour: (
        void_.edges.material as THREE.LineDashedMaterial
      ).color.getHex(),
      fillColour: (
        void_.box.material as THREE.MeshBasicMaterial
      ).color.getHex(),
      fillOpacity: (void_.box.material as THREE.MeshBasicMaterial).opacity,
      visible: void_.group.visible,
    }).toEqual(before);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Picking: nothing the selection adds can be hit, including a leg drawn over the neighbour.
// ---------------------------------------------------------------------------------------------------------------

describe("picking with a body selected", () => {
  it("hits the neighbour, not the mark, where a side leg is drawn over it, and the room holds no mark hit", () => {
    const scene = mountedDesign("the seeded L", KITCHEN_L_DESIGN);
    const voids = new THREE.Group();
    const room = new THREE.Group();
    room.add(scene.stage.solidsRoot, voids);
    const wallA = scene.records.filter(
      (record) => record.wall === "A" && record.frame.y0 === 0,
    );
    const rows = [...wallA].sort(
      (first, second) => first.frame.x - second.frame.x,
    );
    let checked = 0;

    for (const [index, selected] of rows.entries()) {
      const neighbour = rows[index + 1];
      if (!neighbour) continue;
      const touches =
        Math.abs(
          neighbour.frame.x -
            neighbour.frame.w / 2 -
            (selected.frame.x + selected.frame.w / 2),
        ) < 0.03;
      if (!touches) continue;
      const outline = buildSelectionOutline(
        selectionOfPlacement(scene.records, selected.id),
      );
      room.add(outline.group);
      room.updateMatrixWorld(true);
      const legX =
        selected.frame.x + selected.frame.w / 2 + SELECTION_MARK_OFFSET_M;
      const legY =
        selected.frame.y0 +
        selected.frame.h -
        cornerMarkLegM(selected.frame) / 2;
      const frontZ = selected.frame.z + selected.frame.d / 2;
      const raycaster = createPickingRaycaster();
      raycaster.set(
        new THREE.Vector3(legX, legY, frontZ + 2),
        new THREE.Vector3(0, 0, -1),
      );

      const target = pick(raycaster, scene.stage.solidsRoot, voids);
      const everyHit = raycaster.intersectObject(room, true);
      room.remove(outline.group);

      expect(target, `a ray through ${selected.id}'s side leg`).toEqual({
        kind: "placement",
        id: neighbour.id,
      });
      expect(
        everyHit.filter((hit) => outline.group.id === hit.object.parent?.id),
      ).toEqual([]);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A covered corner is drawn: the premise is real geometry, and the material is the means.
// ---------------------------------------------------------------------------------------------------------------

describe("a corner the drawn body covers from the camera", () => {
  it("exists on the seeded L's sink base, and its mark is drawn depth-blind regardless", () => {
    const scene = mountedDesign("the seeded L", KITCHEN_L_DESIGN);
    const sink = required(
      scene.records.find((record) => record.id === "p0"),
      "the sink base",
    );
    const outline = buildSelectionOutline(
      selectionOfPlacement(scene.records, "p0"),
    );
    const room = new THREE.Group();
    room.add(scene.stage.solidsRoot);
    const eye = new THREE.Vector3(sink.frame.x, 3.2, sink.frame.z + 4);
    const topCorners = worldSegments(outline, room)
      .map(([from]) => from)
      .filter((vertex) => vertex.y > sink.frame.y0 + sink.frame.h);
    scene.stage.solidsRoot.updateMatrixWorld(true);

    const covered = topCorners.filter((vertex) => {
      const toVertex = vertex.clone().sub(eye);
      const raycaster = new THREE.Raycaster(eye, toVertex.clone().normalize());
      const [nearest] = raycaster.intersectObject(scene.stage.solidsRoot, true);
      return (
        nearest !== undefined && nearest.distance < toVertex.length() - 1e-3
      );
    });

    expect(topCorners).toHaveLength(4);
    expect(
      covered.length,
      "a top mark's corner stands behind the worktop's front edge",
    ).toBeGreaterThan(0);
    expect(outline.line.material.depthTest).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// A mirrored room: the marks and the body they mark mirror together, none culled.
// ---------------------------------------------------------------------------------------------------------------

describe("in a right-hand room", () => {
  it("every record's marks stand about its drawn body along the wall, reflected with the room", () => {
    const scene = mountedDesign("the seeded L", KITCHEN_L_DESIGN);
    const room = new THREE.Group();
    room.add(scene.stage.solidsRoot);
    applyCornerDirection(room, "right");
    const mounted = { design: scene.design, stage: scene.stage };

    for (const record of scene.records) {
      const outline = buildSelectionOutline(
        selectionOfPlacement(scene.records, record.id),
      );
      room.add(outline.group);
      room.updateMatrixWorld(true);
      const marksBox = new THREE.Box3().setFromObject(outline.line);
      const body = new THREE.Box3().setFromObject(
        mountedById(mounted, record.id),
      );
      room.remove(outline.group);
      const along = record.wall === "A" ? "x" : "z";

      expect(
        Math.abs(
          (marksBox.min[along] + marksBox.max[along]) / 2 -
            (body.min[along] + body.max[along]) / 2,
        ),
        `${record.id} on wall ${record.wall}`,
      ).toBeLessThanOrEqual(SAME_BODY_ALONG_M);
      expect(outline.line.matrixWorld.determinant()).toBeLessThan(0);
    }
  });
});
