// The audit store's resolution of a preset row's preset (ADR 0186 d5, ADR 0173 F5). The row holds an id and the page
// resolves the name, so what is under attack is the join (which columns, on what, for which rows), the name rule applied
// to what the table holds, the facts a generated name is made of, and the two stores (Neon over the mocked driver, and
// the fake) agreeing on all of it.
import {
  FinishSchema,
  PRESET_AUDIT_ACTIONS,
  STAFF_AUDIT_ACTIONS,
  isShowablePresetName,
  readStaffAuditEntry,
} from "@lemnaria/configurator-domain";
import type {
  PresetAuditAction,
  PresetShape,
  StaffAuditEntry,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeSessionStore } from "../src/fake-session-store.js";
import { FakeStaffAuditStore } from "../src/fake-staff-audit-store.js";
import type { StaffAuditDirectoryPreset } from "../src/fake-staff-audit-store.js";
import { NeonStaffAuditStore } from "../src/neon-staff-audit-store.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { presetRefOf } from "../src/staff-audit-store.js";
import type {
  StaffAuditPageRequest,
  StaffAuditPageRow,
  StaffAuditRecord,
  StaffAuditStoreError,
} from "../src/staff-audit-store.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  queryDriver,
  resetQueryDriver,
  type SentQuery,
} from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

const PRESET_ID = "P".repeat(21);
const ACTOR_ID = "A".repeat(21);
const EVENT_ID = "E".repeat(21);
const DESIGN_ID = "D".repeat(21);
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const SESSION_HASH = "a".repeat(64);
const PALETTE_FINISH = { kind: "palette-entry", entryId: "pal.antracit" };
const FREE_FINISH = { kind: "free-colour", value: "#b8c4a1" };

const DETAIL_OF: Readonly<Record<PresetAuditAction, Record<string, unknown>>> =
  {
    "preset-hidden": { presetId: PRESET_ID },
    "preset-shown": { presetId: PRESET_ID },
    "preset-moved": { presetId: PRESET_ID, from: 3, to: 1 },
    "preset-edited": { presetId: PRESET_ID },
    "preset-deleted": { presetId: PRESET_ID, from: 2 },
    "preset-made-from-kitchen": { presetId: PRESET_ID },
  };

const NON_PRESET_ACTIONS = STAFF_AUDIT_ACTIONS.filter(
  (action) => !(PRESET_AUDIT_ACTIONS as readonly string[]).includes(action),
);

const VALID_DETAIL_OF_NON_PRESET: Readonly<Record<string, unknown>> = {
  "status-changed": { from: "new", to: "closed" },
  "kitchens-listed": {
    segment: "sent",
    status: null,
    page: 1,
    rowCount: 3,
    hasSearch: false,
  },
  "audit-viewed": {
    page: 1,
    rowCount: 3,
    hasActorFilter: false,
    hasActionFilter: false,
    hasDateFilter: false,
  },
  "kitchen-viewed-3d": { version: "sent" },
  "price-draft-changed": { changeKind: "depth-rule" },
  "price-draft-reverted": { changeKind: "provisional", revertedCount: 1 },
  "price-bulk-changed": {
    scope: "all",
    percent: 3,
    ruleCount: 1,
    amountCount: 2,
  },
  "price-published": { sequenceNumber: 1, changeCount: 1, provisional: false },
  "price-restored-to-draft": { fromSequenceNumber: 1, changeCount: 1 },
  "catalogue-item-active-changed": {
    itemKind: "material",
    itemId: "material.painted-mdf",
    active: true,
    availabilityRevision: "1",
  },
  "kitchen-defaults-saved": { changedFields: ["finish"] },
  "kitchen-seen": {},
  "price-catalogue-viewed": { section: "history" },
  "translation-draft-changed": { locale: "ro", kind: "set", key: "room.title" },
  "translation-published": { sequenceNumber: 2, changeCount: 1 },
  "translation-restored-to-draft": { fromSequenceNumber: 1 },
};

