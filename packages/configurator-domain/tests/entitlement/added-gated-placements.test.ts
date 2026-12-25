import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  KITCHEN_L_DESIGN,
  UNRESTRICTED_ENTITLEMENTS,
  addedGatedPlacements,
  freeConsumerEntitlements,
  lockedAdditionsOf,
  type BodyCatalog,
  type BodyDefinition,
  type Design,
  type EmptyColumn,
  type GatedAdditions,
} from "../../src/index.js";
import {
  addedUnder,
  designHolding,
  tiering,
} from "../support/entitlement-fixtures.js";

const PREMIUM = "tall-fridge-housing";
const OTHER_PREMIUM = "wall-lift";
const BASIC = "base-cabinet";
const NOTHING_ADDED: GatedAdditions = { premium: [], unresolved: [] };
const FREE = freeConsumerEntitlements(1);

const added = addedUnder(tiering(PREMIUM, OTHER_PREMIUM));

describe("a save that adds no premium placement", () => {
  it("adds nothing when the candidate is the stored design", () => {
    const stored = KITCHEN_L_DESIGN;

    expect(
      addedGatedPlacements({ stored, candidate: stored }, tiering("base-sink")),
    ).toEqual(NOTHING_ADDED);
  });

  it("adds nothing when a premium placement only moves", () => {
    const moved: Design = {
      ...KITCHEN_L_DESIGN,
      placements: KITCHEN_L_DESIGN.placements.map((placement) =>
        placement.id === "p0"
          ? { ...placement, alongMm: placement.alongMm + 50 }
          : placement,
      ),
    };

    expect(
      addedGatedPlacements(
        { stored: KITCHEN_L_DESIGN, candidate: moved },
        tiering("base-sink"),
      ),
    ).toEqual(NOTHING_ADDED);
  });

  it("adds nothing when a seeded body is rewritten to its catalogue equivalent", () => {
    expect(
      added(["base-sink-800"], ["base-sink"], tiering("base-sink")),
    ).toEqual(NOTHING_ADDED);
  });

  it("adds nothing when a premium placement is removed", () => {
    expect(added([PREMIUM, BASIC], [BASIC])).toEqual(NOTHING_ADDED);
  });

  it("adds nothing for a premium type named only by a column's depth provenance", () => {
    const provenance: EmptyColumn = {
      wall: "A",
      alongMm: 1000,
      widthMm: 600,
      y0Mm: 0,
      topMm: 720,
      depthMm: 600,
      depthFromBuildId: PREMIUM,
    };
    const stored = designHolding([BASIC]);
    const candidate: Design = {
      ...stored,
      emptyColumns: [provenance],
      columnExtents: [provenance],
    };

    expect(
      addedGatedPlacements({ stored, candidate }, tiering(PREMIUM)),
    ).toEqual(NOTHING_ADDED);
  });
});

describe("a save that adds premium placements", () => {
  it("adds one when a basic body is swapped into the premium type", () => {
    expect(added([BASIC, BASIC], [BASIC, PREMIUM]).premium).toEqual([
      { typeId: PREMIUM, count: 1 },
    ]);
  });

  it("adds two when two premium placements are inserted", () => {
    expect(added([BASIC], [BASIC, PREMIUM, PREMIUM]).premium).toEqual([
      { typeId: PREMIUM, count: 2 },
    ]);
  });

  it("adds only the new premium type when one premium type is removed and another inserted", () => {
    expect(added([PREMIUM, BASIC], [OTHER_PREMIUM, BASIC]).premium).toEqual([
      { typeId: OTHER_PREMIUM, count: 1 },
    ]);
  });

  it("adds only the count above the stored one", () => {
    expect(added([PREMIUM], [PREMIUM, PREMIUM, PREMIUM]).premium).toEqual([
      { typeId: PREMIUM, count: 2 },
    ]);
  });

  it("lists the additions sorted by type id whatever order they arrive in", () => {
    const sortedIds = [OTHER_PREMIUM, PREMIUM].sort();

    expect(
      added([], [PREMIUM, OTHER_PREMIUM]).premium.map(({ typeId }) => typeId),
    ).toEqual(sortedIds);
    expect(
      added([], [OTHER_PREMIUM, PREMIUM]).premium.map(({ typeId }) => typeId),
    ).toEqual(sortedIds);
  });

  it("adds nothing when the same design is judged with no premium type injected", () => {
    expect(added([BASIC], [BASIC, PREMIUM], tiering())).toEqual(NOTHING_ADDED);
  });
});

