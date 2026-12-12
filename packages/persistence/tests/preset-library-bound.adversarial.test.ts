import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as persistence from "../src/index.js";
import {
  PresetLibraryFullError,
  PresetRepositoryError,
} from "../src/preset-repository.js";
import type { PresetToRecord } from "../src/preset-repository.js";
import {
  PRESET_LIBRARY_BOUND,
  insertUnlessHeldStatement,
} from "../src/preset-statements.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import {
  RECORDED_ID_VALUE_INDEX,
  aPresetToRecord,
  builtStatement,
  fakeLibraryOf,
  neonRepository,
  normalised,
} from "./support/preset-library-bound-support.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

function insertStatementFor(
  preset: PresetToRecord,
  id: string,
): Promise<RecordedStatement> {
  return builtStatement((scope) =>
    insertUnlessHeldStatement(scope, {
      id,
      preset,
      documentJson: "{}",
      finishJson: null,
    }),
  );
}

/** The id the first transaction's statement (after the context statement) carries. */
function idOfFirstSend(): unknown {
  return queryDriver.transactions[0]?.statements[1]?.values[
    RECORDED_ID_VALUE_INDEX
  ];
}

beforeEach(resetQueryDriver);
afterEach(() => {
  vi.useRealTimers();
  resetQueryDriver();
});

describe("the insert statement, apart from its values", () => {
  it("keeps the bound the first value even when the room's own numbers equal it", async () => {
    const preset: PresetToRecord = {
      ...aPresetToRecord(),
      walls: { aMm: PRESET_LIBRARY_BOUND },
      heightMm: PRESET_LIBRARY_BOUND,
    };

    const { text, values } = await insertStatementFor(preset, "B".repeat(21));

    expect(values[0]).toBe(PRESET_LIBRARY_BOUND);
    expect(normalised(text)).toContain(
      "select count(*) < ?::integer as has_room",
    );
  });

  it("has the same text for every preset and id, so what is counted never depends on the row", async () => {
    const first = await insertStatementFor(aPresetToRecord(), "C".repeat(21));
    const second = await insertStatementFor(
      { ...aPresetToRecord(), typedName: "Alta", thumbnailType: "image/webp" },
      "D".repeat(21),
    );

    expect(second.text).toBe(first.text);
  });

  it("is a single statement with one count and one insert", async () => {
    const text = normalised(
      (await insertStatementFor(aPresetToRecord(), "E".repeat(21))).text,
    );

    expect(text).not.toContain(";");
    expect(text.match(/count\(\*\)/g)).toHaveLength(1);
    expect(text.match(/insert into presets/g)).toHaveLength(1);
  });

  it("takes no lock", async () => {
    const text = normalised(
      (await insertStatementFor(aPresetToRecord(), "F".repeat(21))).text,
    );

    expect(text).not.toMatch(/for update|for share|lock table|pg_advisory/);
  });
});

