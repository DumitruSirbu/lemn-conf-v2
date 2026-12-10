// The scene's top-row controls as the catalogue words them — the camera chips, their phone fold, the open-fronts
// switch and the room card's fold (ADR 0195 A9) — so a spec asserts the shipped text rather than a copy of it.
import { readFileSync } from "node:fs";

interface SceneControlsCatalogue {
  readonly configure: {
    readonly cameraGroupLabel: string;
    readonly cameraRowExpand: string;
    readonly cameraRowCollapse: string;
    readonly cameraPresets: {
      readonly overview: string;
      readonly wallA: string;
    };
    readonly openFronts: {
      readonly toggle: string;
      readonly openAll: string;
      readonly closeAll: string;
    };
    readonly roomCard: {
      readonly collapse: string;
      readonly expand: string;
      readonly title: { readonly LLeft: string };
    };
  };
}

const ro = JSON.parse(
  readFileSync(
    new URL("../../../src/messages/ro.json", import.meta.url),
    "utf8",
  ),
) as SceneControlsCatalogue;

export const SCENE_CONTROLS_COPY = {
  cameraGroupLabel: ro.configure.cameraGroupLabel,
  cameraRowExpand: ro.configure.cameraRowExpand,
  cameraRowCollapse: ro.configure.cameraRowCollapse,
  overview: ro.configure.cameraPresets.overview,
  wallA: ro.configure.cameraPresets.wallA,
  openFrontsToggle: ro.configure.openFronts.toggle,
  openAll: ro.configure.openFronts.openAll,
  closeAll: ro.configure.openFronts.closeAll,
  roomCardCollapse: ro.configure.roomCard.collapse,
  roomCardExpand: ro.configure.roomCard.expand,
  leftCornerLTitle: ro.configure.roomCard.title.LLeft,
} as const;
