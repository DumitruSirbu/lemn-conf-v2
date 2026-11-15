import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import type { Design, Finish } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { NeonStaffPresetStore } from "../src/neon-staff-preset-store.js";
import type { StatementTag } from "../src/preset-statements.js";
import { replaceContentStatement } from "../src/staff-preset-statements.js";
import { planReplacement } from "../src/staff-preset-store.js";
import type { ReplacePresetContentRequest } from "../src/staff-preset-store.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  answerTransactionWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("nanoid", () => ({ nanoid: () => "0".repeat(21) }));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/** Adversarial tests of the content replacement's statement and its failures, with no database. */
const SECRET = "DRIVER-TEXT-SECRET";
const SESSION_HASH = "b".repeat(64);
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const PRESET_ID = "P".repeat(21);
const EVENT_ID = "0".repeat(21);
const WALL_A = 3201;
const WALL_B = 2402;
const WALL_C = 2803;
const HEIGHT = 2604;
const EXPECTED_REVISION = 17;

/** Four different numbers, so a binding that swaps two of them is seen. */
function distinctRoomDesign(): Design {
  return {
    ...KITCHEN_L_DESIGN,
    room: {
      shape: "U",
      widthMm: WALL_A,
      depthMm: WALL_B,
      wallCMm: WALL_C,
      heightMm: HEIGHT,
    },
  };
}

function aReplacement(
  changes: Partial<ReplacePresetContentRequest> = {},
): ReplacePresetContentRequest {
  return {
    session: { sessionTokenHash: SESSION_HASH, idleLifetimeSeconds: LIFETIMES },
    presetId: PRESET_ID,
    expectedRevision: EXPECTED_REVISION,
    design: distinctRoomDesign(),
    typedName: "Noua",
    thumbnail: Uint8Array.of(1, 2, 3),
    thumbnailType: "image/png",
    ...changes,
  };
}

const recordingTag: StatementTag<SentQuery> = (strings, ...values) => ({
  text: strings.join("?"),
  values,
});

function statementOf(request: ReplacePresetContentRequest): SentQuery {
  return replaceContentStatement(recordingTag, {
    plan: planReplacement(request),
    audit: {
      eventId: EVENT_ID,
      entry: { action: "preset-edited", detail: { presetId: PRESET_ID } },
    },
  });
}

