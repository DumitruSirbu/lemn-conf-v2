import { ownValueOf } from "./staff-kitchens-wire-reading";
import type { StaffPresetWire } from "./staff-preset-wire";

// The order a staff preset write answers with (`{ order }`, `200` of a move or a delete), as the screen reads and
// applies it. A move and a delete read it alike, so neither keeps a copy. Nothing here keeps state.

/** The presets in the order of `ids`, each given the `#n` its place carries; a preset the ids do not name is
 *  dropped. */
export function inOrder(
  presets: readonly StaffPresetWire[],
  ids: readonly string[],
): readonly StaffPresetWire[] {
  const byId = new Map(presets.map((preset) => [preset.id, preset]));
  return ids.flatMap((id, index) => {
    const preset = byId.get(id);
    return preset === undefined ? [] : [{ ...preset, position: index + 1 }];
  });
}

/** The `order` a body names, or `undefined` when it is not a list of text. */
export function orderOf(body: unknown): readonly string[] | undefined {
  const order = ownValueOf(body, "order");
  return Array.isArray(order) &&
    order.every((id): id is string => typeof id === "string")
    ? order
    : undefined;
}

/** The same ids, once each, in any order. */
export function isPermutation(
  order: readonly string[],
  ids: readonly string[],
): boolean {
  return (
    order.length === ids.length &&
    new Set(order).size === order.length &&
    order.every((id) => ids.includes(id))
  );
}
