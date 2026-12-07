// @vitest-environment happy-dom
//
// The phone sheet's open section over random sequences of what a customer can do, against a model written from the
// rule and not from the hook: a pick (of a cabinet or of a slot) leaves a cabinet collapsed and a slot at its one
// section, dismissing and picking again is a pick, a section press marks that section, and a command (a move, an
// extension, a finish, a swap, a remove) leaves the section alone unless the new body no longer offers it.
//
// The model reads the *selection* from the store, since a swap mints an id nobody can predict, and takes every
// expectation about the sheet from the rule above, so the hook and the model do not share a source for the section.
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/use-content", async () => {
  const { ro } = await import("../support/romanian-content");
  return { useContent: () => ro };
});

import { useConfiguratorStore } from "@/store/configurator-store";

import {
  mountPhoneSheetRig,
  selectPlacement,
  selectVoid,
  type PhoneSheetRig,
} from "../support/phone-sheet-rig";

const SEED = 20261205;
/** A cabinet between two empty strips, a sink cabinet (an oven hob swaps in without a handle) and a wall cabinet (an
 *  open shelf swaps in without a finish or a handle): the three starts from which a section can vanish or an extension
 *  is on offer. */
const START_IDS = ["p6", "p0", "p17"] as const;
const RUNS = 120;
const MAX_STEPS = 14;

const ACTIONS = [
  "pickSink",
  "pickLeftNeighbour",
  "pickWallCabinet",
  "pickSlot",
  "pickSameAgain",
  "close",
  "done",
  "nav0",
  "nav1",
  "nav2",
  "nav3",
  "moveLeft",
  "moveRight",
  "extend",
  "swap0",
  "swap1",
  "swap3",
  "swap4",
  "finish",
  "remove",
] as const;
type Action = (typeof ACTIONS)[number];

const PICKED_IDS = {
  pickSink: "p0",
  pickLeftNeighbour: "p5",
  pickWallCabinet: "p17",
} as const;

/** The actions that found a control to press or a body to pick, so a run that never reached a command is visible. */
const reached = new Set<Action>();

type OpenKind = "replace" | "finish" | "handle" | "width" | undefined;

interface Model {
  open: OpenKind;
  /** `null` once the panel is closed. */
  key: string | null;
}

const selectionKey = (): string | null => {
  const selection = useConfiguratorStore.getState().selection;
  return selection === null ? null : `${selection.kind}:${selection.id}`;
};

/** A control the customer can press: present and neither disabled nor refused. */
function pressable(
  rig: PhoneSheetRig,
  selector: string,
): HTMLElement | undefined {
  const candidates = [
    ...rig.container.querySelectorAll<HTMLElement>(selector),
  ].filter(
    (element) =>
      !(element as HTMLButtonElement).disabled &&
      element.getAttribute("aria-disabled") !== "true",
  );
  return candidates[0];
}

/** Does the action, and returns what the rule says the sheet should now be. */
function perform(action: Action, rig: PhoneSheetRig, model: Model): Model {
  const next = performReaching(action, rig, model);
  if (next !== model) reached.add(action);
  return next;
}

function performReaching(
  action: Action,
  rig: PhoneSheetRig,
  model: Model,
): Model {
  const before = model.key;
  const ids = new Set(
    useConfiguratorStore.getState().design.placements.map(({ id }) => id),
  );
  switch (action) {
    case "pickSink":
    case "pickLeftNeighbour":
    case "pickWallCabinet": {
      if (!ids.has(PICKED_IDS[action])) return model;
      selectPlacement(PICKED_IDS[action]);
      const after = selectionKey();
      return { key: after, open: after === before ? model.open : undefined };
    }
    case "pickSlot": {
      const slot = useConfiguratorStore.getState().voids[0];
      if (slot === undefined) return model;
      selectVoid(slot.id);
      const after = selectionKey();
      return { key: after, open: after === before ? model.open : "replace" };
    }
    case "pickSameAgain": {
      const selection = useConfiguratorStore.getState().selection;
      if (selection === null) return model;
      if (selection.kind === "placement") selectPlacement(selection.id);
      else selectVoid(selection.id);
      return { ...model };
    }
    case "close":
    case "done": {
      const control = rig.has("editor-panel")
        ? pressable(
            rig,
            `[data-testid="${action === "close" ? "panel-close" : "panel-done"}"]`,
          )
        : undefined;
      if (control === undefined) return model;
      rig.pressElement(control);
      return { key: null, open: undefined };
    }
    case "nav0":
    case "nav1":
    case "nav2":
    case "nav3": {
      const kind = rig.has("section-nav")
        ? rig.navKinds()[Number(action.slice(3))]
        : undefined;
      if (kind === undefined) return model;
      rig.press(`section-nav-${kind}`);
      return { ...model, open: kind as OpenKind };
    }
    default:
      return performCommand(action, rig, model);
  }
}

function performCommand(
  action: Action,
  rig: PhoneSheetRig,
  model: Model,
): Model {
  const control = commandControl(action, rig);
  if (control === undefined) return model;
  rig.pressElement(control);
  if (action === "remove") {
    return { key: selectionKey(), open: "replace" };
  }
  return { key: selectionKey(), open: model.open };
}

