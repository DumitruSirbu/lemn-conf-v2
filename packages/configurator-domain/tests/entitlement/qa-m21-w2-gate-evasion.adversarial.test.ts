// W2-1 and W2-4 against a client that tries to get past the gate, and against inputs the happy path never builds:
// renamed or wrapped ids, structural look-alikes, duplicates, stored ids the catalogue no longer knows, empty
// designs, and the narrowed "appending k premium placements" claim. Expectations come from hand-written tables of what
// each raw id is, never from the rule's own resolver.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  INSERTABLE_BODY_DEFINITIONS,
  UNRESTRICTED_ENTITLEMENTS,
  addedGatedPlacements,
  buildKitchenLBodyCatalog,
  cabinetTierOf,
  freeConsumerEntitlements,
  lockedAdditionsOf,
  placementTierOf,
  resolveEntitlements,
  type BodyCatalog,
  type BodyDefinition,
  type CabinetTier,
  type CabinetTiering,
  type Design,
} from "../../src/index.js";
import {
  addedUnder,
  designHolding,
  tiering,
} from "../support/entitlement-fixtures.js";

const CATALOG = buildKitchenLBodyCatalog(600);
const INSERTABLE_IDS = INSERTABLE_BODY_DEFINITIONS.map(([buildId]) => buildId);
const PREMIUM = "base-sink";
const OTHER_PREMIUM = "wall-lift";
const BASIC = "base-cabinet";
const SEEDED_PREMIUM_LOOKALIKE = "base-sink-800";
const FREE = freeConsumerEntitlements(1);
const NOW_MS = Date.UTC(2026, 11, 25);
const EXPIRED_PASS = resolveEntitlements({
  organizationKind: "consumer",
  nowMs: NOW_MS,
  premiumPassExpiresAtMs: NOW_MS,
  freeNewKitchensPerDay: 1,
});

const added = addedUnder(tiering(PREMIUM, OTHER_PREMIUM));

describe("a premium id dressed up as something else is unresolved, and locked under every entitlement", () => {
  const disguises = [
    "Base-Sink",
    "BASE-SINK",
    " base-sink",
    "base-sink ",
    "base-sink\n",
    "base-sink\u0000",
    "base-sink\u200b",
    "base-sink-",
    "base_sink",
    "base-sink/",
    "x/base-sink",
    "ｂase-sink",
    "base-sink-800 ",
    "Base-Sink-800",
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    "",
  ];

  it.each(disguises)("treats %j as unresolved by its raw id", (disguise) => {
    expect(added([BASIC], [BASIC, disguise]).unresolved).toEqual([
      { typeId: disguise, count: 1 },
    ]);
    expect(added([BASIC], [BASIC, disguise]).premium).toEqual([]);
  });

  it.each(disguises)(
    "locks %j for the free account, the unrestricted one and a live pass alike",
    (disguise) => {
      const additions = added([BASIC], [BASIC, disguise]);
      const locked = [{ typeId: disguise, count: 1 }];
      const livePass = resolveEntitlements({
        organizationKind: "consumer",
        nowMs: NOW_MS,
        premiumPassExpiresAtMs: NOW_MS + 1,
        freeNewKitchensPerDay: 1,
      });

      expect(lockedAdditionsOf(additions, FREE)).toEqual(locked);
      expect(lockedAdditionsOf(additions, EXPIRED_PASS)).toEqual(locked);
      expect(lockedAdditionsOf(additions, livePass)).toEqual(locked);
      expect(lockedAdditionsOf(additions, UNRESTRICTED_ENTITLEMENTS)).toEqual(
        locked,
      );
    },
  );

  it("is not asked the tier lookup for any disguise", () => {
    const tierOf = vi.fn((): CabinetTier => "premium");

    for (const disguise of disguises) {
      placementTierOf(disguise, { catalog: CATALOG, tierOf });
    }

    expect(tierOf).not.toHaveBeenCalled();
  });

  it.each([
    ["an array wrapping a premium id", [PREMIUM]],
    ["an object whose text is a premium id", { toString: () => PREMIUM }],
    ["a number", 7],
    ["null", null],
    ["undefined", undefined],
  ])("treats %s as unresolved without throwing", (_, hostileId) => {
    const answer = placementTierOf(hostileId as string, tiering(PREMIUM));

    expect(answer.kind).toBe("unresolved");
  });

  it("counts a seeded look-alike of a premium row as that premium row, not as something free", () => {
    expect(added([BASIC], [BASIC, SEEDED_PREMIUM_LOOKALIKE]).premium).toEqual([
      { typeId: PREMIUM, count: 1 },
    ]);
  });

  it("counts the six structural corners a candidate adds as nothing, premium or unresolved", () => {
    const corners = [
      "base-corner-x-900",
      "base-corner-return-320",
      "wall-corner-return-570",
      "wall-corner-return-570-top",
      "wall-corner-x-900",
      "wall-corner-x-900-top",
    ];

    expect(added([], corners)).toEqual({ premium: [], unresolved: [] });
  });
});

