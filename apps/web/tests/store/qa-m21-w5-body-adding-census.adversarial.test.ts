// M21 W5 QA (W5-1, "every way of adding a body is guarded"). The plan's table (§3.c) is its own census; this one is taken from
// the SOURCE and from the store's own surface, so a way the plan did not list is a red test instead of a surprise:
//   - every function the session store exposes is classified here, and an action nobody classified fails the census, so a new
//     action cannot add bodies unnoticed;
//   - the modules that may call the domain's body-changing commands are named, comments taken out;
//   - nothing outside the store writes the session store's design;
//   - the guard sits on the one funnel every command goes through, and a result that adds a body the catalogue cannot place
//     is refused with a sentence that renders (the label of an unknown id is the catalogue's "unknown cabinet").
import {
  buildKitchenLBodyCatalog,
  KITCHEN_L_DESIGN,
  type CommandResult,
  type Design,
} from "@lemnaria/configurator-domain";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import { resolveRejection } from "@/i18n/content";
import { refusedWhenLockedTypeAdded } from "@/store/cabinet-lock-guard";
import { createConfiguratorStore } from "@/store/configurator-store";

import roMessages from "../../src/messages/ro.json";
import {
  readSource,
  sourceFilesMatching,
} from "../lib/server/server-source-support";
import { PREMIUM_TYPE_ID } from "../support/premium-candidates";

/** Every action the store exposes, by what it can do to the bodies. A value this table does not know is a defect to place. */
const BODY_CHANGING_THROUGH_THE_FUNNEL = [
  "insert",
  "remove",
  "setWidth",
  "moveSelected",
  "extendSelected",
  "setCabinetDepth",
  "applyWholeKitchenSettings",
  "setFinish",
  "clearFinish",
  "setHandle",
  "clearHandle",
  "setMaterialTier",
  "setHardwareTier",
];
/** Replace the design with one the server stored: a stored premium body stays (parent Q8), an overwrite is the server's 422. */
const REPLACES_THE_DESIGN_WITH_A_STORED_ONE = [
  "hydrate",
  "applyWriteAccess",
  "overwriteConflict",
];
const TOUCHES_NO_BODY = [
  "select",
  "deselect",
  "positionPreview",
  "attachBodyProbe",
  "detachBodyProbe",
  "failWriteAccessCheck",
  "retryWriteAccessCheck",
  "setSaveStatus",
  "applySaved",
  "applyCabinetLocks",
];

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/^\s*\/\/.*$/gmu, "");
}

function codeMatching(pattern: RegExp): string[] {
  return sourceFilesMatching(/./u)
    .filter((path) => pattern.test(withoutComments(readSource(path))))
    .sort();
}

describe("the session store's surface", () => {
  it("has every action classified, so none can add a body without the census noticing", () => {
    const store = createConfiguratorStore({
      design: KITCHEN_L_DESIGN,
      catalogAt: buildKitchenLBodyCatalog,
    });
    const actions = Object.entries(store.getState())
      .filter(([, value]) => typeof value === "function")
      .map(([name]) => name)
      .sort();

    expect(actions).toEqual(
      [
        ...BODY_CHANGING_THROUGH_THE_FUNNEL,
        ...REPLACES_THE_DESIGN_WITH_A_STORED_ONE,
        ...TOUCHES_NO_BODY,
      ].sort(),
    );
  });
});

describe("the source", () => {
  it("lets only the store, the whole-kitchen chain and Step 1's generation call a body-changing domain command", () => {
    // By name, not by call: the whole-kitchen chain imports `setCabinetDepth as setCabinetDepthOnDesign`.
    const callers = codeMatching(
      /\b(?:insertBody|generateKitchen|removePlacement|moveColumn|setCabinetDepth|setColumnWidth|replaceBody|swapBody)\b/u,
    );

    expect(callers).toEqual([
      "room/use-generation.ts",
      "store/configurator-store.ts",
      "store/whole-kitchen-apply.ts",
    ]);
  });

  it("builds a configurator store only in the store's own module and the server snapshot", () => {
    expect(codeMatching(/\bcreateConfiguratorStore\s*\(/u)).toEqual([
      "store/configurator-snapshot.tsx",
      "store/configurator-store.ts",
    ]);
  });

  it("writes the session store's state from nowhere outside the store module", () => {
    const writers = codeMatching(/\buseConfiguratorStore\.setState\s*\(/u);

    expect(writers).toEqual([]);
  });

  it("calls the guard once, in the one funnel every command result passes", () => {
    const store = withoutComments(readSource("store/configurator-store.ts"));

    expect(store.match(/refusedWhenLockedTypeAdded\s*\(/gu)).toHaveLength(1);
    const funnel =
      /const applyResult = [\s\S]*?refusedWhenLockedTypeAdded[\s\S]*?applyCommandResult\(/u;
    expect(store).toMatch(funnel);
  });

  it("applies a command result to the design from one place only", () => {
    const store = withoutComments(readSource("store/configurator-store.ts"));

    expect(store.match(/\bapplyCommandResult\s*\(/gu)).toHaveLength(1);
  });
});

describe("a result that adds a body the catalogue cannot place", () => {
  const BEFORE: Design = KITCHEN_L_DESIGN;
  const FIRST = BEFORE.placements[0];
  if (FIRST === undefined) throw new Error("the seeded design has no body");
  const GHOST: Design = {
    ...BEFORE,
    placements: [
      ...BEFORE.placements,
      {
        ...FIRST,
        id: "ghost",
        body: { ...FIRST.body, buildId: "ghost-cabinet" },
      },
    ],
  };
  const RESULT = {
    ok: true,
    design: GHOST,
    effect: { kind: "inserted", placementId: "ghost" },
  } as unknown as CommandResult;

  it("is refused while any type is locked, as the server's save refuses it, and said in words", () => {
    const refused = refusedWhenLockedTypeAdded({
      result: RESULT,
      before: BEFORE,
      lockedTypes: [PREMIUM_TYPE_ID],
      catalog: buildKitchenLBodyCatalog(600),
    });

    expect(refused.ok).toBe(false);
    if (refused.ok) return;
    expect(refused.design).toBe(BEFORE);
    expect(refused.reason.code).toBe("CABINET_TYPE_LOCKED");
    const sentence = resolveRejection(
      createTranslator({ locale: "ro", messages: roMessages }),
      refused.reason,
    );
    expect(sentence).not.toBe("");
    expect(sentence).not.toContain("ghost-cabinet");
  });

  it("is let through when nothing is locked: an organization that locks nothing is never made to judge", () => {
    const result = refusedWhenLockedTypeAdded({
      result: RESULT,
      before: BEFORE,
      lockedTypes: [],
      catalog: buildKitchenLBodyCatalog(600),
    });

    expect(result).toBe(RESULT);
  });
});
