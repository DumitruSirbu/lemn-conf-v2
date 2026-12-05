// ADR 0130 D8/D9 (wave 7J S3, criteria A11/A12): a straight room's shell hides wall B rather than
// removing it, the drawn-room signature tells an L and a straight room apart at equal dimensions,
// and the straight room offers two camera presets rather than three.
import {
  buildKitchenLBodyCatalog,
  createBodyProbeLease,
  derivePlacementRecords,
  generateKitchen,
  runEndPanelSeatM,
  type BodyProbeFactory,
  type Design,
  type DesignRoom,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";

import { disposeKit } from "../src/kit-disposal.js";
import {
  buildKitchenShell,
  resizeShellToRoom,
  syncRunEndPanel,
} from "../src/kitchen-shell.js";
import { makeKit, type Kit } from "../src/kitchen-parts.js";
import { createBodyProbe } from "../src/measure-built-body.js";
import { cameraPresetsForRoom } from "../src/stage.js";
import { isMesh } from "../src/three-guards.js";
import {
  createHeadlessCanvas,
  installHeadlessDocument,
} from "./support/headless-canvas.js";
import { required } from "./support/required.js";
import { withWallAsLastBaseDeleted } from "./support/wall-a-run-end-removed.js";

const OCCURRED_AT = "2026-09-24T13:00:00.000Z";
const CORNER_OVERHANG_M = 0.3;

beforeAll(() => {
  installHeadlessDocument();
});

const L_ROOM: DesignRoom = {
  shape: "L",
  widthMm: 3700,
  depthMm: 3400,
  heightMm: 2600,
};
const LINEAR_ROOM: DesignRoom = {
  shape: "linear",
  widthMm: 3700,
  depthMm: 3400,
  heightMm: 2600,
};

interface BuiltShell {
  readonly kit: Kit;
  readonly shell: THREE.Group;
}

function shellFor(room: DesignRoom): BuiltShell {
  const kit = makeKit({ createCanvas: createHeadlessCanvas });
  return { kit, shell: buildKitchenShell(kit, room) };
}

function meshNamed(shell: THREE.Group, name: string): THREE.Mesh {
  const child = shell.children.find((candidate) => candidate.name === name);
  if (!child || !isMesh(child)) throw new Error(`No shell mesh named ${name}`);
  return child;
}

describe("buildKitchenShell — wall B is hidden, not removed, for a straight room", () => {
  it("draws wall_left invisible for a straight room and visible for an L", () => {
    expect(meshNamed(shellFor(LINEAR_ROOM).shell, "wall_left").visible).toBe(
      false,
    );
    expect(meshNamed(shellFor(L_ROOM).shell, "wall_left").visible).toBe(true);
  });

  it("still resizes wall_left's geometry to depthMm, hidden or not", () => {
    const plane = meshNamed(shellFor(LINEAR_ROOM).shell, "wall_left");
    const geometry = plane.geometry as THREE.PlaneGeometry;
    expect(geometry.parameters.width).toBeCloseTo(
      LINEAR_ROOM.depthMm / 1000 + CORNER_OVERHANG_M,
      6,
    );
  });

  it("draws the floor's depth as depthMm + 0.3 m for a straight room", () => {
    const shell = shellFor(LINEAR_ROOM).shell;
    shell.updateWorldMatrix(true, true);
    const floorBox = new THREE.Box3().setFromObject(meshNamed(shell, "floor"));

    expect(floorBox.max.z - floorBox.min.z).toBeCloseTo(
      LINEAR_ROOM.depthMm / 1000 + CORNER_OVERHANG_M,
      6,
    );
  });

  it("redraws in place when an L and a straight room stand at equal W x D x H", () => {
    const { kit, shell } = shellFor(L_ROOM);
    expect(meshNamed(shell, "wall_left").visible).toBe(true);

    resizeShellToRoom({ kit, shell, room: LINEAR_ROOM });
    expect(meshNamed(shell, "wall_left").visible).toBe(false);

    resizeShellToRoom({ kit, shell, room: L_ROOM });
    expect(meshNamed(shell, "wall_left").visible).toBe(true);
  });
});

describe("syncRunEndPanel — the straight room's one panel, never at x <= 0", () => {
  function realProbeFactory(): BodyProbeFactory {
    return (cabinetDepthMm) => {
      const probeKit = makeKit({
        createCanvas: createHeadlessCanvas,
        cabinetDepthMm,
      });
      const probeRoom = probeKit.builders["kitchen-l"]();
      return createBodyProbeLease(createBodyProbe(probeKit, probeRoom), () => {
        disposeKit(probeKit, probeRoom);
      });
    };
  }

  function generatedDesign(room: DesignRoom): Design {
    const result = generateKitchen({
      room,
      occurredAt: OCCURRED_AT,
      probeAt: realProbeFactory(),
    });
    if (!result.ok) throw new Error(`refused: ${result.reason.code}`);
    return result.design;
  }

  function generatedRecords(room: DesignRoom): readonly PlacementRecord[] {
    return derivePlacementRecords(
      generatedDesign(room),
      buildKitchenLBodyCatalog(600),
    );
  }

  // 3700 mm (G7) fills its wall exactly, so ADR 0120 D2's own veto rightly hides the panel there. Generation never
  // leaves a run end bare any more: 2499 mm's 98 mm remainder is absorbed into the neighbouring cabinet (ADR 0167
  // Amendment C), so the run reaches the wall and the panel is vetoed there too. The panel's own case is the run a
  // customer shortens by deleting its last base cabinet (ADR 0045), which is what this room is generated, then edited, into.
  const ROOM_WHOSE_RUN_REACHES_THE_WALL: DesignRoom = {
    ...LINEAR_ROOM,
    widthMm: 2499,
  };
  const MM_PER_M = 1000;
  const PANEL_OFFSET_FROM_RUN_END_MM = 10;

  it("hides the panel on the generated 2499 mm room, whose run now reaches the wall", () => {
    const records = generatedRecords(ROOM_WHOSE_RUN_REACHES_THE_WALL);

    expect(
      runEndPanelSeatM(records, ROOM_WHOSE_RUN_REACHES_THE_WALL),
    ).toBeUndefined();
  });

  it("seats the right panel at runEndPanelSeatM's own answer, no left panel drawn, once the last base is deleted", () => {
    const room = ROOM_WHOSE_RUN_REACHES_THE_WALL;
    const { records, runEndMm } = withWallAsLastBaseDeleted(
      generatedDesign(room),
      buildKitchenLBodyCatalog(600),
    );
    const { shell } = shellFor(room);
    const solidsRoot = new THREE.Group();
    solidsRoot.add(shell);

    syncRunEndPanel({ solidsRoot, records, room });

    const panel = meshNamed(shell, "end_panel_right");
    const seatM = required(
      runEndPanelSeatM(records, room),
      "a seat for the panel after the last base is deleted",
    );
    expect(panel.visible).toBe(true);
    expect(panel.position.x).toBe(seatM);
    expect(Math.round(seatM * MM_PER_M)).toBe(
      runEndMm + PANEL_OFFSET_FROM_RUN_END_MM,
    );
    expect(panel.position.x).toBeGreaterThan(0);
    // No shell child answers to a left-hand panel name at all — the manifest never declared one.
    expect(
      shell.children.some((child) =>
        /panel_left|end_panel_left/.test(child.name),
      ),
    ).toBe(false);
  });

  it("hides the panel where the run fills the wall exactly, at 3700 mm (D2's own veto)", () => {
    const records = generatedRecords(LINEAR_ROOM);
    const seatM = runEndPanelSeatM(records, LINEAR_ROOM);

    expect(seatM).toBeUndefined();
  });
});

describe("cameraPresetsForRoom — a straight room offers one wall (ADR 0130 D9)", () => {
  it("returns exactly [overview, wallA] for a straight room", () => {
    expect(
      cameraPresetsForRoom(LINEAR_ROOM).map((preset) => preset.id),
    ).toEqual(["overview", "wallA"]);
  });

  it("still returns all three for an L, unchanged", () => {
    expect(cameraPresetsForRoom(L_ROOM).map((preset) => preset.id)).toEqual([
      "overview",
      "wallA",
      "wallB",
    ]);
  });
});
