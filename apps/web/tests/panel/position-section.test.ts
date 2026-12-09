// The *Poziție* row as a value (ADR 0191, DEVELOPMENT-SPEC §9): which button reads as the screen's left, which
// control is disabled and why, when *Extinde* exists at all, and what the panel says after an action.
//
// Every expectation about which wall side a button sends is written out as a literal below, never computed with
// `crossesOnScreen`: asking the mapping to check itself cannot fail.
//
// Expected sentences are read from the resolved `ro` content because `describePanel` takes `Content` and publishes
// resolved strings: there is no descriptor to assert on, and the wording itself is the catalogue's.
import type {
  DesignWall,
  ExtendOffer,
  MoveVerdict,
  PositionActions,
  RejectionDetail,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  describePanel,
  noticeWithConfirmation,
  type OpenPanel,
  type PositionSection,
} from "@/panel/panel-model";
import type { SaveStatus } from "@/persistence/save-coalescer";
import type { WriteAccess } from "@/store/configurator-store";

import { PAL_KITCHEN } from "../support/panel-material";
import { ro } from "../support/romanian-content";
import { occupiedMeta, offers } from "../support/selection-meta";

const LABEL = { kind: "bodyKind", bodyKind: "base_cabinet" } as const;

const NO_NEIGHBOUR: RejectionDetail = {
  code: "MOVE_NO_NEIGHBOUR",
  params: { label: LABEL },
};
const BESIDE_A_CORNER: RejectionDetail = {
  code: "MOVE_TOWARD_CORNER",
  params: { label: LABEL },
};

/** A code that sides facing no corner give too, so the code alone says nothing about a corner. */
const HOOD_OVERLAPS: RejectionDetail = {
  code: "MOVE_HOOD_OVERLAPS",
  params: { label: LABEL },
};
const WIDTH_DIFFERS_ACROSS_A_CORNER: RejectionDetail = {
  code: "MOVE_ACROSS_CORNER_WIDTH_DIFFERS",
  params: {
    label: LABEL,
    widthMm: 600,
    partnerWidthMm: 800,
    isPartnerEmpty: false,
  },
};

const AVAILABLE: MoveVerdict = { status: "available", acrossCorner: false };
const JUMP: MoveVerdict = { status: "available", acrossCorner: true };
const refused = (reason: RejectionDetail): MoveVerdict => ({
  status: "refused",
  reason,
  towardCorner: false,
});
/** A refusal the engine says was judged against a corner, whichever code it carries. */
const refusedFacingACorner = (reason: RejectionDetail): MoveVerdict => ({
  status: "refused",
  reason,
  towardCorner: true,
});

function offer(overrides: Partial<ExtendOffer> = {}): ExtendOffer {
  return {
    fundFrom: "left",
    fromMm: 600,
    toMm: 800,
    gapMm: 200,
    ...overrides,
  };
}

interface Case {
  readonly wall?: DesignWall;
  readonly cornerDirection?: "left" | "right";
  readonly actions?: PositionActions | undefined;
  readonly canWrite?: WriteAccess;
  readonly saveStatus?: SaveStatus;
  readonly isBodyProbeAttached?: boolean;
  readonly rejection?: RejectionDetail;
}

/** The lower side refused and the higher side free: asymmetric, so a swapped mapping reads as the wrong button. */
const LOWER_REFUSED: PositionActions = {
  move: { lower: refused(NO_NEIGHBOUR), higher: AVAILABLE },
};

function panelFor(testCase: Case): OpenPanel {
  const panel = describePanel({
    content: ro,
    material: PAL_KITCHEN,
    meta: occupiedMeta({ wall: testCase.wall ?? "A" }),
    ...(testCase.cornerDirection
      ? { direction: testCase.cornerDirection }
      : {}),
    offers: offers(3),
    rejection: testCase.rejection ?? null,
    widthOptions: [],
    buildableWidthSpanMm: undefined,
    positionActions: "actions" in testCase ? testCase.actions : LOWER_REFUSED,
    isBodyProbeAttached: testCase.isBodyProbeAttached ?? true,
    canWrite: testCase.canWrite ?? true,
    saveStatus: testCase.saveStatus ?? "idle",
  });
  if (panel.kind !== "open") throw new Error("expected an open panel");
  return panel;
}

function sectionFor(testCase: Case): PositionSection {
  const section = panelFor(testCase).sections.find(
    (candidate) => candidate.kind === "position",
  );
  if (section?.kind !== "position") throw new Error("expected a position row");
  return section;
}

