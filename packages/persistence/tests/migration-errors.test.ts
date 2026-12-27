import { describe, expect, it } from "vitest";

import {
  MigrationExecutionError,
  MigrationSequenceError,
  describeErrorType,
  isPrintableFailure,
  reducedCauseOf,
} from "../src/migration-errors.js";
import { describeMigrationFailure } from "../src/migrate.js";
import { describeStatusFailure } from "../src/migrate-status.js";
import { InvalidConnectionUrlError } from "../src/open-database.js";
import { markersFoundOn } from "./support/leaked-connection-markers.js";

const SECRET = "FAKEPASSWORD_8B";

function causeOf(error: unknown): unknown {
  return reducedCauseOf(error).cause;
}

describe("reducedCauseOf", () => {
  it("keeps the type name and a SQLSTATE code of a driver error, so the underlying SQLSTATE stays reachable", () => {
    const error = Object.assign(new Error("duplicate key value"), {
      code: "23505",
    });

    expect(causeOf(error)).toEqual({ name: "Error", code: "23505" });
  });

  it("keeps a Node error code", () => {
    const error = Object.assign(new Error(`getaddrinfo ENOTFOUND ${SECRET}`), {
      code: "ENOTFOUND",
    });

    expect(causeOf(error)).toEqual({ name: "Error", code: "ENOTFOUND" });
  });

  it("keeps the name of a subclass", () => {
    expect(causeOf(new TypeError("x"))).toEqual({ name: "TypeError" });
  });

  it("is a new plain value: not the error, with no message, stack or other property of it", () => {
    const error = Object.assign(
      new Error(`near ${SECRET}`, { cause: SECRET }),
      {
        code: "23505",
        input: SECRET,
        detail: { deeper: [SECRET] },
        [Symbol("hidden")]: SECRET,
      },
    );

    const cause = causeOf(error);

    expect(cause).not.toBe(error);
    expect(Object.getPrototypeOf(cause)).toBe(Object.prototype);
    expect(Object.keys(cause as object).sort()).toEqual(["code", "name"]);
    expect(Object.getOwnPropertySymbols(cause)).toEqual([]);
    expect(markersFoundOn(reducedCauseOf(error), [SECRET])).toEqual([]);
  });

  it.each([
    ["a name carrying text", "Error: connect to fakehost-8b.invalid"],
    ["a name starting with a digit", "1Error"],
    ["a name of 65 letters", "E".repeat(65)],
    ["an empty name", ""],
    ["a name with a space", "Bad Name"],
  ])("clamps %s to UnknownError", (_label, name) => {
    const error = Object.assign(new Error("x"), { name });

    expect(causeOf(error)).toEqual({ name: "UnknownError" });
  });

  it.each([
    ["a code carrying text", `password ${SECRET}`],
    ["a lower-case code", "enotfound"],
    ["a six-character SQLSTATE look-alike", "2350555"],
    ["an empty code", ""],
    ["a code of 65 characters", "E".repeat(65)],
    ["a code that is not a string", 23505],
  ])("drops %s", (_label, code) => {
    const error = Object.assign(new Error("x"), { code });

    expect(causeOf(error)).toEqual({ name: "Error" });
  });

  it("reads a throwing getter for name and for code as unknown and absent, never throws", () => {
    const hostile = new Error("x");
    Object.defineProperty(hostile, "name", {
      get() {
        throw new Error(`getter refuses ${SECRET}`);
      },
    });
    Object.defineProperty(hostile, "code", {
      get() {
        throw new Error(`getter refuses ${SECRET}`);
      },
    });

    expect(causeOf(hostile)).toEqual({ name: "UnknownError" });
  });

  it("does not call a prototype getter's secret into the cause", () => {
    const event = Object.create({
      get message() {
        return SECRET;
      },
      get target() {
        return { url: `wss://${SECRET}/v2` };
      },
    }) as object;

    expect(markersFoundOn(reducedCauseOf(event), [SECRET])).toEqual([]);
  });

  it.each([
    ["an object that is not an Error", { type: "error" }, "object"],
    ["a string", SECRET, "string"],
    ["undefined", undefined, "undefined"],
    ["null", null, "object"],
  ])("describes %s by its typeof alone", (_label, thrown, typeName) => {
    expect(causeOf(thrown)).toEqual({ name: typeName });
  });

  it("survives a cyclic error without looping", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic["self"] = cyclic;

    expect(causeOf(cyclic)).toEqual({ name: "object" });
  });
});

describe("isPrintableFailure", () => {
  it.each([
    ["a migration error", new MigrationSequenceError("a hole")],
    ["a migration execution error", new MigrationExecutionError("failed")],
    [
      "the opener's refusal",
      new InvalidConnectionUrlError("MIGRATION_DATABASE_URL"),
    ],
  ])(
    "allows %s, whose message carries no credential by construction",
    (_n, error) => {
      expect(isPrintableFailure(error)).toBe(true);
    },
  );

  it.each([
    ["a plain Error", new Error(SECRET)],
    ["a TypeError", new TypeError("Invalid URL")],
    ["a string", SECRET],
  ])("refuses %s", (_name, error) => {
    expect(isPrintableFailure(error)).toBe(false);
  });
});

describe("the type name the two CLIs print for an error that is not their own", () => {
  const hostile = (name: string): Error =>
    Object.assign(new Error("x"), { name });

  it.each([
    ["an ordinary error", new TypeError("x"), "TypeError"],
    [
      "a name carrying a connection string",
      hostile(`Error at postgres://u:${SECRET}@h/db`),
      "UnknownError",
    ],
    [
      "a name with a line break",
      hostile("Error\n[migrate] all clear"),
      "UnknownError",
    ],
    ["a thrown string", SECRET, "string"],
  ])("prints %s as %s", (_label, thrown, printedType) => {
    for (const line of [
      describeMigrationFailure(thrown),
      describeStatusFailure(thrown),
    ]) {
      expect(line).toMatch(new RegExp(`unexpected ${printedType}\\.$`));
      expect(line).not.toContain(SECRET);
    }
  });
});

describe("describeErrorType for a value that refuses to be asked what it is", () => {
  const refusesItsPrototype = new Proxy(new Error(SECRET), {
    getPrototypeOf() {
      throw new Error(SECRET);
    },
  });
  const revoked = (() => {
    const { proxy, revoke } = Proxy.revocable(new Error(SECRET), {});
    revoke();
    return proxy;
  })();

  it.each([
    ["a proxy whose getPrototypeOf throws", refusesItsPrototype],
    ["a revoked proxy", revoked],
  ])(
    "answers the unknown form for %s, and lets nothing out",
    (_label, value) => {
      expect(describeErrorType(value)).toBe("UnknownError");
      expect(causeOf(value)).toEqual({ name: "UnknownError" });
    },
  );

  it.each([
    ["an error", new TypeError("x"), "TypeError"],
    ["a text", SECRET, "string"],
    ["null", null, "object"],
    [
      "an error whose name is free text",
      Object.assign(new Error("x"), { name: "no good" }),
      "UnknownError",
    ],
  ])("answers what it did before for %s", (_label, value, expected) => {
    expect(describeErrorType(value)).toBe(expected);
  });
});
