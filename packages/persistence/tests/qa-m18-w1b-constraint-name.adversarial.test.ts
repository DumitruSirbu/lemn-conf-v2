import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { ScopedExecutor, ScopedExecutorError } from "../src/scoped-executor.js";
import type { ScopedDriver } from "../src/scoped-executor.js";
import { recordedStatement } from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";

/**
 * M18 W1b, QA: the constraint name `ScopedExecutorError` keeps is an identifier of at most 63 characters or nothing,
 * wherever the boundary lies. The sibling cases in `scoped-executor.test.ts` hold free text, a quote, 64 characters and a
 * number; these hold the edges around them (the 63rd character, a trailing line break, case, the empty text, a first
 * character that is a digit, non-ASCII letters) and values that are not text but would print as one.
 */
const ORGANIZATION = parseOrganizationId(2);
const SECRET = "SECRET-DRIVER-TEXT-4a7c";
const LONGEST_IDENTIFIER = 63;

async function constraintKeptFor(
  constraint: unknown,
): Promise<string | undefined> {
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction: () =>
      Promise.reject(
        Object.assign(new NeonDbError(`driver text ${SECRET}`), {
          code: "23514",
          constraint,
        }),
      ),
  };
  const failure = await rejectionOf(
    new ScopedExecutor(ORGANIZATION, driver).queryOne(
      () => recordedStatement`select 1`,
    ),
  );
  expect(failure).toBeInstanceOf(ScopedExecutorError);
  expect(
    JSON.stringify([(failure as Error).message, (failure as Error).cause]),
  ).not.toContain(SECRET);
  return (failure as ScopedExecutorError).constraint;
}

describe("the constraint name the scoped executor keeps", () => {
  it.each([
    ["one lower-case letter", "a"],
    ["a leading underscore", "_window"],
    ["exactly 63 characters", "a".repeat(LONGEST_IDENTIFIER)],
    ["digits after the first character", "rate_limit_counters_2"],
  ])("keeps %s", async (_label, name) => {
    expect(await constraintKeptFor(name)).toBe(name);
  });

  it.each([
    [
      "64 characters, one past the longest identifier",
      "a".repeat(LONGEST_IDENTIFIER + 1),
    ],
    ["a trailing line feed", "rate_limit_counters_window_is_not_empty\n"],
    ["a trailing carriage return", "rate_limit_counters_window_is_not_empty\r"],
    ["an embedded line feed", "rate_limit\ncounters"],
    ["an upper-case letter", "Rate_limit_counters"],
    ["the empty text", ""],
    ["a first character that is a digit", "2_rate_limit"],
    ["a hyphen", "rate-limit"],
    ["a space", "rate limit"],
    ["a non-ASCII letter", "rate_limit_ünits"],
    ["a null character", "rate\u0000limit"],
    ["a dollar sign", "rate$limit"],
    [
      "an object that prints as an identifier",
      { toString: (): string => "rate_limit" },
    ],
    ["an array of one identifier", ["rate_limit"]],
    ["a String object", new String("rate_limit")],
    ["null", null],
    ["undefined", undefined],
  ])("keeps nothing for %s", async (_label, name) => {
    expect(await constraintKeptFor(name)).toBeUndefined();
  });
});
