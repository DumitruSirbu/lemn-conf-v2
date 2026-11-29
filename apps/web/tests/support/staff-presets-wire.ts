// The presets list as a browser meets it: rows as `GET /api/staff/presets` writes them. Every member of a row can be
// replaced, so a test names only what it varies. The stand-in for `fetch` is the staff kitchens list's
// (`installStaffKitchensServer`), which serves any address.
import { staffPresetImagePath } from "@/staff/staff-preset-wire";

const PRESET_ID_LENGTH = 21;

/** A 21-character preset id of the shape the page accepts, distinct for each `serial`. */
export function staffPresetIdOf(serial: number): string {
  return `p${String(serial).padStart(PRESET_ID_LENGTH - 1, "0")}`;
}

export interface WirePresetOverrides {
  readonly id?: unknown;
  readonly position?: unknown;
  readonly status?: unknown;
  readonly shape?: unknown;
  readonly walls?: unknown;
  readonly typedName?: unknown;
  readonly imageUrl?: unknown;
  /** The whole of `nameFacts`, replaced. */
  readonly nameFacts?: unknown;
  /** The finish of the generated name: the wire carries it as `nameFacts.finish`. */
  readonly finish?: unknown;
}

/** One preset as the server writes it: an L of 3200 by 2400 mm, published, at `#serial`, with no typed name or finish. */
export function wirePreset(
  serial: number,
  overrides: WirePresetOverrides = {},
): Record<string, unknown> {
  const id = staffPresetIdOf(serial);
  const { finish, ...replacedMembers } = overrides;
  const shape = "shape" in overrides ? overrides.shape : "L";
  const walls =
    "walls" in overrides ? overrides.walls : { aMm: 3200, bMm: 2400 };
  const wire: Record<string, unknown> = {
    id,
    position: serial,
    status: "published",
    shape,
    walls,
    nameFacts: { shape, wallsMm: wallsMmOf(walls), finish },
    imageUrl: staffPresetImagePath(
      typeof overrides.id === "string" ? overrides.id : id,
    ),
    ...replacedMembers,
  };
  return Object.fromEntries(
    Object.entries(wire).filter(([, value]) => value !== undefined),
  );
}

function wallsMmOf(walls: unknown): unknown[] {
  if (typeof walls !== "object" || walls === null) return [];
  const { aMm, bMm, cMm } = walls as Record<string, unknown>;
  return [aMm, bMm, cMm].filter((wall) => wall !== undefined);
}

export function wirePresetList(
  presets: readonly unknown[],
): Record<string, unknown> {
  return { presets };
}

/** One card of the grid, as the screen draws it. */
export const PRESET_CARD = '[data-testid="staff-preset-card"]';

/** The `#n` and the name of a card, which is what a list of lines used to say: nothing of its controls. */
export function presetLineOf(card: Element): string {
  const position = card.querySelector('[data-testid="staff-preset-position"]');
  const name = card.querySelector('[data-testid="staff-preset-name"]');
  return `${position?.textContent ?? ""}${name?.textContent ?? ""}`;
}
