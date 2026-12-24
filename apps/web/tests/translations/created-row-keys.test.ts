// M14 W6: the keys of the rows the dashboard created, the reservation of their namespace, and the book as a customer's page
// reads it. Covers A6-4 (a synthetic key is in no stored or published price book) and A6-6 (the grammar, the reservation
// gate and the audit-detail shape).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  SAMPLE_PRICE_BOOK,
  parsePriceBook,
  type DraftChange,
  type LinkedAccessoryRule,
  type PriceBook,
} from "@lemnaria/configurator-domain";
import { isMintedId } from "@lemnaria/persistence";

import type { ActiveDashboardState } from "@/lib/server/price-dashboard/dashboard-state";
import { planPublish } from "@/lib/server/price-dashboard/publish-plan";
import { readBookOf } from "@/lib/server/active-price-book";
import ro from "@/messages/ro.json";
import ru from "@/messages/ru.json";
import {
  authoredTextOf,
  CREATED_ROW_NAMESPACE,
  createdRowKeyOf,
  createdRowsOf,
  editableFieldsOf,
  isInCreatedRowNamespace,
  parseCreatedRowKey,
  withCreatedRowKeys,
} from "@/translations/created-row-keys";

import { catalogueLeaves } from "../support/catalogues";
import { LEMNARIA_ORGANIZATION_ID } from "../support/lemnaria-organization";

const SOURCE_ROOT = fileURLToPath(new URL("../../src/", import.meta.url));
const REPOSITORY_ROOT = new URL("../../../../", import.meta.url);

const TIER_ID = "ClassTier000000000001";
const MINTED_ACCESSORY_ID = "Accessory_000000-0001";

const CREATED_TIER = {
  ...SAMPLE_PRICE_BOOK.hardware.tiers[0],
  tierId: TIER_ID,
  ruleId: TIER_ID,
  name: "Clasa GTV",
  description: "Mecanisme simple",
  nameKey: undefined,
  descriptionKey: undefined,
};
const CREATED_ACCESSORY: LinkedAccessoryRule = {
  accessoryId: MINTED_ACCESSORY_ID,
  ruleId: `accessory.${MINTED_ACCESSORY_ID}`,
  linkedBuildId: "base-3drawer",
  perUnitMinor: 1_000,
  name: "Soclu luminos",
};

function bookWithCreatedRows(): PriceBook {
  return {
    ...SAMPLE_PRICE_BOOK,
    hardware: {
      ...SAMPLE_PRICE_BOOK.hardware,
      tiers: [...SAMPLE_PRICE_BOOK.hardware.tiers, CREATED_TIER],
    },
    linkedAccessories: [CREATED_ACCESSORY],
  } as PriceBook;
}