const WALL_COUNT_OF: Readonly<Record<PresetShape, number>> = {
  linear: 1,
  L: 2,
  U: 3,
};

function normalised(statement: SentQuery): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

function aPageRequest(
  overrides: Partial<StaffAuditPageRequest> = {},
): StaffAuditPageRequest {
  return {
    actorAccountId: null,
    action: null,
    occurredFrom: null,
    occurredBefore: null,
    page: 1,
    ...overrides,
  };
}

function newNeonStore(): NeonStaffAuditStore {
  return new NeonStaffAuditStore(
    openScopedExecutor(FAKE_ORGANIZATION_A, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** What the page's SQL returns for a preset row: the event's columns and the seven joined ones, null when no preset. */
function neonRow(
  action: string,
  detail: unknown,
  preset: StaffAuditDirectoryPreset | undefined,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const [wallA = null, wallB = null, wallC = null] = preset?.wallsMm ?? [];
  return {
    total: 1,
    id: EVENT_ID,
    occurred_ms: String(Date.parse("2026-11-15T09:00:00.000Z")),
    action,
    detail,
    actor_account_id: ACTOR_ID,
    actor_email: "staff@example.com",
    actor_name: null,
    subject_account_id: null,
    subject_email: null,
    subject_name: null,
    design_id: null,
    design_name: null,
    client_account_id: null,
    client_email: null,
    client_name: null,
    preset_id: preset === undefined ? null : PRESET_ID,
    preset_typed_name: preset?.typedName ?? null,
    preset_shape: preset?.shape ?? null,
    preset_wall_a_mm: wallA,
    preset_wall_b_mm: wallB,
    preset_wall_c_mm: wallC,
    preset_finish: preset?.finish ?? null,
    ...overrides,
  };
}

async function neonPageOf(rows: unknown): Promise<StaffAuditPageRow[]> {
  resetQueryDriver();
  answerQueryWith(rows);
  return [
    ...(await newNeonStore().page(aPageRequest(), "sent-or-owned")).events,
  ];
}

async function fakePageOf(
  action: string,
  detail: unknown,
  preset: StaffAuditDirectoryPreset | undefined,
): Promise<StaffAuditPageRow[]> {
  const now = () => new Date("2026-11-15T09:00:00.000Z");
  const sessions = new FakeSessionStore(FAKE_ORGANIZATION_A, {
    now,
    accountOf: () => undefined,
    passwordHashOf: () => undefined,
    passwordChangedAtOf: () => undefined,
  });
  const fake = new FakeStaffAuditStore(FAKE_ORGANIZATION_A, {
    now,
    sessions,
    directory: {
      accountOf: () => undefined,
      designOf: () => undefined,
      presetOf: (presetId) => (presetId === PRESET_ID ? preset : undefined),
    },
  });
  fake.plant({
    id: EVENT_ID,
    occurredAt: now(),
    actorAccountId: ACTOR_ID,
    action,
    designId: null,
    subjectAccountId: null,
    detail: detail as Record<string, unknown> | null,
  });
  return [...(await fake.page(aPageRequest(), "sent-or-owned")).events];
}

const arbitraryShape = fc.constantFrom<PresetShape>("linear", "L", "U");

const arbitraryPresetColumns = arbitraryShape.chain((shape) =>
  fc.record({
    typedName: fc.oneof(
      fc.constant(null),
      fc.string({ maxLength: 90, unit: "grapheme" }),
      fc.string({ maxLength: 90, unit: "binary" }),
      fc.stringMatching(/^[A-Za-z0-9 ]{0,85}$/),
    ),
    shape: fc.constant(shape),
    wallsMm: fc.array(fc.integer({ min: 1, max: 100_000 }), {
      minLength: WALL_COUNT_OF[shape],
      maxLength: WALL_COUNT_OF[shape],
    }),
    finish: fc.oneof(
      fc.constant(null),
      fc.constant(PALETTE_FINISH),
      fc.constant(FREE_FINISH),
      fc.jsonValue(),
    ),
  }),
);

describe("the facts of a preset's name, whatever its columns hold (presetRefOf)", () => {
  it("never throws, carries the id it was given, and names with exactly one of a typed name or facts", () => {
    fc.assert(
      fc.property(arbitraryPresetColumns, (columns) => {
        const ref = presetRefOf(PRESET_ID, columns);

        expect(ref.id).toBe(PRESET_ID);
        expect(ref.name !== null).toBe(isShowablePresetName(columns.typedName));
        expect((ref.name === null) === (ref.nameFacts !== null)).toBe(true);
        if (ref.name !== null) expect(ref.name).toBe(columns.typedName);
      }),
      { numRuns: 2000 },
    );
  });

  it("holds the shape, the walls in order, and a finish only when FinishSchema reads it as one", () => {
    fc.assert(
      fc.property(arbitraryPresetColumns, (columns) => {
        const ref = presetRefOf(PRESET_ID, { ...columns, typedName: null });
        const parsed = FinishSchema.safeParse(columns.finish);

        expect(ref.nameFacts?.shape).toBe(columns.shape);
        expect(ref.nameFacts?.wallsMm).toEqual(columns.wallsMm);
        expect(ref.nameFacts?.finish).toEqual(
          parsed.success ? parsed.data : undefined,
        );
      }),
      { numRuns: 1000 },
    );
  });

  it("holds a copy of the walls, so the caller's array and the ref's do not share a fate", () => {
    const walls = [3200, 2400];

    const ref = presetRefOf(PRESET_ID, {
      typedName: null,
      shape: "L",
      wallsMm: walls,
      finish: null,
    });
    walls.push(1);

    expect(ref.nameFacts?.wallsMm).toEqual([3200, 2400]);
  });

  it("leaves nothing but the finish's own members on the facts, whatever else the column holds", () => {
    const hostile = {
      kind: "free-colour",
      value: "#b8c4a1",
      note: "SECRET-IN-FINISH",
    };

    const ref = presetRefOf(PRESET_ID, {
      typedName: null,
      shape: "linear",
      wallsMm: [3600],
      finish: hostile,
    });

    expect(JSON.stringify(ref)).not.toContain("SECRET-IN-FINISH");
  });

  it("gives a missing preset neither a name nor facts, for any id", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9_-]{21}$/), (id) => {
        expect(presetRefOf(id, undefined)).toEqual({
          id,
          name: null,
          nameFacts: null,
        });
      }),
    );
  });

  const NAME_CASES: readonly (readonly [string, unknown, boolean])[] = [
    ["a plain name", "Bucatarie mica", true],
    ["a name with diacritics in NFC", "Café Zoë", true],
    ["the same diacritics in NFD", "Café Zoë".normalize("NFD"), false],
    ["exactly 80 characters", "a".repeat(80), true],
    ["81 characters", "a".repeat(81), false],
    ["80 astral characters (160 UTF-16 units)", "\u{1F600}".repeat(80), true],
    ["81 astral characters", "\u{1F600}".repeat(81), false],
    ["the empty string", "", false],
    ["only a space", " ", false],
    ["a leading space", " Ana", false],
    ["a trailing space", "Ana ", false],
    ["a trailing no-break space", "Ana ", false],
    ["a right-to-left override inside", "An‮a", false],
    ["a left-to-right isolate inside", "An⁦a", false],
    ["an Arabic letter mark inside", "An؜a", false],
    ["a zero-width space inside", "An​a", false],
    ["a soft hyphen inside", "An­a", false],
    ["a line feed inside", "An\na", false],
    ["a tab inside", "An\ta", false],
    ["a NUL inside", "An\u0000a", false],
    ["a lone surrogate inside", "An\uD800a", false],
    ["a line separator inside", "An a", false],
    ["a name that is a number, not text", 7, false],
    ["a name that is an object", { toString: () => "Ana" }, false],
    ["null", null, false],
  ];

  it.each(NAME_CASES)(
    "reads %s as a typed name or as facts exactly as the name rule says",
    (_label, typedName, isShown) => {
      const ref = presetRefOf(PRESET_ID, {
        typedName: typedName as string | null,
        shape: "linear",
        wallsMm: [3600],
        finish: null,
      });

      expect(ref.name !== null).toBe(isShown);
      expect(ref.nameFacts !== null).toBe(!isShown);
    },
  );

  it.each([
    ["a finish of a kind nobody wrote", { kind: "gradient" }],
    ["a palette entry with no id", { kind: "palette-entry" }],
    [
      "a free colour that is not six hex digits",
      { kind: "free-colour", value: "#fff" },
    ],
    [
      "a free colour in upper case in the wrong form",
      { kind: "free-colour", value: "b8c4a1" },
    ],
    ["a JSON string", "white"],
    ["a number", 3],
    ["an array", [PALETTE_FINISH]],
    ["undefined (a column the driver did not return)", undefined],
  ])("drops %s from the facts and still names the preset", (_label, finish) => {
    const ref = presetRefOf(PRESET_ID, {
      typedName: null,
      shape: "linear",
      wallsMm: [3600],
      finish,
    });

    expect(ref.nameFacts).toEqual({
      shape: "linear",
      wallsMm: [3600],
      finish: undefined,
    });
  });

  it.each([
    ["a palette entry", PALETTE_FINISH],
    ["a free colour", FREE_FINISH],
  ])("keeps %s in the facts", (_label, finish) => {
    const ref = presetRefOf(PRESET_ID, {
      typedName: null,
      shape: "linear",
      wallsMm: [3600],
      finish,
    });

    expect(ref.nameFacts?.finish).toEqual(finish);
  });
});

