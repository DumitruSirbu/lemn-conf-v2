import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { ScopedExecutorError } from "../src/scoped-executor.js";
import { failureFactsOf } from "../src/scoped-failure-facts.js";

const SECRET = "DRIVER-TEXT-SECRET-31fe";

function aDriverError(code: string, constraint?: string): NeonDbError {
  return Object.assign(new NeonDbError(`driver text ${SECRET}`), {
    code,
    ...(constraint === undefined ? {} : { constraint }),
  });
}

describe("failureFactsOf", () => {
  it("reads the SQLSTATE from the cause and the constraint from the field of an executor's failure", () => {
    const failure = new ScopedExecutorError("database", {
      cause: { name: "NeonDbError", code: "23505" },
      constraint: "presets_sort_position_unique",
    });

    expect(failureFactsOf(failure)).toEqual({
      cause: {
        name: "NeonDbError",
        code: "23505",
        constraint: "presets_sort_position_unique",
      },
      code: "23505",
      constraint: "presets_sort_position_unique",
    });
  });

  it("reads the SQLSTATE and the constraint from a driver's own error, the same facts as the executor's failure holds", () => {
    const facts = failureFactsOf(
      aDriverError("23505", "preset_working_copies_pkey"),
    );

    expect(facts).toEqual({
      cause: {
        name: "NeonDbError",
        code: "23505",
        constraint: "preset_working_copies_pkey",
      },
      code: "23505",
      constraint: "preset_working_copies_pkey",
    });
  });

  it("keeps no constraint that is not the shape of an identifier, and none the driver did not name", () => {
    expect(
      failureFactsOf(aDriverError("23505", `x'; drop table ${SECRET}`)),
    ).toEqual({
      cause: { name: "NeonDbError", code: "23505" },
      code: "23505",
      constraint: undefined,
    });
    expect(failureFactsOf(aDriverError("42501")).constraint).toBeUndefined();
  });

  it("names the executor's failure without a cause by its own type, with no SQLSTATE", () => {
    const facts = failureFactsOf(new ScopedExecutorError("unexpected-answer"));

    expect(facts).toEqual({
      cause: { name: "ScopedExecutorError" },
      code: undefined,
      constraint: undefined,
    });
  });

  it("reads a failure that is not an error as its type alone, and holds no text of it", () => {
    const facts = failureFactsOf(`a string ${SECRET}`);

    expect(facts.cause).toEqual({ name: "string" });
    expect(JSON.stringify(facts)).not.toContain(SECRET);
  });

  it("reads a value whose members throw as no SQLSTATE and no constraint", () => {
    const hostile = new Proxy(
      {},
      {
        get() {
          throw new Error(SECRET);
        },
      },
    );

    const facts = failureFactsOf(hostile);

    expect(facts.code).toBeUndefined();
    expect(facts.constraint).toBeUndefined();
    expect(JSON.stringify(facts)).not.toContain(SECRET);
  });
});
