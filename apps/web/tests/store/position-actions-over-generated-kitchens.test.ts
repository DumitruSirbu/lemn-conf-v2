// The seeded L offers a handful of extensions. This sweeps the real generator's rooms (straight, L, right-hand L, U) with
// one body deleted at a time, so the strips *Extinde* spends and the columns a move swaps with take every shape the
// generator produces. For each applied action: the preview is what the tap produced, the same body stays selected, the
// design is saved once, and nothing changed that the preview did not draw.
import { describe, expect, it } from "vitest";

import {
  VARIED_ARMS,
  variedKitchensOf,
  type VariedArm,
} from "../support/varied-kitchens";
import {
  actionsOf,
  createRigStore,
  POSITION_KINDS,
  removeThroughTheStore,
  runPositionCase,
  selectPlacement,
  type PositionCase,
  type RigStore,
} from "../support/position-action-rig";
import {
  MOVE_SIDES,
  type Design,
  type PlacementRecord,
} from "@lemnaria/configurator-domain";
import { vi } from "vitest";

const KITCHENS_PER_ARM = 3;
const MOVES_TRIED_PER_STORE = 2;
const SWEEP_TIMEOUT_MS = 120_000;
const HANGING_TOLERANCE_M = 0.001;

interface Setup {
  readonly label: string;
  readonly build: () => {
    readonly store: RigStore;
    readonly onDesignChanged: ReturnType<
      typeof vi.fn<(design: Design) => void>
    >;
  };
}

/** What a customer deletes: the body alone, and for a full-height column also the body with the cabinet generation hung
 *  on it (ADR 0193; ADR 0183 for the fridge). Deleting a column alone leaves that cabinet hanging over the strip, so the
 *  strip is not the empty column *Extinde* spends: the sweep keeps that state, which previews and applies like any other,
 *  and adds the cleared one, where an extension is offered, so that the sweep still reaches an extension at all. */
function deletionsOf(
  records: readonly PlacementRecord[],
  body: PlacementRecord,
): readonly { readonly suffix: string; readonly ids: readonly string[] }[] {
  const alone = { suffix: "", ids: [body.id] };
  if (body.band !== "column") return [alone];
  const bodyTopM = body.frame.y0 + body.frame.h;
  const hangingOver = records.filter(
    (other) =>
      other.col === body.col &&
      other.id !== body.id &&
      other.frame.y0 >= bodyTopM - HANGING_TOLERANCE_M,
  );
  if (hangingOver.length === 0) return [alone];
  return [
    alone,
    {
      suffix: " and the cabinet over it",
      ids: [body.id, ...hangingOver.map(({ id }) => id)],
    },
  ];
}

function setupsOf(arm: VariedArm): readonly Setup[] {
  return variedKitchensOf(arm)
    .slice(0, KITCHENS_PER_ARM)
    .flatMap(({ design }, kitchenIndex) => {
      const { records } = createRigStore({ design }).getState();
      return records.flatMap((body) =>
        deletionsOf(records, body).map(
          ({ suffix, ids }): Setup => ({
            label: `${arm.name} #${String(kitchenIndex)} without ${body.id}${suffix}`,
            build: () => {
              const onDesignChanged = vi.fn<(design: Design) => void>();
              const store = createRigStore({ design, onDesignChanged });
              removeThroughTheStore(store, ids);
              onDesignChanged.mockClear();
              return { store, onDesignChanged };
            },
          }),
        ),
      );
    });
}

/** The cases worth applying: every extension on offer, and the first few available moves. */
function casesToApply(store: RigStore): readonly PositionCase[] {
  const cases: PositionCase[] = [];
  let moves = 0;
  for (const { id } of store.getState().records) {
    const actions = actionsOf(store, id);
    for (const side of MOVE_SIDES) {
      if (actions?.extend?.[side]) cases.push({ id, kind: "extend", side });
      if (
        actions?.move[side].status === "available" &&
        moves < MOVES_TRIED_PER_STORE
      ) {
        moves += 1;
        cases.push({ id, kind: "move", side });
      }
    }
  }
  return cases;
}

function checkPreviewIsTheTap(setup: Setup, action: PositionCase): void {
  const { store, onDesignChanged } = setup.build();
  selectPlacement(store, action.id);
  const before = store.getState();
  const preview = store
    .getState()
    .positionPreview({ kind: action.kind, side: action.side });
  const where = `${setup.label}: ${action.kind} ${action.side} on ${action.id}`;
  if (!preview)
    throw new Error(`${where}: an offered action previewed nothing`);
  expect(store.getState(), where).toBe(before);

  runPositionCase(store, action);

  const after = store.getState();
  expect(after.selection, where).toEqual({ kind: "placement", id: action.id });
  expect(onDesignChanged, where).toHaveBeenCalledTimes(1);
  for (const drawn of preview) {
    expect(
      after.records.find(({ id }) => id === drawn.id),
      where,
    ).toEqual(drawn);
  }
  const drawnIds = new Set(preview.map(({ id }) => id));
  const undrawnButChanged = after.records
    .filter(
      (record) =>
        JSON.stringify(record) !==
        JSON.stringify(before.records.find(({ id }) => id === record.id)),
    )
    .map(({ id }) => id)
    .filter((id) => !drawnIds.has(id));
  expect(undrawnButChanged, where).toEqual([]);
}

describe.each(VARIED_ARMS.map((arm) => [arm.name, arm] as const))(
  "over the %s arm's generated kitchens",
  (_name, arm) => {
    it(
      "previews what the tap produces, for every offered extension and the first moves",
      () => {
        const counts = { extend: 0, move: 0 };
        for (const setup of setupsOf(arm)) {
          const { store } = setup.build();
          for (const action of casesToApply(store)) {
            checkPreviewIsTheTap(setup, action);
            counts[action.kind] += 1;
          }
        }
        expect(counts.move).toBeGreaterThan(0);
        expect(counts.extend).toBeGreaterThan(0);
      },
      SWEEP_TIMEOUT_MS,
    );

    it(
      "previews nothing for an action the tap would refuse or not offer, and the tap then changes nothing",
      () => {
        let checked = 0;
        for (const setup of setupsOf(arm).slice(0, 12)) {
          const { store, onDesignChanged } = setup.build();
          for (const { id } of store.getState().records) {
            selectPlacement(store, id);
            for (const kind of POSITION_KINDS) {
              for (const side of MOVE_SIDES) {
                const preview = store
                  .getState()
                  .positionPreview({ kind, side });
                if (preview) continue;
                const held = store.getState().design;
                runPositionCase(store, { id, kind, side });
                expect(
                  store.getState().design,
                  `${setup.label} ${kind} ${side} ${id}`,
                ).toBe(held);
                checked += 1;
              }
            }
          }
          expect(onDesignChanged).not.toHaveBeenCalled();
        }
        expect(checked).toBeGreaterThan(0);
      },
      SWEEP_TIMEOUT_MS,
    );
  },
);