describe("the walls of a room, from the three columns the page selects", () => {
  async function factsFor(
    shape: PresetShape,
    walls: readonly [number | null, number | null, number | null],
  ) {
    const events = await neonPageOf([
      neonRow(
        "preset-hidden",
        DETAIL_OF["preset-hidden"],
        { typedName: null, shape, wallsMm: [], finish: null },
        {
          preset_wall_a_mm: walls[0],
          preset_wall_b_mm: walls[1],
          preset_wall_c_mm: walls[2],
        },
      ),
    ]);
    return events[0]?.preset?.nameFacts;
  }

  it("is one wall for a straight room", async () => {
    expect((await factsFor("linear", [3600, null, null]))?.wallsMm).toEqual([
      3600,
    ]);
  });

  it("is two walls for an L, in the order A then B", async () => {
    expect((await factsFor("L", [3200, 2400, null]))?.wallsMm).toEqual([
      3200, 2400,
    ]);
  });

  it("is three walls for a U, in the order A, B, C and not by size", async () => {
    expect((await factsFor("U", [1000, 9000, 5000]))?.wallsMm).toEqual([
      1000, 9000, 5000,
    ]);
  });

  it("reads walls for every shape alike in Neon and in the fake (property)", async () => {
    await fc.assert(
      fc.asyncProperty(arbitraryPresetColumns, async (columns) => {
        const detail = DETAIL_OF["preset-edited"];

        const [neon] = await neonPageOf([
          neonRow("preset-edited", detail, columns),
        ]);
        const [fake] = await fakePageOf("preset-edited", detail, columns);

        expect(neon?.preset).toEqual(fake?.preset);
        expect(neon?.reading).toEqual(fake?.reading);
      }),
      { numRuns: 400 },
    );
  });
});