describe("the fake library around the bound", () => {
  it.each([0, 1, PRESET_LIBRARY_BOUND - 2])(
    "records a save into a library of %i live presets",
    async (held) => {
      const presets = await fakeLibraryOf(held, "published");

      await presets.record(aPresetToRecord());

      expect(presets.heldPresets()).toHaveLength(held + 1);
    },
  );

  it("stays at the bound through repeated remove-then-save cycles, refusing in between", async () => {
    const presets = await fakeLibraryOf(PRESET_LIBRARY_BOUND, "published");

    for (let cycle = 0; cycle < 3; cycle += 1) {
      presets.remove(presets.heldPresets()[cycle]?.id ?? "");
      await presets.record(aPresetToRecord());
      const refusal = await rejectionOf(presets.record(aPresetToRecord()));
      expect(refusal).toBeInstanceOf(PresetLibraryFullError);
      expect(presets.heldPresets()).toHaveLength(PRESET_LIBRARY_BOUND);
    }
  });

  it("takes exactly as many saves as rows were removed", async () => {
    const presets = await fakeLibraryOf(PRESET_LIBRARY_BOUND, "published");
    const freed = [3, 7];
    for (const index of freed) {
      presets.remove(presets.heldPresets()[index]?.id ?? "");
    }

    await presets.record(aPresetToRecord());
    await presets.record(aPresetToRecord());
    const refusal = await rejectionOf(presets.record(aPresetToRecord()));

    expect(refusal).toBeInstanceOf(PresetLibraryFullError);
    expect(presets.heldPresets()).toHaveLength(PRESET_LIBRARY_BOUND);
  });

  it("refuses to remove an id it does not hold, and stays as it was", async () => {
    const presets = await fakeLibraryOf(2, "published");

    expect(() => {
      presets.remove("not-held");
    }).toThrow();
    expect(presets.heldPresets()).toHaveLength(2);
  });

  it("holds its count at the bound whatever order saves, removals and hides come in", async () => {
    const operation = fc.oneof(
      fc.constant({ kind: "save" } as const),
      fc.record({
        kind: fc.constant("remove" as const),
        at: fc.nat({ max: 400 }),
      }),
      fc.record({
        kind: fc.constant("hide" as const),
        at: fc.nat({ max: 400 }),
      }),
    );

    await fc.assert(
      fc.asyncProperty(
        fc.integer({
          min: PRESET_LIBRARY_BOUND - 4,
          max: PRESET_LIBRARY_BOUND,
        }),
        fc.array(operation, { maxLength: 24 }),
        async (startingSize, operations) => {
          const presets = await fakeLibraryOf(startingSize, "published");
          let modelledCount = startingSize;
          for (const step of operations) {
            const held = presets.heldPresets();
            if (step.kind === "save") {
              const isRoom = modelledCount < PRESET_LIBRARY_BOUND;
              const outcome = await presets.record(aPresetToRecord()).then(
                () => "recorded",
                (refusal: unknown) =>
                  refusal instanceof PresetLibraryFullError ? "full" : "other",
              );
              expect(outcome).toBe(isRoom ? "recorded" : "full");
              if (isRoom) modelledCount += 1;
            } else if (step.kind === "remove" && held.length > 0) {
              presets.remove(held[step.at % held.length]?.id ?? "");
              modelledCount -= 1;
            } else if (step.kind === "hide" && held.length > 0) {
              presets.hide(held[step.at % held.length]?.id ?? "");
            }
            expect(presets.heldPresets()).toHaveLength(modelledCount);
            expect(modelledCount).toBeLessThanOrEqual(PRESET_LIBRARY_BOUND);
          }
        },
      ),
      { numRuns: 25 },
    );
  });
});

describe("a save the table would refuse, in a full library", () => {
  it("is refused by the fake and by Neon with the same class and message, and as full by neither", async () => {
    const invalidHeight = { ...aPresetToRecord(), heightMm: -1 };
    const presets = await fakeLibraryOf(PRESET_LIBRARY_BOUND, "published");
    answerQueryWith([{ is_recorded: false, is_library_full: true }]);

    const fromFake = await rejectionOf(presets.record(invalidHeight));
    const fromNeon = await rejectionOf(neonRepository().record(invalidHeight));

    expect(queryDriver.transactions).toEqual([]);
    expect(fromFake).not.toBeInstanceOf(PresetLibraryFullError);
    expect((fromNeon as Error).constructor).toBe(
      (fromFake as Error).constructor,
    );
    expect((fromNeon as Error).message).toBe((fromFake as Error).message);
  });
});

describe("the Neon repository's retries", () => {
  const COLD_START = new SyntaxError("Unexpected end of JSON input");

  it("refuses as full when the reply to a repeated save says the library is full", async () => {
    failQueryWith(COLD_START);
    answerQueryWith([{ is_recorded: false, is_library_full: true }]);

    const refusal = await rejectionOf(
      neonRepository().record(aPresetToRecord()),
    );

    expect(refusal).toBeInstanceOf(PresetLibraryFullError);
    expect(queryDriver.transactions).toHaveLength(2);
    expect(queryDriver.transactions[1]?.statements).toEqual(
      queryDriver.transactions[0]?.statements,
    );
  });

  it("is the repository error, never full, when every attempt is lost", async () => {
    vi.useFakeTimers();
    failQueryWith(COLD_START);
    failQueryWith(COLD_START);
    failQueryWith(COLD_START);

    const settled = rejectionOf(neonRepository().record(aPresetToRecord()));
    await vi.advanceTimersByTimeAsync(2_500);
    const failure = await settled;

    expect(queryDriver.transactions).toHaveLength(3);
    expect(failure).toBeInstanceOf(PresetRepositoryError);
    expect(failure).not.toBeInstanceOf(PresetLibraryFullError);
  });

  it("is the repository error when a database refusal merely says the library is full", async () => {
    failQueryWith(new Error("The preset library is full"));

    const failure = await rejectionOf(
      neonRepository().record(aPresetToRecord()),
    );

    expect(failure).toBeInstanceOf(PresetRepositoryError);
    expect(failure).not.toBeInstanceOf(PresetLibraryFullError);
    expect(queryDriver.transactions).toHaveLength(1);
  });
});