describe("the key of a created row", () => {
  it("is the reserved namespace, the row's minted id and one of two fields", () => {
    expect(createdRowKeyOf(TIER_ID, "name")).toBe(`createdRow.${TIER_ID}.name`);
    expect(parseCreatedRowKey(createdRowKeyOf(TIER_ID, "description"))).toEqual(
      { id: TIER_ID, field: "description" },
    );
  });

  it.each([
    ["a rule id", "createdRow.accessory.plinth-light.name"],
    [
      "an id that is one character short",
      `createdRow.${TIER_ID.slice(1)}.name`,
    ],
    ["an id that is one character long", `createdRow.${TIER_ID}x.name`],
    [
      "an id with a character no id has",
      `createdRow.${TIER_ID.slice(1)}!.name`,
    ],
    [
      "a field that is neither name nor description",
      `createdRow.${TIER_ID}.price`,
    ],
    ["a field written in other case", `createdRow.${TIER_ID}.Name`],
    ["a trailing segment", `createdRow.${TIER_ID}.name.extra`],
    ["a lookalike namespace", `createdRows.${TIER_ID}.name`],
    ["no namespace", `${TIER_ID}.name`],
    ["a newline after the key", `createdRow.${TIER_ID}.name\n`],
    ["a prototype name", "createdRow.__proto__.name"],
  ])("is refused for %s", (_what, key) => {
    expect(parseCreatedRowKey(key)).toBeUndefined();
  });

  it("is never built from anything but a minted id", () => {
    expect(() => createdRowKeyOf("accessory.plinth-light", "name")).toThrow();
    expect(() => createdRowKeyOf("", "name")).toThrow();
  });

  it("shares the store's own notion of a minted id, over a swept set of candidates", () => {
    const candidates = fc.oneof(
      fc.string({ minLength: 0, maxLength: 30 }),
      fc.stringMatching(/^[A-Za-z0-9_-]{15,27}$/),
    );
    fc.assert(
      fc.property(candidates, (candidate) => {
        const isBuilt =
          parseCreatedRowKey(`createdRow.${candidate}.name`) !== undefined;
        expect(isBuilt).toBe(isMintedId(candidate));
      }),
      { numRuns: 400 },
    );
  });

  it("is in the namespace by its prefix alone, so a malformed key is told from a deployed one", () => {
    expect(isInCreatedRowNamespace("createdRow.x")).toBe(true);
    expect(isInCreatedRowNamespace("createdRow")).toBe(false);
    expect(isInCreatedRowNamespace("brand")).toBe(false);
    expect(isInCreatedRowNamespace(undefined)).toBe(false);
  });
});

/** The reservation gate, as a function over a catalogue so it can be shown red on a copy: the names of every leaf and
 *  namespace of a catalogue that lies in the reserved namespace. */
function reservedLeavesOf(
  catalogue: Readonly<Record<string, unknown>>,
): string[] {
  return catalogueLeaves(catalogue)
    .map(([key]) => key)
    .filter((key) => key.split(".")[0] === CREATED_ROW_NAMESPACE);
}

describe("A6-6 the reserved namespace is in no file", () => {
  it("holds for both catalogues", () => {
    expect(reservedLeavesOf(ro)).toEqual([]);
    expect(reservedLeavesOf(ru)).toEqual([]);
    expect(Object.keys(ro)).not.toContain(CREATED_ROW_NAMESPACE);
    expect(Object.keys(ru)).not.toContain(CREATED_ROW_NAMESPACE);
  });

  it("turns red for a scratch copy of ro.json with one leaf under it", () => {
    const scratch = {
      ...ro,
      [CREATED_ROW_NAMESPACE]: { [TIER_ID]: { name: "A file's own word" } },
    };

    expect(reservedLeavesOf(scratch)).toEqual([`createdRow.${TIER_ID}.name`]);
  });
});