describe("a body the catalogue cannot place", () => {
  const UNKNOWN = "forged-body";

  it("adds nothing when both revisions hold it", () => {
    expect(added([UNKNOWN], [UNKNOWN, BASIC])).toEqual(NOTHING_ADDED);
  });

  it("adds one unresolved addition, by raw id, when only the candidate holds it", () => {
    expect(added([BASIC], [BASIC, UNKNOWN]).unresolved).toEqual([
      { typeId: UNKNOWN, count: 1 },
    ]);
  });

  it("adds nothing and does not throw when only the stored revision holds it", () => {
    expect(added([UNKNOWN, BASIC], [BASIC])).toEqual(NOTHING_ADDED);
  });

  it("counts a dangling equivalent as unresolved under its own raw id", () => {
    const dangling: BodyCatalog = new Map<string, BodyDefinition>([
      ["seeded", { catalogEquivalentId: "missing-row" } as BodyDefinition],
    ]);
    const additions = addedGatedPlacements(
      { stored: designHolding([]), candidate: designHolding(["seeded"]) },
      { catalog: dangling, tierOf: () => "basic" },
    );

    expect(additions.unresolved).toEqual([{ typeId: "seeded", count: 1 }]);
  });
});

describe("the additions an account is not allowed", () => {
  const additions: GatedAdditions = added(
    [BASIC],
    [BASIC, PREMIUM, "forged-body"],
  );

  it("are the premium and the unresolved ones for a free account", () => {
    expect(lockedAdditionsOf(additions, FREE)).toEqual([
      { typeId: "forged-body", count: 1 },
      { typeId: PREMIUM, count: 1 },
    ]);
  });

  it("are only the unresolved ones once premium is unlocked", () => {
    expect(lockedAdditionsOf(additions, UNRESTRICTED_ENTITLEMENTS)).toEqual([
      { typeId: "forged-body", count: 1 },
    ]);
  });

  it("are none when nothing was added", () => {
    expect(lockedAdditionsOf(NOTHING_ADDED, FREE)).toEqual([]);
  });

  it("are sorted by type id across the premium and unresolved lists", () => {
    const mixed = added([], ["zz-forged", PREMIUM, "aa-forged"]);

    expect(lockedAdditionsOf(mixed, FREE).map(({ typeId }) => typeId)).toEqual([
      "aa-forged",
      PREMIUM,
      "zz-forged",
    ]);
  });
});

describe("the count over any pair of revisions", () => {
  const POOL = [BASIC, "hood", "wall-cabinet", PREMIUM, OTHER_PREMIUM];
  const buildIds = fc.array(fc.constantFrom(...POOL), { maxLength: 12 });
  const countOf = (ids: readonly string[], typeId: string): number =>
    ids.filter((id) => id === typeId).length;
  const countAdded = (result: GatedAdditions, typeId: string): number =>
    result.premium.find((addition) => addition.typeId === typeId)?.count ?? 0;

  it("is the amount a type's count rises above the stored one, for every premium type", () => {
    fc.assert(
      fc.property(buildIds, buildIds, (stored, candidate) => {
        const result = added(stored, candidate);

        for (const typeId of [PREMIUM, OTHER_PREMIUM]) {
          expect(countAdded(result, typeId)).toBe(
            Math.max(0, countOf(candidate, typeId) - countOf(stored, typeId)),
          );
        }
        expect(result.unresolved).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it("is nothing when the candidate's premium bodies are a sub-multiset of the stored ones", () => {
    fc.assert(
      fc.property(
        buildIds,
        fc.array(fc.constantFrom(BASIC, "hood"), { maxLength: 6 }),
        fc.infiniteStream(fc.boolean()),
        (stored, extraBasic, keep) => {
          const keeps = keep[Symbol.iterator]();
          const candidate = [
            ...stored.filter(() => keeps.next().value === true),
            ...extraBasic,
          ];

          expect(added(stored, candidate)).toEqual(NOTHING_ADDED);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("rises by exactly k when k premium bodies are appended to a candidate that already holds the stored count", () => {
    fc.assert(
      fc.property(
        buildIds,
        buildIds,
        fc.integer({ min: 0, max: 5 }),
        (stored, extras, appended) => {
          const candidate = [...stored, ...extras];
          const before = countAdded(added(stored, candidate), PREMIUM);
          const grown = [
            ...candidate,
            ...Array<string>(appended).fill(PREMIUM),
          ];

          expect(countAdded(added(stored, grown), PREMIUM)).toBe(
            before + appended,
          );
        },
      ),
      { numRuns: 300 },
    );
  });

  it("does not depend on the order the placements are listed in", () => {
    fc.assert(
      fc.property(
        buildIds.chain((stored) =>
          fc.tuple(
            fc.constant(stored),
            fc.shuffledSubarray(stored, { minLength: stored.length }),
          ),
        ),
        buildIds.chain((candidate) =>
          fc.tuple(
            fc.constant(candidate),
            fc.shuffledSubarray(candidate, { minLength: candidate.length }),
          ),
        ),
        ([stored, shuffledStored], [candidate, shuffledCandidate]) => {
          expect(added(shuffledStored, shuffledCandidate)).toEqual(
            added(stored, candidate),
          );
        },
      ),
      { numRuns: 300 },
    );
  });
});