describe("which rows the page resolves a preset for", () => {
  const LIVE: StaffAuditDirectoryPreset = {
    typedName: "Typed name C",
    shape: "linear",
    wallsMm: [3600],
    finish: null,
  };

  it.each(PRESET_AUDIT_ACTIONS)(
    "resolves the preset of a valid %s row, in Neon and in the fake alike",
    async (action) => {
      const detail = DETAIL_OF[action];

      const [neon] = await neonPageOf([neonRow(action, detail, LIVE)]);
      const [fake] = await fakePageOf(action, detail, LIVE);

      expect(neon?.preset).toEqual({
        id: PRESET_ID,
        name: "Typed name C",
        nameFacts: null,
      });
      expect(fake?.preset).toEqual(neon?.preset);
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "gives a valid %s row whose preset is gone a null name and no facts, in Neon and in the fake alike",
    async (action) => {
      const detail = DETAIL_OF[action];

      const [neon] = await neonPageOf([neonRow(action, detail, undefined)]);
      const [fake] = await fakePageOf(action, detail, undefined);

      expect(neon?.preset).toEqual({
        id: PRESET_ID,
        name: null,
        nameFacts: null,
      });
      expect(fake?.preset).toEqual(neon?.preset);
      expect(neon?.reading.kind).toBe("recognised");
    },
  );

  const REFUSED_DETAILS: readonly (readonly [string, unknown])[] = [
    ["an extra key", { presetId: PRESET_ID, name: "x" }],
    ["a missing id", {}],
    ["an id that is a number", { presetId: 7 }],
    ["an id that is a list", { presetId: [PRESET_ID] }],
    ["an id one character short", { presetId: PRESET_ID.slice(1) }],
    [
      "a lookalike id with a trailing line feed",
      { presetId: `${PRESET_ID.slice(1)}\n` },
    ],
    ["no detail at all", null],
    ["a detail that is a list", [PRESET_ID]],
    ["a detail that is text", PRESET_ID],
  ];

  it.each(REFUSED_DETAILS)(
    "gives a preset-hidden row with %s no preset and the unrecognised reading, even if the join found one",
    async (_label, detail) => {
      const [neon] = await neonPageOf([neonRow("preset-hidden", detail, LIVE)]);
      const [fake] = await fakePageOf("preset-hidden", detail, LIVE);

      expect(neon?.preset).toBeNull();
      expect(fake?.preset).toBeNull();
      expect(neon?.reading).toEqual({
        kind: "unrecognised",
        action: "preset-hidden",
      });
      expect(JSON.stringify(neon)).not.toContain("Typed name C");
    },
  );

  it.each(NON_PRESET_ACTIONS)(
    "gives a recognised %s row no preset, however the join's columns read, and does not read them",
    async (action) => {
      const detail = VALID_DETAIL_OF_NON_PRESET[action] ?? null;
      expect(readStaffAuditEntry(action, detail).ok).toBe(true);
      const garbage = {
        preset_id: PRESET_ID,
        preset_shape: "round",
        preset_wall_a_mm: "x",
        preset_typed_name: 7,
      };

      const [neon] = await neonPageOf([neonRow(action, detail, LIVE, garbage)]);

      expect(neon?.reading.kind).toBe("recognised");
      expect(neon?.preset).toBeNull();
    },
  );

  it("gives a row the domain does not know no preset and does not read the join's columns", async () => {
    const [neon] = await neonPageOf([
      neonRow("preset-vanished", { presetId: PRESET_ID }, LIVE, {
        preset_shape: "round",
      }),
    ]);

    expect(neon?.preset).toBeNull();
    expect(neon?.reading).toEqual({
      kind: "unrecognised",
      action: "preset-vanished",
    });
  });

  it("keeps each row's preset to itself over a page of mixed rows", async () => {
    const OTHER_ID = "Q".repeat(21);
    const rows = [
      neonRow("preset-hidden", { presetId: PRESET_ID }, LIVE, {
        id: "1".repeat(21),
        total: 4,
      }),
      neonRow("preset-shown", { presetId: OTHER_ID }, undefined, {
        id: "2".repeat(21),
        total: 4,
        preset_id: null,
      }),
      neonRow("kitchen-opened", null, undefined, {
        id: "3".repeat(21),
        total: 4,
        design_id: DESIGN_ID,
      }),
      neonRow("preset-hidden", { presetId: PRESET_ID }, LIVE, {
        id: "4".repeat(21),
        total: 4,
      }),
    ];

    const events = await neonPageOf(rows);

    expect(events.map(({ preset }) => preset)).toEqual([
      { id: PRESET_ID, name: "Typed name C", nameFacts: null },
      { id: OTHER_ID, name: null, nameFacts: null },
      null,
      { id: PRESET_ID, name: "Typed name C", nameFacts: null },
    ]);
  });

  it.each([
    ["no shape for a preset that was found", { preset_shape: null }],
    ["a shape outside the three", { preset_shape: "round" }],
    ["a wall that is a fraction", { preset_wall_b_mm: 2400.5 }],
    ["a wall that is NaN", { preset_wall_a_mm: Number.NaN }],
    ["a wall that is Infinity", { preset_wall_a_mm: Number.POSITIVE_INFINITY }],
    ["a wall that is a boolean", { preset_wall_a_mm: true }],
  ])(
    "gives a row with %s a null name and no facts, with the page served",
    async (_label, overrides) => {
      const events = await neonPageOf([
        neonRow(
          "preset-hidden",
          DETAIL_OF["preset-hidden"],
          {
            typedName: "Typed name C",
            shape: "L",
            wallsMm: [3200, 2400],
            finish: null,
          },
          overrides,
        ),
      ]);

      expect(events.map(({ preset }) => preset)).toEqual([
        { id: PRESET_ID, name: null, nameFacts: null },
      ]);
    },
  );

  it.each<[string, StaffAuditDirectoryPreset]>([
    [
      "a shape outside the three",
      {
        typedName: "Typed name C",
        shape: "round",
        wallsMm: [3600],
        finish: null,
      },
    ],
    [
      "no shape",
      { typedName: null, shape: null, wallsMm: [3600], finish: null },
    ],
    [
      "a wall that is a fraction",
      { typedName: null, shape: "L", wallsMm: [3200, 2400.5], finish: null },
    ],
    [
      "a wall that is NaN",
      { typedName: null, shape: "L", wallsMm: [Number.NaN], finish: null },
    ],
    [
      "a wall that is text",
      { typedName: null, shape: "U", wallsMm: ["3200", 2400], finish: null },
    ],
  ])(
    "reads %s as a preset with no name and no facts, in Neon and in the fake alike",
    async (_label, columns) => {
      const detail = DETAIL_OF["preset-edited"];

      const [neon] = await neonPageOf([
        neonRow("preset-edited", detail, columns),
      ]);
      const [fake] = await fakePageOf("preset-edited", detail, columns);

      expect(neon?.preset).toEqual({
        id: PRESET_ID,
        name: null,
        nameFacts: null,
      });
      expect(fake?.preset).toEqual(neon?.preset);
    },
  );

  it.each([
    [
      "a joined id that is not the id of the detail",
      { preset_id: "Q".repeat(21) },
    ],
    [
      "a joined id that differs by case only",
      { preset_id: PRESET_ID.toLowerCase() },
    ],
    ["a typed name that is a boolean", { preset_typed_name: false }],
  ])("is not read as a page: %s", async (_label, overrides) => {
    const failure = await rejectionOf(
      neonPageOf([
        neonRow(
          "preset-hidden",
          DETAIL_OF["preset-hidden"],
          { typedName: null, shape: "L", wallsMm: [3200, 2400], finish: null },
          overrides,
        ),
      ]),
    );

    expect((failure as StaffAuditStoreError).failure).toBe("unexpected-answer");
  });

  it("does not echo the stored value of a refused column in the failure it throws", async () => {
    const failure = await rejectionOf(
      neonPageOf([
        neonRow("preset-hidden", DETAIL_OF["preset-hidden"], LIVE, {
          preset_id: "LEAK-ID-8e1",
        }),
      ]),
    );

    expect(JSON.stringify(failure) + (failure as Error).message).not.toContain(
      "LEAK-ID-8e1",
    );
  });

  it("does not carry the stored value of a shape it cannot use into the page it serves", async () => {
    const events = await neonPageOf([
      neonRow("preset-hidden", DETAIL_OF["preset-hidden"], LIVE, {
        preset_shape: "LEAK-SHAPE-8e1",
      }),
    ]);

    expect(JSON.stringify(events)).not.toContain("LEAK-SHAPE-8e1");
  });
});

describe("the page statement's join to presets", () => {
  beforeEach(resetQueryDriver);
  afterEach(resetQueryDriver);

  async function pageStatement(
    request: StaffAuditPageRequest = aPageRequest(),
  ): Promise<SentQuery> {
    resetQueryDriver();
    answerQueryWith([{ total: 0, id: null }]);
    await newNeonStore().page(request, "sent-or-owned");
    const statement = queryDriver.transactions[0]?.statements[1];
    if (statement === undefined) throw new Error("no statement was sent");
    return statement;
  }

  it("is the only mention of the table, a single left join on the organization and the id alone", async () => {
    const text = normalised(await pageStatement());

    expect(text.match(/\bpresets\b/g)).toHaveLength(1);
    expect(
      text.match(
        /left join presets preset on preset\.organization_id = \?::bigint and preset\.id = f\.detail ->> 'presetid'/g,
      ),
    ).toHaveLength(1);
  });

  it("selects no column of presets by a form the column list cannot see: no star, no whole-row value", async () => {
    const text = normalised(await pageStatement());
    const withoutKnownForms = text
      .replace(
        "left join presets preset on preset.organization_id = ?::bigint and",
        "",
      )
      .replace(
        /\bpreset\.(id|typed_name|shape|wall_a_mm|wall_b_mm|wall_c_mm|finish)\b/g,
        "",
      );

    expect(withoutKnownForms).not.toMatch(/\bpreset\b(?!_)/);
    expect(text).not.toMatch(/\bpreset\.\*/);
    expect(text).not.toMatch(
      /(to_jsonb|row_to_json|to_json|row)\s*\(\s*preset\s*\)/,
    );
    expect(text).not.toContain("select *");
  });

  it("hands the outer select exactly the seven columns and no more", async () => {
    const text = normalised(await pageStatement());

    const outer = [...text.matchAll(/\bp\.(preset_\w+)/g)].map(
      ([, name]) => name,
    );
    const inner = [...text.matchAll(/preset\.(\w+) as (preset_\w+)/g)].map(
      ([, , alias]) => alias,
    );

    expect([...new Set(outer)].sort()).toEqual([...inner].sort());
    expect(inner).toHaveLength(7);
  });

  it("never names the document, the image, the revision, the status or the stored size of a preset", async () => {
    const text = normalised(await pageStatement());

    for (const column of [
      "design_document",
      "thumbnail",
      "thumbnail_type",
      "content_revision",
      "schema_version",
      "height_mm",
      "created_at",
      "sort_position",
      "preset.status",
    ]) {
      expect(text).not.toContain(column);
    }
  });

  it("is the same text for every page request, and carries the request only as values (no SQL from a filter)", async () => {
    const baseline = normalised(await pageStatement());

    await fc.assert(
      fc.asyncProperty(
        fc.record({
          actorAccountId: fc.option(fc.stringMatching(/^[A-Za-z0-9_-]{21}$/), {
            nil: null,
          }),
          action: fc.option(fc.constantFrom(...STAFF_AUDIT_ACTIONS), {
            nil: null,
          }),
          page: fc.integer({ min: 1, max: 50 }),
        }),
        async (filters) => {
          const statement = await pageStatement(aPageRequest(filters));

          expect(normalised(statement)).toBe(baseline);
          expect(
            statement.values.some(
              (value) => typeof value === "string" && value.includes("presets"),
            ),
          ).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });

  it.each([
    "preset-hidden'; drop table presets; --",
    "preset-hidden OR 1=1",
    "PRESET-HIDDEN",
    "preset-hidden ",
    "preset_hidden",
    "x".repeat(33),
    "' union select thumbnail from presets --",
  ])(
    "refuses the action filter %j before any statement is sent",
    async (action) => {
      resetQueryDriver();

      const failure = await rejectionOf(
        newNeonStore().page(aPageRequest({ action }), "sent-or-owned"),
      );

      expect((failure as StaffAuditStoreError).failure).toBe("invalid-record");
      expect(queryDriver.statements).toHaveLength(0);
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "filters by %s as a bound value, so the new actions are asked for like the old ones",
    async (action) => {
      const { values } = await pageStatement(aPageRequest({ action }));

      expect(values.filter((value) => value === action)).toHaveLength(2);
    },
  );
});

describe("the audit write of a preset action, through Neon and the fake", () => {
  const WRITE_DETAILS: Readonly<
    Record<PresetAuditAction, Record<string, unknown>>
  > = DETAIL_OF;

  function aRecord(
    action: PresetAuditAction,
    overrides: Partial<StaffAuditRecord> = {},
  ): StaffAuditRecord {
    return {
      sessionTokenHash: SESSION_HASH,
      idleLifetimeSeconds: LIFETIMES,
      entry: {
        action,
        detail: WRITE_DETAILS[action],
      } as unknown as StaffAuditEntry,
      designId: action === "preset-made-from-kitchen" ? DESIGN_ID : null,
      subjectAccountId: null,
      ...overrides,
    };
  }

  async function sentBy(record: StaffAuditRecord): Promise<SentQuery> {
    resetQueryDriver();
    answerQueryWith([{ recorded: 1 }]);
    await newNeonStore().record(record);
    const statement = queryDriver.transactions[0]?.statements[1];
    if (statement === undefined) throw new Error("no statement was sent");
    return statement;
  }

  it.each(PRESET_AUDIT_ACTIONS)(
    "writes %s as the domain's reading of its detail, in the domain's key order, whatever order the caller built it in",
    async (action) => {
      const reversed = Object.fromEntries(
        Object.entries(WRITE_DETAILS[action]).reverse(),
      );

      const { values } = await sentBy(
        aRecord(action, {
          entry: { action, detail: reversed } as unknown as StaffAuditEntry,
        }),
      );

      expect(values[4]).toBe(JSON.stringify(WRITE_DETAILS[action]));
    },
  );

  it.each(PRESET_AUDIT_ACTIONS)(
    "refuses %s with a design id when it names none, or without one when it names one, before any statement",
    async (action) => {
      const names = action === "preset-made-from-kitchen";
      resetQueryDriver();

      const failure = await rejectionOf(
        newNeonStore().record(
          aRecord(action, { designId: names ? null : DESIGN_ID }),
        ),
      );

      expect([
        (failure as StaffAuditStoreError).failure,
        (failure as StaffAuditStoreError).refusal,
      ]).toEqual([
        "invalid-record",
        names ? "DESIGN_ID_MISSING" : "DESIGN_ID_NOT_ALLOWED",
      ]);
      expect(queryDriver.statements).toHaveLength(0);
    },
  );

  it.each([
    ["preset-moved", { presetId: PRESET_ID, from: 0, to: 1 }],
    ["preset-moved", { presetId: PRESET_ID, from: 1 }],
    ["preset-deleted", { presetId: PRESET_ID, from: 1.5 }],
    ["preset-deleted", { presetId: PRESET_ID, from: 1, to: 2 }],
    ["preset-hidden", { presetId: PRESET_ID, name: "Typed name D" }],
    ["preset-shown", {}],
    ["preset-edited", null],
    ["preset-made-from-kitchen", { presetId: `${PRESET_ID.slice(1)}!` }],
  ] as const)(
    "refuses to write %s with the detail %j",
    async (action, detail) => {
      resetQueryDriver();

      const failure = await rejectionOf(
        newNeonStore().record(
          aRecord(action, {
            entry: { action, detail } as unknown as StaffAuditEntry,
          }),
        ),
      );

      expect((failure as StaffAuditStoreError).refusal).toBe(
        "ENTRY_NOT_RECOGNISED",
      );
      expect(queryDriver.statements).toHaveLength(0);
    },
  );
});