describe("the tier lookup is only ever asked about a declared insertable id", () => {
  it("receives nothing but insertable ids across every catalogue entry at both depths", () => {
    const asked = new Set<string>();
    for (const depthMm of [600, 700]) {
      const catalog = buildKitchenLBodyCatalog(depthMm);
      const spy: CabinetTiering = {
        catalog,
        tierOf: (buildId) => {
          asked.add(buildId);
          return cabinetTierOf(buildId);
        },
      };
      for (const [buildId] of catalog) placementTierOf(buildId, spy);
    }

    expect([...asked].every((id) => INSERTABLE_IDS.includes(id))).toBe(true);
    expect(asked.size).toBeGreaterThan(0);
  });
});

describe("a catalogue that declares entries the shipped one does not", () => {
  const entry = (declared: Partial<BodyDefinition>): BodyDefinition =>
    declared as BodyDefinition;
  const catalogOf = (
    entries: Readonly<Record<string, Partial<BodyDefinition>>>,
  ): BodyCatalog =>
    new Map(Object.entries(entries).map(([id, d]) => [id, entry(d)]));
  const allPremium = (catalog: BodyCatalog): CabinetTiering => ({
    catalog,
    tierOf: () => "premium",
  });

  it("settles two entries that name each other as equivalents without looping", () => {
    const catalog = catalogOf({
      a: { catalogEquivalentId: "b" },
      b: { catalogEquivalentId: "a" },
    });

    expect(placementTierOf("a", allPremium(catalog))).toEqual({
      kind: "unresolved",
      buildId: "a",
    });
  });

  it("settles an entry that names itself as its equivalent without looping", () => {
    const catalog = catalogOf({ a: { catalogEquivalentId: "a" } });

    expect(placementTierOf("a", allPremium(catalog))).toEqual({
      kind: "unresolved",
      buildId: "a",
    });
  });

  it("keeps an insertable entry under its own id even when it also declares another entry as its equivalent", () => {
    const catalog = catalogOf({
      own: { insertable: true, catalogEquivalentId: "other" },
      other: { insertable: true },
    });

    expect(placementTierOf("own", allPremium(catalog))).toEqual({
      kind: "tiered",
      tier: "premium",
      typeId: "own",
    });
  });

  it("does not let a structural mark hide an insertable entry's premium tier", () => {
    const catalog = catalogOf({
      both: { insertable: true, structuralReason: "corner" },
    });

    expect(placementTierOf("both", allPremium(catalog))).toEqual({
      kind: "tiered",
      tier: "premium",
      typeId: "both",
    });
  });

  it("does not let a structural entry reach a premium equivalent that is not insertable", () => {
    const catalog = catalogOf({
      corner: { structuralReason: "corner", catalogEquivalentId: "row" },
      row: { structuralReason: "corner" },
    });

    expect(placementTierOf("corner", allPremium(catalog))).toEqual({
      kind: "unresolved",
      buildId: "corner",
    });
  });
});

