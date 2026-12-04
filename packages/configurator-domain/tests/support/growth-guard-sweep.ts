// Helpers for the tests that answer a width growth with the guard off and on (`growth-guard-switch.ts`): the one
// `setWidth` runner over a `MoveWorld`, the partition of a growth by what the guard changed, and the oracles the
// tests judge it with.
import { setWidth } from "../../src/commands/set-width.js";
import type {
  CommandResult,
  CommandSuccess,
} from "../../src/commands/command-result.js";
import type { Column } from "../../src/void-engine.js";
import { derivePlacementRecords } from "../../src/void-engine.js";
import { createFakeProbe } from "./fake-probe.js";
import { pairsAddedBy } from "./frame-overlap-pairs.js";
import { withGuardDisabled } from "./growth-guard-switch.js";
import { MOVE_OCCURRED_AT, type MoveWorld } from "./move-world.js";

export type Partition =
  | "unchanged"
  | "colliding, now refused"
  | "colliding, now redirected"
  | "colliding, still accepted"
  | "non-colliding accepted, now refused"
  | "non-colliding accepted, now a different result"
  | "refused, now accepted"
  | "refused, now refused with a different detail";

/** The partitions that must stay empty: the guard may only refuse or redirect a growth that collides. */
export const FORBIDDEN_PARTITIONS: readonly Partition[] = [
  "colliding, still accepted",
  "non-colliding accepted, now refused",
  "non-colliding accepted, now a different result",
  "refused, now accepted",
  "refused, now refused with a different detail",
];

export interface BothAnswers {
  readonly world: MoveWorld;
  readonly placementId: string;
  readonly widthMm: number;
  readonly off: CommandResult;
  readonly on: CommandResult;
}

export function runSetWidth(
  world: MoveWorld,
  placementId: string,
  widthMm: number,
  columns: ReadonlyMap<string, Column> = world.recordedColumns,
): CommandResult {
  return setWidth({
    design: world.design,
    catalog: world.catalog,
    columns,
    target: { kind: "placement", id: placementId },
    widthMm,
    probe: createFakeProbe({ catalog: world.catalog }),
    occurredAt: MOVE_OCCURRED_AT,
  });
}

/** The same growth answered as the command stood without the guard (`off`) and as it stands (`on`). */
export function answerBoth(
  world: MoveWorld,
  placementId: string,
  widthMm: number,
  columns: ReadonlyMap<string, Column> = world.recordedColumns,
): BothAnswers {
  return {
    world,
    placementId,
    widthMm,
    off: withGuardDisabled(() =>
      runSetWidth(world, placementId, widthMm, columns),
    ),
    on: runSetWidth(world, placementId, widthMm, columns),
  };
}

export function pairsAddedByAccepted(
  world: MoveWorld,
  result: CommandSuccess,
): readonly string[] {
  return pairsAddedBy(
    world.records,
    derivePlacementRecords(result.design, world.catalog),
  );
}

export function classify(answers: BothAnswers): Partition {
  const { world, off, on } = answers;
  if (!off.ok) {
    if (on.ok) return "refused, now accepted";
    return sameJson(off.reason, on.reason)
      ? "unchanged"
      : "refused, now refused with a different detail";
  }
  const offCollides = pairsAddedByAccepted(world, off).length > 0;
  if (!on.ok) {
    return offCollides
      ? "colliding, now refused"
      : "non-colliding accepted, now refused";
  }
  if (sameJson(off.design, on.design) && sameJson(off.effect, on.effect)) {
    return offCollides ? "colliding, still accepted" : "unchanged";
  }
  if (!offCollides) return "non-colliding accepted, now a different result";
  return pairsAddedByAccepted(world, on).length === 0
    ? "colliding, now redirected"
    : "colliding, still accepted";
}

/** Whether the guard changed nothing about the answer: the same refusal detail, or the same design and effect. */
export function answersAgree(answers: BothAnswers): boolean {
  const { off, on } = answers;
  if (!off.ok || !on.ok) {
    return !off.ok && !on.ok && sameJson(off.reason, on.reason);
  }
  return sameJson(off.design, on.design) && sameJson(off.effect, on.effect);
}

/** Structural equality that tells `Map`s apart by content, which `JSON.stringify` alone would flatten to `{}`. */
function sameJson(left: unknown, right: unknown): boolean {
  return serialise(left) === serialise(right);
}

function serialise(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    item instanceof Map ? [...item.entries()] : item,
  );
}

export type Tally = Record<string, number>;

export function bump(tally: Tally, key: string, by = 1): void {
  tally[key] = (tally[key] ?? 0) + by;
}

export function widthsAround(
  placement: { readonly body: { readonly widthMm: number } },
  stepsMm: readonly number[],
): number[] {
  return stepsMm.map((stepMm) => placement.body.widthMm + stepMm);
}

/** The band test ADR 0192 alternative A would add: whether `covering` reaches every band of `band` end to end. */
export function regionsCover(
  covering: readonly (readonly [number, number])[],
  bands: readonly (readonly [number, number])[],
): boolean {
  const TOLERANCE = 1e-6;
  return bands.every((band) => {
    let reached = band[0];
    for (const [start, end] of [...covering].sort((a, b) => a[0] - b[0])) {
      if (start > reached + TOLERANCE) break;
      reached = Math.max(reached, end);
    }
    return reached >= band[1] - TOLERANCE;
  });
}

/** A value a fixture promises to hold, or a failure naming it: no non-null assertion in a test. */
export function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`the fixture holds no ${what}`);
  return value;
}

/** The scan's per-side answers of a refusal that carries them (`NO_EMPTY_SPACE` and its two siblings), else none. */
export function sidesOf(
  result: CommandResult,
): readonly { side: string; reason: string }[] {
  if (result.ok || !("sides" in result.reason.params)) return [];
  return result.reason.params.sides;
}
