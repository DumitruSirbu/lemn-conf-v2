// How a front opens, written on the front's own group by the builder that made it, so the scene's open-fronts view
// (`front-opener.ts`) never guesses a mechanism from a mesh's shape. It is a fact about the built slab, like its
// mesh name (`door_front` / `drawer_front`, ADR 0061): a drawer pulls out on runners, a leaf swings on hinges, a
// lift-up flap rises on its lift, a dishwasher's decor door drops forward.
//
// It changes no geometry and nothing priced: hinges, runners and lifts are still counted by the domain's
// `hardware-mechanisms.ts` from the catalogue's declarations, never from this tag.
import type * as THREE from "three";

/** The motions the scene can play. `hinge-left` is a leaf hinged on its left edge (as seen from the front). `lift` is
 *  one flap rising on its top edge; `fold-up` is a two-panel flap whose panels fold together as it rises. */
export type FrontOpeningKind =
  | "hinge-left"
  | "hinge-right"
  | "drawer"
  | "lift"
  | "fold-up"
  | "drop";

/** The `userData` key the tag lives under, on the group `frontSlab` builds. */
export const FRONT_OPENING_KEY = "frontOpening";

/** Within this of the body's centre a leaf is "the only leaf", which hinges on the left by default. */
const CENTRED_LEAF_TOLERANCE_M = 1e-4;

/**
 * Which edge a hinged leaf turns on, read from where its builder put the bar: a bar on the right edge means hinges on
 * the left, and the reverse. A bar on the top or bottom edge (base doors, short wall doors) or no bar (push-to-open)
 * says nothing, so the leaf's seat decides: a leaf left of the body's centre hinges left, one right of it hinges
 * right — the pair of a two-door cabinet opens outward from the middle — and a lone centred leaf hinges left.
 */
export function hingeSideFor(
  handleEdge: "top" | "bottom" | "left" | "right" | "none",
  leafCentreX: number,
): "hinge-left" | "hinge-right" {
  if (handleEdge === "right") return "hinge-left";
  if (handleEdge === "left") return "hinge-right";
  return leafCentreX > CENTRED_LEAF_TOLERANCE_M ? "hinge-right" : "hinge-left";
}

/** Writes the tag. Returns the group so a builder can wrap its call. */
export function markFrontOpening<T extends THREE.Object3D>(
  front: T,
  kind: FrontOpeningKind,
): T {
  front.userData[FRONT_OPENING_KEY] = kind;
  return front;
}

/** The tag on this group, or `undefined` for anything that is not a tagged front. */
export function frontOpeningOf(
  node: THREE.Object3D,
): FrontOpeningKind | undefined {
  const value: unknown = node.userData[FRONT_OPENING_KEY];
  return isFrontOpeningKind(value) ? value : undefined;
}

function isFrontOpeningKind(value: unknown): value is FrontOpeningKind {
  return (
    value === "hinge-left" ||
    value === "hinge-right" ||
    value === "drawer" ||
    value === "lift" ||
    value === "fold-up" ||
    value === "drop"
  );
}