describe("a reply that must never read as full", () => {
  it.each([
    ["a number for the full flag", { is_recorded: false, is_library_full: 1 }],
    [
      "Postgres' own letter for the full flag",
      { is_recorded: false, is_library_full: "t" },
    ],
    [
      "a number for the recorded flag",
      { is_recorded: 0, is_library_full: true },
    ],
    [
      "an undefined full flag",
      { is_recorded: false, is_library_full: undefined },
    ],
    ["an array in place of the row", [true, true]],
    ["a null row", null],
    [
      "a flag held on the prototype alone",
      Object.create({ is_recorded: false, is_library_full: true }) as object,
    ],
    [
      "a full flag whose getter throws",
      Object.defineProperties(
        {},
        {
          is_recorded: { enumerable: true, value: false },
          is_library_full: {
            enumerable: true,
            get(): boolean {
              throw new Error("the row cannot be read");
            },
          },
        },
      ),
    ],
  ])("is the repository error, not full, for %s", async (_name, row) => {
    answerQueryWith([row]);

    const failure = await rejectionOf(
      neonRepository().record(aPresetToRecord()),
    );

    expect(failure).toBeInstanceOf(PresetRepositoryError);
    expect(failure).not.toBeInstanceOf(PresetLibraryFullError);
  });

  it("is recorded when both flags are true: recorded wins over full", async () => {
    answerQueryWith([{ is_recorded: true, is_library_full: true }]);

    const recorded = await neonRepository().record(aPresetToRecord());

    expect(recorded.id).toBe(idOfFirstSend());
  });
});

describe("the full refusal as a class", () => {
  it("is an Error of its own name, with no operation and no cause for a caller to read as a store failure", async () => {
    const refusal = await rejectionOf(
      (await fakeLibraryOf(PRESET_LIBRARY_BOUND, "published")).record(
        aPresetToRecord(),
      ),
    );

    expect(refusal).toBeInstanceOf(Error);
    expect((refusal as Error).name).toBe("PresetLibraryFullError");
    expect(refusal).not.toHaveProperty("operation");
    expect((refusal as Error).cause).toBeUndefined();
    expect(Object.getPrototypeOf(PresetLibraryFullError)).toBe(Error);
  });

  it("is one class for the fake, the Neon repository and the package's index", async () => {
    answerQueryWith([{ is_recorded: false, is_library_full: true }]);

    const fromFake = await rejectionOf(
      (await fakeLibraryOf(PRESET_LIBRARY_BOUND, "published")).record(
        aPresetToRecord(),
      ),
    );
    const fromNeon = await rejectionOf(
      neonRepository().record(aPresetToRecord()),
    );

    expect(persistence.PresetLibraryFullError).toBe(PresetLibraryFullError);
    expect(fromFake).toBeInstanceOf(persistence.PresetLibraryFullError);
    expect(fromNeon).toBeInstanceOf(persistence.PresetLibraryFullError);
  });

  it("says nothing of the id, the walls or the typed name it refused", async () => {
    answerQueryWith([{ is_recorded: false, is_library_full: true }]);
    const named = { ...aPresetToRecord(), typedName: "Dawn Kitchen" };

    const refusal = await rejectionOf(neonRepository().record(named));

    const generatedId = String(idOfFirstSend());
    expect(generatedId).toHaveLength(21);
    expect((refusal as Error).message).not.toContain(generatedId);
    expect((refusal as Error).message).not.toContain("Dawn");
  });

  it("and the repository error are told apart by every caller's instanceof, in both directions", () => {
    expect(new PresetLibraryFullError()).not.toBeInstanceOf(
      PresetRepositoryError,
    );
    expect(new PresetRepositoryError("record a preset")).not.toBeInstanceOf(
      PresetLibraryFullError,
    );
  });
});