describe("N7 every created-row key fits an audit detail id", () => {
  function auditDetailIdShape(): RegExp {
    const source = readFileSync(
      new URL(
        "packages/configurator-domain/src/staff/dashboard-audit-action.ts",
        REPOSITORY_ROOT,
      ),
      "utf8",
    );
    const declaration = /const AUDIT_DETAIL_ID_SHAPE = \/(.+)\/;/.exec(source);
    if (declaration?.[1] === undefined) {
      throw new Error(
        "AUDIT_DETAIL_ID_SHAPE is no longer a regular-expression literal",
      );
    }
    return new RegExp(declaration[1]);
  }

  it("holds for the created rows of a book, whatever characters a minted id has", () => {
    const shape = auditDetailIdShape();
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9_-]{21}$/), (id) => {
        for (const field of ["name", "description"] as const) {
          expect(shape.test(createdRowKeyOf(id, field))).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("holds for the active book's own rows, the longest key included", () => {
    const shape = auditDetailIdShape();
    const keys = createdRowsOf(bookWithCreatedRows()).flatMap((row) =>
      editableFieldsOf(row).map((field) => createdRowKeyOf(row.id, field)),
    );

    expect(keys.length).toBeGreaterThanOrEqual(3);
    expect(keys.filter((key) => !shape.test(key))).toEqual([]);
  });
});

describe("which rows are created", () => {
  it("is every linked accessory and every hardware class with a minted id and no key, and nothing else", () => {
    const rows = createdRowsOf(bookWithCreatedRows());

    expect(rows.map(({ id, kind }) => ({ id, kind }))).toEqual([
      { id: TIER_ID, kind: "hardware" },
      { id: MINTED_ACCESSORY_ID, kind: "accessory" },
    ]);
  });

  it("is none for the shipped book: no shipped tier, brand rows included, is taken for a created one", () => {
    expect(createdRowsOf(SAMPLE_PRICE_BOOK)).toEqual([]);
  });

  it("offers a description only to a row that has one", () => {
    const rows = createdRowsOf(bookWithCreatedRows());
    const classRow = rows.find(({ kind }) => kind === "hardware");
    const accessoryRow = rows.find(({ kind }) => kind === "accessory");
    if (classRow === undefined || accessoryRow === undefined) {
      throw new Error("the book has a class and an accessory");
    }

    expect(editableFieldsOf(classRow)).toEqual(["name", "description"]);
    expect(editableFieldsOf(accessoryRow)).toEqual(["name"]);
    expect(authoredTextOf(accessoryRow, "description")).toBeNull();
  });
});

describe("the book as a customer's page reads it", () => {
  it("names the keys of a created hardware class, and leaves a shipped row, a brand row, an accessory and the input as they were", () => {
    const book = bookWithCreatedRows();
    const before = JSON.stringify(book);

    const rendered = withCreatedRowKeys(book);

    expect(JSON.stringify(book)).toBe(before);
    const tier = rendered.hardware.tiers.find(
      ({ tierId }) => tierId === TIER_ID,
    );
    expect(tier).toMatchObject({
      nameKey: `createdRow.${TIER_ID}.name`,
      descriptionKey: `createdRow.${TIER_ID}.description`,
    });
    // The pricing parser reads a created accessory's words as authored Romanian and refuses a key on it: its key is on
    // the priced line (`created-row-overlay.test.ts`), never in the book.
    expect(rendered.linkedAccessories).toEqual(book.linkedAccessories);
    expect(rendered.hardware.tiers.slice(0, -1)).toEqual(
      SAMPLE_PRICE_BOOK.hardware.tiers,
    );
    expect(rendered.material).toBe(book.material);
  });

  it("is the very book where there is nothing to name", () => {
    expect(withCreatedRowKeys(SAMPLE_PRICE_BOOK)).toBe(SAMPLE_PRICE_BOOK);
  });
});

/** Every source file under `src/`, as a path relative to it. */
function sourceFiles(directory = SOURCE_ROOT): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [relative(SOURCE_ROOT, path)] : [];
  });
}

