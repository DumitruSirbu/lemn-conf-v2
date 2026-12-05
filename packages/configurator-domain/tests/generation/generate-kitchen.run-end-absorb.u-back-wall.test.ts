// ADR 0167 Amendment C on a U's wall A, which runs between two corners. Its bodies are justified to the low end and
// its remainder stands at the high end, against the right corner assembly, so the absorb searches from the high end
// toward the low end and the run ends flush at the shell's own end. A large U's wall A carries a base row only (D7),
// so only the base widens. That nothing else moves, the corners included, is `what-moves`'s.
import { describe, expect, it, vi } from "vitest";

import { uShellFloorRuns } from "../../src/generation/shell-design.js";
import { isLargeU } from "../../src/generation/run-layout.js";
import { withoutTheRunEndAbsorb } from "../support/before-adr-0167-free-end-fill.js";
import {
  absorbedEndsOf,
  kitchenAt,
  LARGE_U_AT,
  lastEndMm,
  placementOfStep,
  plannedOn,
  SMALL_U_AT,
} from "../support/run-end-absorb-kitchens.js";

vi.mock("../../src/generation/run-end-absorb.js", async (importOriginal) => {
  const { withTheRunEndAbsorbSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheRunEndAbsorbSwitchable(await importOriginal());
});

describe("a U's wall A: the free end is the high end, against the right corner", () => {
  const live = kitchenAt(SMALL_U_AT);
  const baseline = withoutTheRunEndAbsorb(() => kitchenAt(SMALL_U_AT));
  const [end] = absorbedEndsOf(live);

  it("meets a remainder that moves a body toward the high end, which the witness needs", () => {
    expect(isLargeU(SMALL_U_AT.room)).toBe(false);
    expect(end?.wall).toBe("A");
    expect(end?.remainderMm).toBeGreaterThan(0);
    expect(end?.movedOutward.length).toBeGreaterThan(0);
  });

  it("moves exactly the bodies beyond the absorbing one, which is the nearest to the high end that could take it", () => {
    const before = plannedOn(baseline, "A");
    const absorbingIndex = before.findIndex(
      (body) => body.id === end?.absorbedBy,
    );

    expect(
      before.slice(absorbingIndex + 1).map((body) => body.id),
    ).toStrictEqual(end?.movedOutward);
  });

  it("ends the run flush against the right corner's reach, with the remainder spent", () => {
    const run = uShellFloorRuns(SMALL_U_AT.room, SMALL_U_AT.cabinetDepthMm).A;

    expect(lastEndMm(plannedOn(live, "A"))).toBe(run.endMm);
    expect(live.log.plan.remainderMm.A).toBe(0);
  });
});

describe("a large U's wall A carries the widened base alone (ADR 0167 D7)", () => {
  const live = kitchenAt(LARGE_U_AT);
  const baseline = withoutTheRunEndAbsorb(() => kitchenAt(LARGE_U_AT));
  const [end] = absorbedEndsOf(live);
  const base = placementOfStep(live, end?.absorbedBy ?? "");
  const wallRow = live.design.placements.filter(
    (placement) => placement.wall === "A" && placement.y0Mm > 0,
  );

  it("meets an absorb on wall A that moves the hob, which the witness needs", () => {
    expect(isLargeU(LARGE_U_AT.room)).toBe(true);
    expect(end).toMatchObject({ wall: "A", status: "absorbed" });
    expect(end?.movedOutward).toContain("hob");
  });

  it("widens the base by the remainder and leaves nothing standing above it", () => {
    const before = placementOfStep(baseline, end?.absorbedBy ?? "");

    expect(base?.body.widthMm).toBe(
      (before?.body.widthMm ?? 0) + (end?.remainderMm ?? 0),
    );
    expect(
      wallRow.filter((placement) => placement.alongMm === base?.alongMm),
    ).toStrictEqual([]);
  });

  it("keeps the wall row of wall A to the hood over the hob and the top cabinet over the hood", () => {
    const hob = placementOfStep(live, "hob");

    expect(wallRow.map((placement) => placement.alongMm)).toStrictEqual(
      wallRow.map(() => hob?.alongMm),
    );
    expect(wallRow.map((placement) => placement.body.buildId)).toContain(
      "hood",
    );
  });
});