describe("which wall side each screen button sends", () => {
  it.each([
    { wall: "A", cornerDirection: "left", screenLeft: "lower" },
    { wall: "A", cornerDirection: "right", screenLeft: "higher" },
    { wall: "B", cornerDirection: "left", screenLeft: "higher" },
    { wall: "B", cornerDirection: "right", screenLeft: "lower" },
    { wall: "C", cornerDirection: "left", screenLeft: "lower" },
    { wall: "C", cornerDirection: "right", screenLeft: "higher" },
  ] as const)(
    "wall $wall of a $cornerDirection-hand room: the screen's left is the $screenLeft side",
    ({ wall, cornerDirection, screenLeft }) => {
      const [left, right] = sectionFor({ wall, cornerDirection }).moves;
      const screenRight = screenLeft === "lower" ? "higher" : "lower";

      expect([left.screenSide, left.domainSide]).toEqual(["left", screenLeft]);
      expect([right.screenSide, right.domainSide]).toEqual([
        "right",
        screenRight,
      ]);
    },
  );

  it("takes each button's verdict from the side it sends, not from where it stands", () => {
    // `lower` is refused. On wall A of a left-hand room that is the screen's left button; on wall B it is the right.
    const onWallA = sectionFor({ wall: "A", cornerDirection: "left" }).moves;
    const onWallB = sectionFor({ wall: "B", cornerDirection: "left" }).moves;

    expect(onWallA.map((button) => button.isDisabled)).toEqual([true, false]);
    expect(onWallB.map((button) => button.isDisabled)).toEqual([false, true]);
  });

  it("defaults to a left-hand room, as the width section does", () => {
    const moves = sectionFor({ wall: "B" }).moves;

    expect(moves.map((button) => button.domainSide)).toEqual([
      "higher",
      "lower",
    ]);
  });
});

describe("a refused move", () => {
  it("is disabled, and carries the engine's own sentence in its accessible name", () => {
    const [left] = sectionFor({ wall: "A", cornerDirection: "left" }).moves;
    const sentence = ro.rejection(NO_NEIGHBOUR, "left", "A");

    expect(left.isDisabled).toBe(true);
    expect(left.reason).toBe(sentence);
    expect(left.accessibleName).toBe(
      ro.panel.position.blockedName(ro.panel.position.moveLeft, sentence),
    );
    expect(left.accessibleName).toContain(sentence);
  });

  it("is still published, never removed from the row", () => {
    const bothRefused: PositionActions = {
      move: {
        lower: refusedFacingACorner(BESIDE_A_CORNER),
        higher: refused(NO_NEIGHBOUR),
      },
    };

    const { moves } = sectionFor({ actions: bothRefused });

    expect(moves.map((button) => button.isDisabled)).toEqual([true, true]);
  });

  it("leaves a working move with no reason and the bare label as its name", () => {
    const [, right] = sectionFor({ wall: "A", cornerDirection: "left" }).moves;

    expect(right.isDisabled).toBe(false);
    expect(right).not.toHaveProperty("reason");
    expect(right.label).toBe(ro.panel.position.moveRight);
    expect(right.accessibleName).toBe(ro.panel.position.moveRight);
  });

  it("flags the neighbour a corner makes, and no other refusal", () => {
    const actions: PositionActions = {
      move: {
        lower: refusedFacingACorner(BESIDE_A_CORNER),
        higher: refused(NO_NEIGHBOUR),
      },
    };

    const [left, right] = sectionFor({
      wall: "A",
      cornerDirection: "left",
      actions,
    }).moves;

    expect([left.isBesideCorner, right.isBesideCorner]).toEqual([true, false]);
  });

  it.each([
    { name: "a jump over it", verdict: JUMP },
    {
      name: "a refusal of a jump for unequal widths",
      verdict: refusedFacingACorner(WIDTH_DIFFERS_ACROSS_A_CORNER),
    },
    {
      name: "a refusal whose code sides facing no corner give too",
      verdict: refusedFacingACorner(HOOD_OVERLAPS),
    },
  ])("flags the side facing the corner when it is $name", ({ verdict }) => {
    const actions: PositionActions = {
      move: { lower: verdict, higher: AVAILABLE },
    };

    const [left, right] = sectionFor({
      wall: "A",
      cornerDirection: "left",
      actions,
    }).moves;

    expect([left.isBesideCorner, right.isBesideCorner]).toEqual([true, false]);
  });

  it.each([
    { name: "unequal widths", reason: WIDTH_DIFFERS_ACROSS_A_CORNER },
    { name: "a hood overlap", reason: HOOD_OVERLAPS },
  ])(
    "does not flag a refusal for $name that the engine did not judge against a corner",
    ({ reason }) => {
      const actions: PositionActions = {
        move: { lower: refused(reason), higher: AVAILABLE },
      };

      const [left] = sectionFor({
        wall: "A",
        cornerDirection: "left",
        actions,
      }).moves;

      expect(left.isBesideCorner).toBe(false);
    },
  );

  it("does not flag an ordinary move that stays on its wall", () => {
    const [left, right] = sectionFor({
      wall: "A",
      cornerDirection: "left",
      actions: { move: { lower: AVAILABLE, higher: AVAILABLE } },
    }).moves;

    expect([left.isBesideCorner, right.isBesideCorner]).toEqual([false, false]);
  });
});

