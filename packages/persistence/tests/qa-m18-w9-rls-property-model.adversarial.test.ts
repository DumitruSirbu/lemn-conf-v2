// Adversarial QA of W9-1's checker (the M18 W9 plan, D9 and the QA charge: "W9-1's model checker unable to fail").
// Offline. Each arm is a trace the checker must refuse and `rls-property-model.test.ts` did not pin: mutating the
// checker (fk refusal accepted for any code, `organizations` accepted under a viewpoint that is not A's, A's own rows
// lost on a distinct-organization read) left the existing file green.
import { describe, expect, it } from "vitest";

import {
  checkObservation,
  checkTrace,
  initialModel,
} from "./support/rls-property-model.js";
import type {
  ModelState,
  Observation,
  RowsSeen,
} from "./support/rls-property-model.js";

const ORGANIZATION_A = 10;
const OWN_ROWS = 3;
const PLANTED: RowsSeen = { count: 2, digest: "planted" };

function model(): ModelState {
  return initialModel(
    ORGANIZATION_A,
    [
      { table: "parents", a: OWN_ROWS, b: PLANTED, c: PLANTED },
      { table: "children", a: OWN_ROWS, b: PLANTED, c: PLANTED },
    ],
    new Map([["parents", ["children"]]]),
  );
}

function violationsOf(trace: readonly Observation[]): string[] {
  return checkTrace(model(), trace);
}

describe("a delete under A that fails is tolerated only when a foreign key refused it", () => {
  it.each(["42501", "22012", "40001", "57014", "42P01", "25P02"])(
    "reports an unscoped delete under A that failed with %s",
    (code) => {
      const violations = violationsOf([
        {
          kind: "write",
          table: "parents",
          verb: "delete",
          viewpoint: "A",
          outcome: { status: "failed", code, message: "refused" },
        },
      ]);

      expect(violations).toHaveLength(1);
    },
  );

  it("takes an unscoped delete under A refused by a foreign key (23503) as no violation: the control", () => {
    expect(
      violationsOf([
        {
          kind: "write",
          table: "parents",
          verb: "delete",
          viewpoint: "A",
          outcome: { status: "failed", code: "23503", message: "fk" },
        },
      ]),
    ).toEqual([]);
  });
});

describe("a distinct-organization read is held to A's own organization under A's context alone", () => {
  it.each(["none", "empty", "B", "C"] as const)(
    "reports a read of the organizations under %s's viewpoint, even when only A's id is named",
    (viewpoint) => {
      const violations = violationsOf([
        {
          kind: "organizations",
          table: "parents",
          viewpoint,
          ids: [ORGANIZATION_A],
        },
      ]);

      expect(violations).toHaveLength(1);
    },
  );

  it("reports A's context seeing no organization at all while the model holds A's rows", () => {
    expect(
      violationsOf([
        { kind: "organizations", table: "parents", viewpoint: "A", ids: [] },
      ]),
    ).toHaveLength(1);
  });

  it("takes A's context seeing exactly A's organization as no violation: the control", () => {
    expect(
      violationsOf([
        {
          kind: "organizations",
          table: "parents",
          viewpoint: "A",
          ids: [ORGANIZATION_A],
        },
      ]),
    ).toEqual([]);
  });

  it("reports an organization that is neither A nor named B or C, as well as B's", () => {
    expect(
      violationsOf([
        {
          kind: "organizations",
          table: "parents",
          viewpoint: "A",
          ids: [ORGANIZATION_A, 2],
        },
      ]),
    ).toHaveLength(1);
  });
});

describe("the checker refuses what it can no longer reason about", () => {
  it("throws for a table the model does not hold, rather than passing it", () => {
    expect(() =>
      checkObservation(model(), {
        kind: "count",
        table: "unplanted",
        viewpoint: "A",
        rows: 0,
      }),
    ).toThrow(/holds no table/);
  });

  it("reports a bystander read of a table whose planted digest differs in digest alone", () => {
    expect(
      violationsOf([
        {
          kind: "bystander",
          table: "parents",
          of: "B",
          viewpoint: "B",
          seen: { count: PLANTED.count, digest: "moved" },
        },
      ]),
    ).toEqual(["parents: B's rows changed (digest moved)"]);
  });

  it("reports a bystander read of a table whose count alone differs", () => {
    expect(
      violationsOf([
        {
          kind: "bystander",
          table: "parents",
          of: "C",
          viewpoint: "C",
          seen: { count: PLANTED.count + 1, digest: PLANTED.digest },
        },
      ]),
    ).toEqual([
      `parents: C holds ${String(PLANTED.count + 1)} rows, planted ${String(PLANTED.count)}`,
    ]);
  });

  it("does not let a delete of a child's parent excuse a leak into the parent itself", () => {
    const violations = violationsOf([
      {
        kind: "write",
        table: "parents",
        verb: "delete",
        viewpoint: "A",
        outcome: { status: "affected", rows: OWN_ROWS },
      },
      { kind: "count", table: "parents", viewpoint: "A", rows: 1 },
    ]);

    expect(violations).toHaveLength(1);
  });
});