describe("A6-4 a synthetic key is in no stored or published price book", () => {
  it("is carried by no book the dashboard reads, applies a draft to or publishes: those modules never import the key module", () => {
    const importers = sourceFiles().filter((file) =>
      readFileSync(join(SOURCE_ROOT, file), "utf8").includes(
        'created-row-keys"',
      ),
    );
    const dashboardSide = importers.filter(
      (file) =>
        file.startsWith("lib/server/price-dashboard/") &&
        file !== "lib/server/price-dashboard/new-kitchen-defaults.ts",
    );

    expect(dashboardSide).toEqual([]);
    for (const readPath of [
      "lib/server/active-price-book.ts",
      "lib/server/project-price-book.ts",
      "lib/server/price-book-test-seed.ts",
    ]) {
      expect(importers).not.toContain(readPath);
    }
    // And the two places that do name keys are the two that draw a book for a browser.
    expect(importers).toEqual(
      expect.arrayContaining([
        "lib/server/with-active-price-book.tsx",
        "lib/server/price-dashboard/new-kitchen-defaults.ts",
      ]),
    );
  });

  it("holds over a price publish: whatever created rows the stored book has, however a customer's page has read it, and whatever a row is renamed to, the book the dashboard publishes names no key", () => {
    const [shippedTier] = SAMPLE_PRICE_BOOK.hardware.tiers;
    if (shippedTier === undefined) throw new Error("the sample has a tier");
    const unkeyedTier = Object.fromEntries(
      Object.entries(shippedTier).filter(
        ([member]) => member !== "nameKey" && member !== "descriptionKey",
      ),
    );
    const idArbitrary = fc.stringMatching(/^[A-Za-z0-9]{21}$/);
    const idsArbitrary = fc.uniqueArray(idArbitrary, {
      minLength: 2,
      maxLength: 5,
    });
    let publishes = 0;
    let controls = 0;
    fc.assert(
      fc.property(
        idsArbitrary,
        fc.nat(),
        fc.string({ minLength: 1, maxLength: 20 }),
        (ids, pick, word) => {
          const [classId, ...accessoryIds] = ids;
          if (classId === undefined) return;
          const stored = {
            ...SAMPLE_PRICE_BOOK,
            hardware: {
              ...SAMPLE_PRICE_BOOK.hardware,
              tiers: [
                ...SAMPLE_PRICE_BOOK.hardware.tiers,
                {
                  ...unkeyedTier,
                  tierId: classId,
                  ruleId: classId,
                  name: "Clasa GTV",
                  description: "Mecanisme simple",
                },
              ],
            },
            linkedAccessories: accessoryIds.map((id) => ({
              ...CREATED_ACCESSORY,
              accessoryId: id,
              ruleId: `accessory.${id}`,
            })),
          };
          fc.pre(parsePriceBook(stored).ok);
          const version = {
            versionId: stored.version,
            book: stored,
          } as unknown as Parameters<typeof readBookOf>[0];

          // A customer's page reads the book for rendering, and the control shows the copy does name keys.
          const read = readBookOf(version, LEMNARIA_ORGANIZATION_ID);
          if (read === undefined) throw new Error("the book is readable");
          const rendered = withCreatedRowKeys(read);
          expect(JSON.stringify(rendered)).toContain(CREATED_ROW_NAMESPACE);
          controls += 1;

          // The dashboard reads the same stored book for itself, afterwards, and publishes a rename of a created row.
          const book = readBookOf(version, LEMNARIA_ORGANIZATION_ID);
          if (book === undefined) throw new Error("the book is readable");
          const targets = [
            { kind: "hardware", tierId: classId },
            ...accessoryIds.map((accessoryId) => ({
              kind: "accessory",
              accessoryId,
            })),
          ];
          const rename = {
            address: {
              kind: "created-row-text",
              item: targets[pick % targets.length],
              field: "name",
            },
            value: `Nume ${word.replaceAll(/\s+/g, " ").trim() || "x"}`,
          } as unknown as DraftChange;
          const plan = planPublish(
            {
              expectedDraftRevision: "1",
              expectedActiveSequence: 1,
              expectedAvailabilityRevision: "1",
              label: "L",
              note: "",
            },
            {
              version: { sequenceNumber: 1 },
              book,
              draft: { draftRevision: "1", changes: [rename] },
            } as unknown as ActiveDashboardState,
          );

          if (plan.kind !== "publish") return;
          publishes += 1;
          expect(JSON.stringify(plan.book)).not.toContain(
            CREATED_ROW_NAMESPACE,
          );
          expect(JSON.stringify(book)).not.toContain(CREATED_ROW_NAMESPACE);
        },
      ),
      { numRuns: 60 },
    );
    expect(controls, "the copy named keys in every run").toBeGreaterThan(0);
    expect(publishes, "the property reached a real publish").toBeGreaterThan(0);
  });

  it("is refused by the parser if a stored created accessory carries a key of its own", () => {
    const parsed = parsePriceBook({
      ...SAMPLE_PRICE_BOOK,
      linkedAccessories: [
        {
          ...CREATED_ACCESSORY,
          nameKey: createdRowKeyOf(MINTED_ACCESSORY_ID, "name"),
        },
      ],
    });

    expect(parsed.ok).toBe(false);
  });
});