describe("Extinde", () => {
  const BOTH_SIDES: PositionActions = {
    move: { lower: AVAILABLE, higher: AVAILABLE },
    extend: {
      lower: offer({ fundFrom: "left", fromMm: 600, toMm: 800, gapMm: 200 }),
      higher: offer({ fundFrom: "right", fromMm: 600, toMm: 800, gapMm: 300 }),
    },
  };

  it("is labelled +N mm when the whole gap is spent", () => {
    const [left] = sectionFor({ actions: BOTH_SIDES }).extensions;

    expect(left?.label).toBe(ro.panel.position.extendAmount(200));
  });

  it("is labelled +N din G when the gap is wider than the cabinet can take", () => {
    const [, right] = sectionFor({ actions: BOTH_SIDES }).extensions;

    expect(right?.label).toBe(ro.panel.position.extendOfGap(200, 300));
  });

  it("is named with the mockup's sentence: the millimetres it adds and the width it reaches", () => {
    const [left, right] = sectionFor({ actions: BOTH_SIDES }).extensions;

    expect(left?.accessibleName).toBe(ro.panel.position.extendName(200, 800));
    expect(right?.accessibleName).toBe(ro.panel.position.extendName(200, 800));
  });

  it("names the width the column ends at, for the confirmation", () => {
    const [left] = sectionFor({ actions: BOTH_SIDES }).extensions;

    expect(left?.widthMm).toBe(800);
  });

  it("follows the screen: one offer on the higher side is the right button of wall A and the left of wall B", () => {
    const onlyHigher: PositionActions = {
      move: { lower: AVAILABLE, higher: AVAILABLE },
      extend: { higher: offer({ fundFrom: "right" }) },
    };

    const onWallA = sectionFor({ wall: "A", actions: onlyHigher }).extensions;
    const onWallB = sectionFor({ wall: "B", actions: onlyHigher }).extensions;

    expect(onWallA.map((button) => button.screenSide)).toEqual(["right"]);
    expect(onWallB.map((button) => button.screenSide)).toEqual(["left"]);
    expect(onWallA[0]?.domainSide).toBe("higher");
    expect(onWallB[0]?.domainSide).toBe("higher");
  });

  it("lists the screen's left offer first, whatever the wall", () => {
    const onWallB = sectionFor({ wall: "B", actions: BOTH_SIDES }).extensions;

    expect(
      onWallB.map((button) => [button.screenSide, button.domainSide]),
    ).toEqual([
      ["left", "higher"],
      ["right", "lower"],
    ]);
  });

  it("is absent, not disabled, where no gap abuts the column", () => {
    const noOffer: PositionActions = {
      move: { lower: AVAILABLE, higher: AVAILABLE },
      extend: {},
    };

    expect(sectionFor({ actions: noOffer }).extensions).toEqual([]);
  });

  it("is absent where the probe never attached, though the moves are judged", () => {
    const withoutExtend: PositionActions = {
      move: { lower: AVAILABLE, higher: AVAILABLE },
    };

    const section = sectionFor({ actions: withoutExtend });

    expect(section.extensions).toEqual([]);
    expect(section.moves).toHaveLength(2);
  });
});

