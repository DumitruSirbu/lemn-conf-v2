// What the adversarial tests of the presets page share: presets as the list route writes them (named here, apart from the wave's own
// `support/staff-presets-wire.ts`), and a hook mounted against the staff server stand-in.
import { renderHook, flushPromises } from "../support/render-hook";
import { staffPresetImagePath } from "@/staff/staff-preset-wire";
import { useStaffPresets } from "@/staff/use-staff-presets";

export const ID_LENGTH = 21;

/** A 21-character design-id-shaped id, distinct for each `serial`. */
export function idOf(serial: number): string {
  return `q${String(serial).padStart(ID_LENGTH - 1, "0")}`;
}

export type Wire = Record<string, unknown>;

/** A well-formed preset standing at `position` (its id follows it): published, an L of 3200 by 2400 mm. */
export function preset(position: number, overrides: Wire = {}): Wire {
  const id = typeof overrides.id === "string" ? overrides.id : idOf(position);
  const wire: Wire = {
    id,
    position,
    status: "published",
    shape: "L",
    walls: { aMm: 3200, bMm: 2400 },
    nameFacts: { shape: "L", wallsMm: [3200, 2400] },
    imageUrl: staffPresetImagePath(id),
    ...overrides,
  };
  return Object.fromEntries(
    Object.entries(wire).filter(([, value]) => value !== undefined),
  );
}

/** Presets 1 to `count`, as a healthy library lists them. */
export function library(count: number): Wire[] {
  return Array.from({ length: count }, (_, index) => preset(index + 1));
}

export function bodyOf(presets: readonly unknown[]): Wire {
  return { presets };
}

export type MountedPresetsHook = ReturnType<
  typeof renderHook<ReturnType<typeof useStaffPresets>>
>;

export async function mountPresetsHook(
  wrap?: Parameters<typeof renderHook>[1],
): Promise<MountedPresetsHook> {
  const mounted = renderHook(() => useStaffPresets(), wrap);
  await flushPromises(4);
  return mounted;
}