describe("designs with nothing in them, and designs that repeat themselves", () => {
  it("adds nothing between two empty designs", () => {
    expect(added([], [])).toEqual({ premium: [], unresolved: [] });
  });

  it("adds nothing when the candidate is empty", () => {
    expect(added([PREMIUM, "forged"], [])).toEqual({
      premium: [],
      unresolved: [],
    });
  });

  it("counts everything in the candidate when the stored design is empty", () => {
    expect(added([], [PREMIUM, PREMIUM, "forged", BASIC])).toEqual({
      premium: [{ typeId: PREMIUM, count: 2 }],
      unresolved: [{ typeId: "forged", count: 1 }],
    });
  });

  it("counts a placement listed twice with one id as two bodies", () => {
    const stored = designHolding([PREMIUM]);
    const [only] = stored.placements;
    if (only === undefined) throw new Error("empty");
    const candidate: Design = {
      ...stored,
      placements: [only, only],
    };

    expect(
      addedGatedPlacements({ stored, candidate }, tiering(PREMIUM)).premium,
    ).toEqual([{ typeId: PREMIUM, count: 1 }]);
  });

  it("keys by body, never by placement id: the same id holding another type is an addition, a renamed id is not", () => {
    const stored = designHolding([BASIC, PREMIUM]);
    const swappedInPlace: Design = {
      ...stored,
      placements: stored.placements.map((placement, index) =>
        index === 0
          ? { ...placement, body: { ...placement.body, buildId: PREMIUM } }
          : placement,
      ),
    };
    const renamed: Design = {
      ...stored,
      placements: stored.placements.map((placement, index) =>
        index === 1 ? { ...placement, id: "renamed" } : placement,
      ),
    };

    expect(
      addedGatedPlacements(
        { stored, candidate: swappedInPlace },
        tiering(PREMIUM),
      ).premium,
    ).toEqual([{ typeId: PREMIUM, count: 1 }]);
    expect(
      addedGatedPlacements({ stored, candidate: renamed }, tiering(PREMIUM)),
    ).toEqual({ premium: [], unresolved: [] });
  });
});

describe("a stored revision that holds ids the catalogue does not know", () => {
  it("adds one when the candidate holds one more of the same unknown id", () => {
    expect(added(["old", BASIC], ["old", "old", BASIC]).unresolved).toEqual([
      { typeId: "old", count: 1 },
    ]);
  });

  it("adds one when the candidate swaps the unknown id for a different unknown id", () => {
    expect(added(["old"], ["other"]).unresolved).toEqual([
      { typeId: "other", count: 1 },
    ]);
  });

  it("adds nothing when the candidate holds fewer of the unknown id", () => {
    expect(added(["old", "old"], ["old"])).toEqual({
      premium: [],
      unresolved: [],
    });
  });

  it("does not let an unknown id in the stored design excuse a premium addition", () => {
    expect(added(["old"], ["old", PREMIUM]).premium).toEqual([
      { typeId: PREMIUM, count: 1 },
    ]);
  });
});