describe("the row is one answer", () => {
  it("is absent when the engine had nothing to say, as for a void or before the scene's probe", () => {
    const sections = panelFor({ actions: undefined }).sections;

    expect(sections.map((section) => section.kind)).not.toContain("position");
  });

  it("stands above the replace list", () => {
    const kinds = panelFor({}).sections.map((section) => section.kind);

    expect(kinds.indexOf("position")).toBeGreaterThanOrEqual(0);
    expect(kinds.indexOf("position")).toBeLessThan(kinds.indexOf("replace"));
  });

  it("does not depend on whether the scene's probe is attached, only on the engine's answer", () => {
    const attached = sectionFor({ isBodyProbeAttached: true });
    const detached = sectionFor({ isBodyProbeAttached: false });

    expect(detached).toEqual(attached);
  });

  it("reads the same for the same selection and the same answer, in either shell", () => {
    const actions: PositionActions = {
      move: { lower: AVAILABLE, higher: refusedFacingACorner(BESIDE_A_CORNER) },
      extend: { lower: offer() },
    };

    expect(sectionFor({ actions })).toEqual(sectionFor({ actions }));
  });
});

describe("a browser that may not write", () => {
  const OFFERED: PositionActions = {
    move: { lower: AVAILABLE, higher: refused(NO_NEIGHBOUR) },
    extend: { lower: offer() },
  };

  const LOCKED_STATES = [
    {
      title: "a read-only view",
      state: { canWrite: false },
      reason: ro.panel.readOnlyReason,
    },
    {
      title: "a share view still checking its access",
      state: { canWrite: "checking" },
      reason: ro.panel.accessCheckingReason,
    },
    {
      title: "an access check that failed",
      state: { canWrite: "check-failed" },
      reason: ro.panel.accessUncheckableReason,
    },
    {
      title: "a write the server refused",
      state: { canWrite: true, saveStatus: "unauthorized" },
      reason: ro.panel.readOnlyReason,
    },
  ] as const;

  it.each(LOCKED_STATES)(
    "disables every move and every extension with the editability reason: $title",
    ({ state, reason }) => {
      const { moves, extensions } = sectionFor({ actions: OFFERED, ...state });
      const buttons = [...moves, ...extensions];

      expect(buttons).toHaveLength(3);
      for (const button of buttons) {
        expect(button.isDisabled).toBe(true);
        expect(button.reason).toBe(reason);
        expect(button.accessibleName).toContain(reason);
      }
    },
  );

  it("replaces the engine's sentence rather than adding to it", () => {
    const [, right] = sectionFor({
      wall: "A",
      cornerDirection: "left",
      actions: OFFERED,
      canWrite: false,
    }).moves;

    expect(right.reason).toBe(ro.panel.readOnlyReason);
    expect(right.accessibleName).not.toContain(
      ro.rejection(NO_NEIGHBOUR, "left", "A"),
    );
  });

  it("leaves a writable browser's working controls enabled", () => {
    const { moves, extensions } = sectionFor({ actions: OFFERED });

    expect(moves.map((button) => button.isDisabled)).toEqual([false, true]);
    expect(extensions.map((button) => button.isDisabled)).toEqual([false]);
  });
});

