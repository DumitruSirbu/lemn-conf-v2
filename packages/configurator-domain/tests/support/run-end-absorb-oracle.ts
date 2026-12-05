// Where a wall's run-end remainder under the fill floor should go, worked out from the plan the composer made and the
// catalogue's own width data, with none of the absorb's code. A body counted from the corner is the U's fridge and its
// far wall's oven tower (ADR 0110 N3 revised 3 and 10); a body that can widen is stepped and resizable (ADR 0035
// decision 3, ADR 0191 decision 5) and has room left below the composition ceiling.
import type { BodyDefinition } from "../../src/index.js";
import { CABINETRY_MAX_WIDTH_MM } from "../../src/catalog.js";

const TALL_OVEN_TOWER = "tall-oven-tower";

export interface OracleBody {
  readonly id: string;
  readonly buildId: string;
  readonly role: string;
  readonly startMm: number;
  readonly widthMm: number;
}

export interface OracleWall {
  /** The wall's planned floor bodies, whatever their order. */
  readonly bodies: readonly OracleBody[];
  readonly remainderMm: number;
  /** The plan, read for the two positions that mark a body as counted from the corner (a U's alone carries them). */
  readonly plan: object;
  readonly definitionOf: (buildId: string) => BodyDefinition | undefined;
}

export type OracleVerdict =
  | { readonly kind: "absorbed"; readonly bodyId: string }
  | { readonly kind: "bare"; readonly cause: string };

export function expectedVerdictOf(wall: OracleWall): OracleVerdict {
  const fromTheFreeEnd = [...wall.bodies].sort(
    (first, second) => second.startMm - first.startMm,
  );
  let hasSeenACeiling = false;
  let cause =
    wall.bodies.length === 0 ? "NO_BODY_ON_THE_WALL" : "NO_EXTENDABLE_BODY";
  for (const body of fromTheFreeEnd) {
    if (isCountedFromTheCorner(body, wall.plan)) {
      cause = "BLOCKED_BY_A_COUNTED_BODY";
      break;
    }
    if (!isSteppedAndResizable(wall.definitionOf(body.buildId))) continue;
    if (body.widthMm + wall.remainderMm <= CABINETRY_MAX_WIDTH_MM) {
      return { kind: "absorbed", bodyId: body.id };
    }
    hasSeenACeiling = true;
  }
  return {
    kind: "bare",
    cause: hasSeenACeiling ? "EVERY_CANDIDATE_AT_ITS_CEILING" : cause,
  };
}

function isCountedFromTheCorner(
  body: OracleBody,
  plan: OracleWall["plan"],
): boolean {
  const positions = plan as Readonly<Record<string, unknown>>;
  return (
    (body.role === "fridge" &&
      typeof positions["fridgePosition"] === "number") ||
    (body.buildId === TALL_OVEN_TOWER &&
      typeof positions["towerPosition"] === "number")
  );
}

function isSteppedAndResizable(
  definition: BodyDefinition | undefined,
): boolean {
  return (
    definition !== undefined &&
    !definition.fixedWidth &&
    (definition.widthRangesMm ?? []).some((range) => range.minMm < range.maxMm)
  );
}