describe("the count over any pair of revisions, with unresolved ids in the pool", () => {
  const POOL = [
    BASIC,
    "hood",
    PREMIUM,
    OTHER_PREMIUM,
    SEEDED_PREMIUM_LOOKALIKE,
    "base-corner-x-900",
    "forged-a",
    "forged-b",
    "__proto__",
  ];
  const TYPE_OF = new Map([[SEEDED_PREMIUM_LOOKALIKE, PREMIUM]]);
  const typeOf = (id: string): string => TYPE_OF.get(id) ?? id;
  const buildIds = fc.array(fc.constantFrom(...POOL), { maxLength: 14 });
  const gate = (id: string): "premium" | "unresolved" | "free" => {
    if (id === PREMIUM || id === OTHER_PREMIUM || TYPE_OF.has(id)) {
      return "premium";
    }
    return id.startsWith("forged") || id === "__proto__"
      ? "unresolved"
      : "free";
  };
  const countOf = (
    ids: readonly string[],
    kind: "premium" | "unresolved",
    typeId: string,
  ): number =>
    ids.filter((id) => gate(id) === kind && typeOf(id) === typeId).length;
  const asCounts = (list: readonly { typeId: string; count: number }[]) =>
    Object.fromEntries(list.map(({ typeId, count }) => [typeId, count]));

  function expectedAdditions(
    stored: readonly string[],
    candidate: readonly string[],
    kind: "premium" | "unresolved",
  ): Record<string, number> {
    const typeIds = new Set(
      candidate.filter((id) => gate(id) === kind).map(typeOf),
    );
    const rises = [...typeIds]
      .map(
        (typeId) =>
          [
            typeId,
            countOf(candidate, kind, typeId) - countOf(stored, kind, typeId),
          ] as const,
      )
      .filter(([, rise]) => rise > 0);
    return Object.fromEntries(rises);
  }

  it("is the rise above the stored count for every premium type and every unresolved id", () => {
    fc.assert(
      fc.property(buildIds, buildIds, (stored, candidate) => {
        const result = added(stored, candidate);

        expect(asCounts(result.premium)).toEqual(
          expectedAdditions(stored, candidate, "premium"),
        );
        expect(asCounts(result.unresolved)).toEqual(
          expectedAdditions(stored, candidate, "unresolved"),
        );
      }),
      { numRuns: 400 },
    );
  });

  it("lists each answer once per type, with a positive count, in code-unit order", () => {
    fc.assert(
      fc.property(buildIds, buildIds, (stored, candidate) => {
        const result = added(stored, candidate);

        for (const list of [result.premium, result.unresolved]) {
          const ids = list.map(({ typeId }) => typeId);
          expect(new Set(ids).size).toBe(ids.length);
          expect(ids).toEqual([...ids].sort());
          expect(list.every(({ count }) => count > 0)).toBe(true);
        }
      }),
      { numRuns: 400 },
    );
  });

  it("answers a free account the premium and unresolved additions together, in one order, whatever the order of the lists", () => {
    fc.assert(
      fc.property(buildIds, buildIds, (stored, candidate) => {
        const locked = lockedAdditionsOf(added(stored, candidate), FREE);
        const ids = locked.map(({ typeId }) => typeId);

        expect(ids).toEqual([...ids].sort());
      }),
      { numRuns: 400 },
    );
  });

  it("rises by exactly k when k premium bodies are appended to a candidate that already holds at least the stored count", () => {
    fc.assert(
      fc.property(
        buildIds,
        buildIds,
        fc.integer({ min: 0, max: 5 }),
        (stored, extras, appended) => {
          const candidate = [...stored, ...extras];
          const grown = [
            ...candidate,
            ...Array<string>(appended).fill(PREMIUM),
          ];
          const risen = (ids: readonly string[]) =>
            asCounts(added(stored, ids).premium)[PREMIUM] ?? 0;

          expect(risen(grown)).toBe(risen(candidate) + appended);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("rises by max(0, held + k - stored) in general, so the plan's unconditional 'exactly k' is false below the stored count", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 0, max: 6 }),
        (storedCount, heldCount, appended) => {
          const stored = Array<string>(storedCount).fill(PREMIUM);
          const held = Array<string>(heldCount).fill(PREMIUM);
          const grown = [...held, ...Array<string>(appended).fill(PREMIUM)];
          const risen = (ids: readonly string[]) =>
            asCounts(added(stored, ids).premium)[PREMIUM] ?? 0;

          expect(risen(grown)).toBe(
            Math.max(0, heldCount + appended - storedCount),
          );
        },
      ),
      { numRuns: 200 },
    );
  });

  it("does not depend on which of the two revisions is listed in which order, with unresolved ids present", () => {
    fc.assert(
      fc.property(
        buildIds,
        buildIds,
        fc.nat(1000),
        (stored, candidate, turn) => {
          const shuffle = (ids: readonly string[]) => {
            const offset = ids.length === 0 ? 0 : turn % ids.length;
            return [...ids.slice(offset), ...ids.slice(0, offset)].reverse();
          };

          expect(added(shuffle(stored), shuffle(candidate))).toEqual(
            added(stored, candidate),
          );
        },
      ),
      { numRuns: 300 },
    );
  });
});