describe("the line that confirms an action", () => {
  function confirmationFor(
    outcome: Parameters<typeof noticeWithConfirmation>[2],
    testCase: Case = {},
  ) {
    return noticeWithConfirmation(panelFor(testCase), ro, outcome);
  }

  it("says nothing before anything was done", () => {
    expect(confirmationFor(undefined)).toBeUndefined();
  });

  it("names the side a move went to, with no way to undo it", () => {
    const notice = confirmationFor({
      kind: "move",
      screenSide: "left",
      acrossCorner: false,
    });

    expect(notice).toEqual({
      kind: "position-confirmation",
      tone: "info",
      message: ro.panel.position.confirmMovedLeft,
    });
    expect(notice).not.toHaveProperty("actions");
  });

  it("names the right side as the right", () => {
    const notice = confirmationFor({
      kind: "move",
      screenSide: "right",
      acrossCorner: false,
    });

    expect(notice?.message).toBe(ro.panel.position.confirmMovedRight);
  });

  it("adds the corner clause when the neighbour on that side is now a corner", () => {
    const besideCornerOnTheLeft: PositionActions = {
      move: { lower: refusedFacingACorner(BESIDE_A_CORNER), higher: AVAILABLE },
    };

    const notice = confirmationFor(
      { kind: "move", screenSide: "left", acrossCorner: false },
      { wall: "A", cornerDirection: "left", actions: besideCornerOnTheLeft },
    );

    expect(notice?.message).toBe(
      ro.panel.position.confirmMovedLeftBesideCorner,
    );
  });

  it("adds the corner clause on the side the corner is, not on the other", () => {
    const besideCornerOnTheLeft: PositionActions = {
      move: { lower: refusedFacingACorner(BESIDE_A_CORNER), higher: AVAILABLE },
    };

    const notice = confirmationFor(
      { kind: "move", screenSide: "right", acrossCorner: false },
      { wall: "A", cornerDirection: "left", actions: besideCornerOnTheLeft },
    );

    expect(notice?.message).toBe(ro.panel.position.confirmMovedRight);
  });

  it.each([
    {
      screenSide: "left",
      message: ro.panel.position.confirmMovedLeftAcrossCorner,
    },
    {
      screenSide: "right",
      message: ro.panel.position.confirmMovedRightAcrossCorner,
    },
  ] as const)(
    "says a jump went across the corner, to the $screenSide",
    ({ screenSide, message }) => {
      const notice = confirmationFor({
        kind: "move",
        screenSide,
        acrossCorner: true,
      });

      expect(notice?.message).toBe(message);
    },
  );

  it("puts the jump before the corner clause when the pressed side still faces the corner", () => {
    const stillBesideTheCorner: PositionActions = {
      move: { lower: refusedFacingACorner(BESIDE_A_CORNER), higher: AVAILABLE },
    };

    const notice = confirmationFor(
      { kind: "move", screenSide: "left", acrossCorner: true },
      { wall: "A", cornerDirection: "left", actions: stillBesideTheCorner },
    );

    expect(notice?.message).toBe(
      ro.panel.position.confirmMovedLeftAcrossCorner,
    );
  });

  it("does not read a jump off the section the move left behind", () => {
    const jumpOnThePressedSide: PositionActions = {
      move: { lower: JUMP, higher: AVAILABLE },
    };

    const notice = confirmationFor(
      { kind: "move", screenSide: "left", acrossCorner: false },
      { wall: "A", cornerDirection: "left", actions: jumpOnThePressedSide },
    );

    expect(notice?.message).toBe(
      ro.panel.position.confirmMovedLeftBesideCorner,
    );
  });

  it.each([
    { name: "a jump back over the corner", verdict: JUMP },
    {
      name: "a jump refused for unequal widths",
      verdict: refusedFacingACorner(WIDTH_DIFFERS_ACROSS_A_CORNER),
    },
    {
      name: "a refusal whose code sides facing no corner give too",
      verdict: refusedFacingACorner(HOOD_OVERLAPS),
    },
  ])(
    "still says an ordinary move ended beside the corner when that side now offers $name",
    ({ verdict }) => {
      const actions: PositionActions = {
        move: { lower: verdict, higher: AVAILABLE },
      };

      const notice = confirmationFor(
        { kind: "move", screenSide: "left", acrossCorner: false },
        { wall: "A", cornerDirection: "left", actions },
      );

      expect(notice?.message).toBe(
        ro.panel.position.confirmMovedLeftBesideCorner,
      );
    },
  );

  it.each([
    { name: "unequal widths", reason: WIDTH_DIFFERS_ACROSS_A_CORNER },
    { name: "a hood overlap", reason: HOOD_OVERLAPS },
  ])(
    "adds no corner clause when that side's refusal for $name was not judged against a corner",
    ({ reason }) => {
      const actions: PositionActions = {
        move: { lower: refused(reason), higher: AVAILABLE },
      };

      const notice = confirmationFor(
        { kind: "move", screenSide: "left", acrossCorner: false },
        { wall: "A", cornerDirection: "left", actions },
      );

      expect(notice?.message).toBe(ro.panel.position.confirmMovedLeft);
    },
  );

  it("states the width an extension ended at", () => {
    const notice = confirmationFor({ kind: "extend", widthMm: 800 });

    expect(notice?.message).toBe(ro.panel.position.confirmExtended(800));
  });

  it("yields to a notice the panel already has: a locked panel outranks good news", () => {
    const locked = panelFor({ canWrite: false });

    const notice = noticeWithConfirmation(locked, ro, {
      kind: "move",
      screenSide: "left",
      acrossCorner: false,
    });

    expect(notice).toBe(locked.notice);
    expect(notice?.kind).toBe("read-only");
  });

  it("yields to a refusal the store raised, which says the opposite", () => {
    const refusedView = panelFor({ rejection: NO_NEIGHBOUR });

    const notice = noticeWithConfirmation(refusedView, ro, {
      kind: "move",
      screenSide: "left",
      acrossCorner: false,
    });

    expect(refusedView.sections.map(({ kind }) => kind)).toContain("rejection");
    expect(notice).toBeUndefined();
  });

  it("yields to a save that failed", () => {
    const failed = panelFor({ saveStatus: "error" });

    const notice = noticeWithConfirmation(failed, ro, {
      kind: "extend",
      widthMm: 800,
    });

    expect(notice?.kind).toBe("save-failed");
  });
});