function normalised(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** The text with every placeholder numbered in order, `?0`, `?1`, so a predicate can be traced to the value bound to it. */
function numbered(text: string): string {
  let next = 0;
  return normalised(text).replace(/\?/g, () => `?${String(next++)}`);
}

interface Binding {
  readonly column: string;
  readonly value: unknown;
}

/** Every `column = ?` or `column is not distinct from ?` of the statement, in order, with the value bound to it. */
function bindingsOf(statement: SentQuery): Binding[] {
  const found = [
    ...numbered(statement.text).matchAll(
      /\b(shape|wall_a_mm|wall_b_mm|wall_c_mm|height_mm|content_revision|id|typed_name|thumbnail_type|finish) (?:=|is not distinct from) (?:decode\()?\?(\d+)/g,
    ),
  ];
  return found.map(([, column, index]) => ({
    column: column ?? "",
    value: statement.values[Number(index)],
  }));
}

function boundTo(statement: SentQuery, column: string): unknown[] {
  return bindingsOf(statement)
    .filter((binding) => binding.column === column)
    .map(({ value }) => value);
}

/** The update's own `where`, and the room predicate and revision predicate of the diagnosis. */
function updateWhere(statement: SentQuery): string {
  const afterUpdate =
    numbered(statement.text).split("update presets ")[1] ?? "";
  const body = afterUpdate.split(" returning ")[0] ?? "";
  return body.split(" where ")[1] ?? "";
}

function diagnosisOf(statement: SentQuery, flag: string): string {
  const text = numbered(statement.text);
  const end = text.indexOf(` as ${flag}`);
  const start = text.lastIndexOf("exists (", end);
  return text.slice(start, end);
}

/** The predicates with their placeholder numbers removed, so two places asking the same question read the same. */
function withoutNumbers(text: string): string {
  return text.replace(/\?\d+/g, "?");
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("replaceContentStatement: every value is bound to its own column, by position", () => {
  const statement = () => statementOf(aReplacement());

  it("binds wall A, wall B, wall C, the height, the shape and the expected revision to the column that names them, in the update and again in the diagnosis", () => {
    const sent = statement();

    expect(boundTo(sent, "shape")).toEqual(["U", "U"]);
    expect(boundTo(sent, "wall_a_mm")).toEqual([WALL_A, WALL_A]);
    expect(boundTo(sent, "wall_b_mm")).toEqual([WALL_B, WALL_B]);
    expect(boundTo(sent, "wall_c_mm")).toEqual([WALL_C, WALL_C]);
    expect(boundTo(sent, "height_mm")).toEqual([HEIGHT, HEIGHT]);
    expect(boundTo(sent, "content_revision")).toEqual([
      EXPECTED_REVISION,
      EXPECTED_REVISION,
    ]);
  });

  it("binds the preset id to the update's id and to each of the diagnosis's three flags, and to the audit row's detail", () => {
    const sent = statement();

    expect(boundTo(sent, "id")).toEqual(Array(4).fill(PRESET_ID));
    expect(sent.values).toContain(JSON.stringify({ presetId: PRESET_ID }));
  });

  it("binds the content to its own columns: the name to typed_name, the image's type to thumbnail_type, the hex to decode, the finish and the document to jsonb", () => {
    const sent = statement();
    const plan = planReplacement(aReplacement());

    expect(boundTo(sent, "typed_name")).toEqual(["Noua"]);
    expect(boundTo(sent, "thumbnail_type")).toEqual(["image/png"]);
    expect(sent.values).toContain("010203");
    expect(sent.values).toContain(plan.documentJson);
    expect(boundTo(sent, "finish")).toEqual([plan.finishJson]);
    expect(numbered(sent.text)).toMatch(
      /design_document = \?\d+::jsonb, schema_version = \?\d+::integer, typed_name = \?\d+::text, thumbnail = decode\(\?\d+::text, 'hex'\)/,
    );
  });

  it("binds a null to wall B and wall C of a straight room, in the update and the diagnosis, and never an undefined", () => {
    const straight = aReplacement({
      design: {
        ...KITCHEN_L_DESIGN,
        room: {
          shape: "linear",
          widthMm: WALL_A,
          depthMm: 2400,
          heightMm: HEIGHT,
        },
      },
    });
    const sent = statementOf(straight);

    expect(boundTo(sent, "wall_b_mm")).toEqual([null, null]);
    expect(boundTo(sent, "wall_c_mm")).toEqual([null, null]);
    expect(sent.values).not.toContain(undefined);
  });

  it("binds a cleared name to null, and no old name is anywhere in the values", () => {
    const nameless: ReplacePresetContentRequest = {
      session: aReplacement().session,
      presetId: PRESET_ID,
      expectedRevision: EXPECTED_REVISION,
      design: distinctRoomDesign(),
      thumbnail: Uint8Array.of(1, 2, 3),
      thumbnailType: "image/png",
    };

    const sent = statementOf(nameless);

    expect(boundTo(sent, "typed_name")).toEqual([null]);
    expect(sent.values).not.toContain("Noua");
  });
});

describe("replaceContentStatement: the update and its diagnosis ask the same questions", () => {
  const sent = statementOf(aReplacement());
  const ROOM_CLAUSES = [
    "shape = ?::text",
    "wall_a_mm = ?::integer",
    "wall_b_mm is not distinct from ?::integer",
    "wall_c_mm is not distinct from ?::integer",
    "height_mm = ?::integer",
  ];

  it("states the room in the same words in the update's WHERE and in the room flag, so the classification cannot drift from the gate", () => {
    const where = withoutNumbers(updateWhere(sent));
    const flag = withoutNumbers(diagnosisOf(sent, "is_room_the_documents"));

    const roomOf = (text: string) =>
      /shape = \?::text.*?height_mm = \?::integer/.exec(text)?.[0];

    for (const clause of ROOM_CLAUSES) {
      expect(where, clause).toContain(clause);
      expect(flag, clause).toContain(clause);
    }
    expect(roomOf(where)).toBeDefined();
    expect(roomOf(flag)).toBe(roomOf(where));
  });

  it("states the live predicate and the revision in the same words in the update, the presence flag and the revision flag", () => {
    const where = withoutNumbers(updateWhere(sent));

    expect(where).toContain("status in ('published','hidden')");
    expect(withoutNumbers(diagnosisOf(sent, "is_present"))).toContain(
      "status in ('published','hidden')",
    );
    expect(withoutNumbers(diagnosisOf(sent, "is_revision_current"))).toContain(
      "status in ('published','hidden') and content_revision = ?::integer",
    );
    expect(where).toContain("and content_revision = ?::integer");
  });

  it("reads the diagnosis from presets, as of the statement's start, and never from the update's own output", () => {
    for (const flag of [
      "is_present",
      "is_revision_current",
      "is_room_the_documents",
    ]) {
      const diagnosis = diagnosisOf(sent, flag);
      expect(diagnosis, flag).toContain("from presets");
      expect(diagnosis, flag).not.toContain("from changed");
    }
  });

  it("checks the room before the audit insert is allowed to run: the audit row selects from the update's output, so a refused update writes none", () => {
    const text = numbered(sent.text);

    expect(text).toMatch(
      /inserted as \( insert into staff_audit_events \([^)]*\) select [^]*? from actor a where exists \(select 1 from changed\) returning id \)/,
    );
  });
});

describe("replaceContentStatement: nothing but the granted columns is written, and nothing but the preset and its audit row is touched", () => {
  const sent = statementOf(aReplacement());
  const text = normalised(sent.text);

  function grantedUpdateColumns(): string[] {
    const migration = readMigrationFiles().find((file) =>
      file.fileName.startsWith("0032_"),
    );
    const grant = /GRANT UPDATE \(([^)]*)\) ON TABLE public\.presets/.exec(
      migration?.sql ?? "",
    )?.[1];
    return (grant ?? "").split(",").map((column) => column.trim());
  }

  function updatedColumns(): string[] {
    const set = text.split("update presets set ")[1]?.split(" where ")[0] ?? "";
    return [...set.matchAll(/(?:^|, )([a-z_]+) = /g)].map(
      ([, column]) => column ?? "",
    );
  }

  it("sets exactly the columns of 0032's header grant, and 0031's two are not among them", () => {
    expect(updatedColumns().sort()).toEqual(grantedUpdateColumns().sort());
    expect(updatedColumns()).not.toContain("status");
    expect(updatedColumns()).not.toContain("sort_position");
  });

  it("has one data-modifying statement of each kind: one update of presets and one insert into staff_audit_events", () => {
    expect(text.match(/\bupdate\b/g)).toHaveLength(1);
    expect(text.match(/\binsert into\b/g)).toEqual(["insert into"]);
    expect(text).toContain("insert into staff_audit_events");
  });

  it.each([
    "delete",
    "truncate",
    "drop",
    "alter",
    "grant",
    "revoke",
    "create",
    "copy",
    "set_config",
    "for update",
  ])("never contains %s", (word) => {
    expect(text).not.toMatch(new RegExp(`\\b${word}\\b`));
  });

  it("is one statement: no semicolon, so nothing else rides in the text", () => {
    expect(text).not.toContain(";");
  });

  it("writes the audit row with the six columns the grant gives, never occurred_at, and design_id and subject_account_id as null", () => {
    expect(text).toContain(
      "insert into staff_audit_events (id, actor_account_id, action, design_id, subject_account_id, detail)",
    );
    expect(text).toContain("null::text, null::text, ");
  });

  it("takes the audit actor from the session's account, never from a value", () => {
    expect(text).toMatch(/select \?::text, a\.account_id, /);
    expect(sent.values).not.toContain("accountId");
  });
});

describe("replaceContentStatement: the text is built from the plan, so no value reaches it", () => {
  it("keeps a name with quotes, semicolons and comment markers out of the statement's text, bound as a value", () => {
    const hostile = `x'); drop table presets; -- /* */`;

    const sent = statementOf(aReplacement({ typedName: hostile }));

    expect(sent.text).not.toContain("drop table");
    expect(sent.values).toContain(hostile);
  });

  it("sends the design's finish and not a finish the request carries beside it", () => {
    const free: Finish = { kind: "free-colour", value: "#102030" };
    const request = {
      ...aReplacement({
        design: {
          ...distinctRoomDesign(),
          settings: { ...KITCHEN_L_DESIGN.settings, finish: free },
        },
      }),
      finish: { kind: "free-colour", value: "#ffffff" },
    } as ReplacePresetContentRequest;

    const sent = statementOf(request);

    expect(boundTo(sent, "finish")).toEqual([JSON.stringify(free)]);
    expect(JSON.stringify(sent.values)).not.toContain("#ffffff");
  });
});

describe("replaceContentStatement: what a failure of the database becomes for a content replacement", () => {
  function aDriverError(code: string, extra: object = {}) {
    return Object.assign(new Error(`driver text ${SECRET}`), {
      name: "NeonDbError",
      code,
      ...extra,
    });
  }

  it.each([
    ["22012", "not-recorded"],
    ["42501", "unavailable"],
    ["42P01", "unavailable"],
    ["42703", "database"],
    ["23514", "database"],
    ["23505", "database"],
    ["22003", "database"],
  ])(
    "reads SQLSTATE %s as %s, sends one transaction and never retries, and leaks none of the driver's text",
    async (code, kind) => {
      failQueryWith(
        aDriverError(code, { constraint: "presets_finish_is_a_small_object" }),
      );

      const failure = (await rejectionOf(
        new NeonStaffPresetStore(WELL_FORMED_UNREACHABLE_VALUE).replaceContent(
          aReplacement(),
        ),
      )) as Error & { failure: string };

      expect(failure.failure).toBe(kind);
      expect(failure.message).not.toContain(SECRET);
      expect(JSON.stringify(failure.cause)).not.toContain(SECRET);
      expect(queryDriver.transactions).toHaveLength(1);
      expect(queryDriver.statements).toHaveLength(0);
    },
  );

  it("sends the one statement in READ COMMITTED, whose text is the one the module builds", async () => {
    answerTransactionWith([
      [
        {
          changed_count: 1,
          new_revision: EXPECTED_REVISION + 1,
          is_present: true,
          is_revision_current: true,
          is_room_the_documents: true,
          session_live: 1,
          audited: 1,
        },
      ],
    ]);

    const result = await new NeonStaffPresetStore(
      WELL_FORMED_UNREACHABLE_VALUE,
    ).replaceContent(aReplacement());

    const [batch] = queryDriver.transactions;
    expect(result).toEqual({
      kind: "replaced",
      revision: EXPECTED_REVISION + 1,
    });
    expect(batch?.options).toEqual({ isolationLevel: "ReadCommitted" });
    expect(batch?.statements).toHaveLength(1);
    expect(normalised(batch?.statements[0]?.text ?? "")).toBe(
      normalised(statementOf(aReplacement()).text),
    );
  });

  it.each([
    ["a revision that is not a whole number", { new_revision: 2.5 }],
    ["a revision that is text", { new_revision: "2" }],
    ["a changed count of a negative number", { changed_count: -1 }],
    ["a changed count that is missing", { changed_count: undefined }],
  ])(
    "refuses a reply with %s as an unexpected answer",
    async (_name, change) => {
      answerTransactionWith([
        [
          {
            changed_count: 1,
            new_revision: 2,
            is_present: true,
            is_revision_current: true,
            is_room_the_documents: true,
            ...change,
          },
        ],
      ]);

      const failure = (await rejectionOf(
        new NeonStaffPresetStore(WELL_FORMED_UNREACHABLE_VALUE).replaceContent(
          aReplacement(),
        ),
      )) as Error & { failure: string };

      expect(failure.failure).toBe("unexpected-answer");
    },
  );
});

describe("replaceContentStatement: the privilege test's probe is a request the store would send", () => {
  it("plans without refusal for the arguments the live arm hands it: the reference kitchen's room, no name, a 3-byte image, lifetimes of one second", () => {
    const plan = planReplacement({
      session: {
        sessionTokenHash: "a".repeat(64),
        idleLifetimeSeconds: { client: 1, operator: 1, administrator: 1 },
      },
      presetId: "0".repeat(21),
      expectedRevision: 1,
      design: KITCHEN_L_DESIGN,
      thumbnail: Uint8Array.of(1, 2, 3),
      thumbnailType: "image/png",
    });

    expect(plan.typedName).toBeNull();
    expect(plan.finishJson).not.toBeNull();
  });
});
