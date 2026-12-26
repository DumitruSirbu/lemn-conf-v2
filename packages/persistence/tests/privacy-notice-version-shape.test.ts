import { inspect } from "node:util";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  PRIVACY_NOTICE_VERSION_SHAPE,
  requirePrivacyNoticeVersionShape,
} from "../src/privacy-notice-version-shape.js";
import { shippedMigrationText } from "./support/provisioning-migration-text.js";

/**
 * The version of the terms an account accepted, asked before provisioning sends a statement: the one pattern against
 * the check of `accounts` as the migrations state it, what it refuses, and that its refusal never carries the value.
 */
const migrations = shippedMigrationText();
const OPERATION = "provision an organization";

function refusalOf(value: unknown): unknown {
  try {
    requirePrivacyNoticeVersionShape(value, OPERATION);
  } catch (failure) {
    return failure;
  }
  return undefined;
}

describe("the pattern is the check of accounts", () => {
  it("is the one the migrations state for accounts_privacy_notice_version_shape", () => {
    const stated = migrations.checkExpression(
      "accounts_privacy_notice_version_shape",
    );

    expect(stated?.replace(/\s+/g, " ").trim()).toBe(
      `privacy_notice_version ~ '${PRIVACY_NOTICE_VERSION_SHAPE.source}'`,
    );
    expect(PRIVACY_NOTICE_VERSION_SHAPE.flags).toBe("");
  });

  it("accepts and refuses what the migration's pattern does, over generated texts, with a floor on each arm", () => {
    const migrationPattern = new RegExp(
      /'([^']*)'/.exec(
        migrations.checkExpression("accounts_privacy_notice_version_shape") ??
          "",
      )?.[1] ?? "",
    );
    const texts = fc.oneof(
      fc.stringMatching(/^[a-z0-9.-]{0,34}$/),
      fc.string({ unit: "binary", maxLength: 6 }),
      fc.constantFrom("2026.1", "", "V1", "v_1", "1.0\n", "a".repeat(33)),
    );
    let accepted = 0;
    let refused = 0;

    fc.assert(
      fc.property(texts, (value) => {
        const isAccepted = refusalOf(value) === undefined;

        expect(isAccepted, value).toBe(migrationPattern.test(value));
        if (isAccepted) accepted += 1;
        else refused += 1;
      }),
      { numRuns: 2_000, seed: 20_261_223 },
    );

    expect(accepted).toBeGreaterThan(100);
    expect(refused).toBeGreaterThan(100);
  });
});

describe("the refusal", () => {
  it.each([
    ["an empty version", ""],
    ["a version with a space", "version 1"],
    ["a version in capitals", "V1"],
    ["a version of 33 characters", "a".repeat(33)],
    ["a version with an underscore", "v_1"],
    ["a version with a trailing newline", "2026.1\n"],
  ])("refuses %s, naming the rule and never the value", (_name, value) => {
    const failure = refusalOf(value);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain(OPERATION);
    expect((failure as Error).message).toContain(
      "accounts_privacy_notice_version_shape",
    );
    if (value.length >= 4) {
      expect(inspect(failure, { depth: 6 })).not.toContain(value);
    }
  });

  it.each([[undefined], [null], [42], [{}], [["2026.1"]]])(
    "refuses %s, which is not text, without coercing it",
    (value) => {
      expect(refusalOf(value)).toBeInstanceOf(Error);
    },
  );

  it("accepts the bounds: one character and thirty-two", () => {
    expect(refusalOf("a")).toBeUndefined();
    expect(refusalOf("a".repeat(32))).toBeUndefined();
    expect(refusalOf("2026.12-a")).toBeUndefined();
  });
});