function commandControl(
  action: Action,
  rig: PhoneSheetRig,
): HTMLElement | undefined {
  if (!rig.has("editor-panel")) return undefined;
  const selectors: Partial<Record<Action, string>> = {
    moveLeft: '[data-testid="position-move-left"]',
    moveRight: '[data-testid="position-move-right"]',
    extend: '[data-testid^="position-extend-"]',
    remove: '[data-testid="panel-remove"]',
    finish: '[data-testid^="finish-pal."]',
  };
  const selector = selectors[action];
  if (action.startsWith("swap"))
    return swapTarget(rig, Number(action.slice(4)));
  return selector === undefined ? undefined : pressable(rig, selector);
}

/** The replace list's `position`-th row that is not the body already there, wrapped, so every list is reachable. */
function swapTarget(
  rig: PhoneSheetRig,
  position: number,
): HTMLElement | undefined {
  const rows = [
    ...rig.container.querySelectorAll<HTMLElement>(
      '[data-testid^="offer-"]:not([data-current="true"])',
    ),
  ].filter((row) => !(row as HTMLButtonElement).disabled);
  return rows[position % Math.max(rows.length, 1)];
}

/** What the rule says is painted, from the model alone, once the new body's own sections are known. */
function expectedOpenKind(model: Model, rig: PhoneSheetRig): OpenKind {
  if (model.key === null || model.open === undefined) return undefined;
  return rig.navKinds().includes(model.open) ? model.open : undefined;
}

function expectSheetFollowsModel(
  rig: PhoneSheetRig,
  model: Model,
  trail: readonly Action[],
): void {
  const where = `after ${trail.join(" > ")}`;
  if (model.key === null) {
    expect(rig.has("editor-panel"), where).toBe(false);
    return;
  }
  const open = expectedOpenKind(model, rig);
  expect(rig.has("editor-panel"), where).toBe(true);
  expect(rig.markedButtons(), where).toEqual(
    open === undefined ? [] : [`section-nav-${open}`],
  );
  expect(rig.shownKinds(), where).toEqual(open === undefined ? [] : [open]);
  expect(rig.sheet(), where).toBe(open === undefined ? "collapsed" : "open");
}

/** The kinds of the sections the body holds, read from its slots. The slots and the nav's buttons are drawn from one
 *  list of sections, so a mark naming one of them holds by construction; the implication below is what can fail. */
function bodySectionKinds(rig: PhoneSheetRig): string[] {
  return [
    ...rig.container.querySelectorAll<HTMLElement>("[data-sheet-section]"),
  ].map((slot) => slot.dataset.sheetSection ?? "");
}

/** At most one mark, on a section the body holds; and no mark means a collapsed sheet. The second is the state check: a
 *  section the new body no longer offers paints no mark, so one kept open would leave the sheet open with nothing
 *  marked. */
function expectMarkFollowsWhatTheBodyOffers(rig: PhoneSheetRig): void {
  if (!rig.has("editor-panel")) return;
  const marked = rig.has("section-nav") ? rig.markedButtons() : [];
  expect(marked.length).toBeLessThanOrEqual(1);
  for (const testId of marked) {
    expect(bodySectionKinds(rig)).toContain(testId.replace("section-nav-", ""));
  }
  if (marked.length === 0) expect(rig.sheet()).toBe("collapsed");
}

let live: PhoneSheetRig | undefined;

afterEach(() => {
  live?.unmount();
  live = undefined;
});

function runSequence(actions: readonly Action[], startId = "p6"): void {
  const rig = mountPhoneSheetRig();
  live = rig;
  rig.open({ selectId: startId });
  let model: Model = { key: selectionKey(), open: undefined };
  const trail: Action[] = [];
  for (const action of actions) {
    trail.push(action);
    model = perform(action, rig, model);
    // The model's `open` survives only while the body offers it: a section that vanished stays gone.
    model = { ...model, open: expectedOpenKind(model, rig) };
    expect(
      selectionKey(),
      `the model tracks the store, ${trail.join(" > ")}`,
    ).toBe(model.key);
    expectSheetFollowsModel(rig, model, trail);
  }
  rig.unmount();
  live = undefined;
}

describe("the sheet over random sequences of picks, presses, dismissals and commands", () => {
  it("is collapsed after every pick of a cabinet, open at its one section after every pick of a slot, and otherwise moved only by a press", () => {
    reached.clear();
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ACTIONS), {
          minLength: 1,
          maxLength: MAX_STEPS,
        }),
        fc.constantFrom(...START_IDS),
        runSequence,
      ),
      { seed: SEED, numRuns: RUNS },
    );
    expect(
      [...ACTIONS].filter((action) => !reached.has(action)),
      "every action found something to do in at least one sequence",
    ).toEqual([]);
  });

  it("never marks more than one button, and never one the body does not offer", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...ACTIONS), {
          minLength: 1,
          maxLength: MAX_STEPS,
        }),
        (actions) => {
          const rig = mountPhoneSheetRig();
          live = rig;
          rig.open({ selectId: "p17", isClearingNeighbours: false });
          let model: Model = { key: selectionKey(), open: undefined };
          for (const action of actions) {
            model = perform(action, rig, model);
            expectMarkFollowsWhatTheBodyOffers(rig);
          }
          rig.unmount();
          live = undefined;
        },
      ),
      { seed: SEED + 1, numRuns: RUNS },
    );
  });

  it("the sequence that opens a section, dismisses, and picks again opens collapsed (the case a plain state hook gets wrong)", () => {
    runSequence(["nav2", "close", "pickSink"]);
    runSequence(["nav1", "done", "pickSink"]);
    runSequence(["nav0", "pickLeftNeighbour", "pickSink"]);
  });
});
