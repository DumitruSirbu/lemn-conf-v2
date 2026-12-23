import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import { provisioningStatements } from "../src/provisioning-batch.js";
import type { ProvisioningInput } from "../src/provisioning-batch.js";
import {
  LONGEST_TENANT_APEX,
  requireTenantApexShape,
} from "../src/tenant-apex-shape.js";
import { newRecordingExecutor } from "./support/recording-scoped-executor.js";

/**
 * The tenant apex that every canonical host is built on: a plain lower-case host of at least two valid labels. The
 * batch refuses any other before a statement is built, so nothing is sent for it.
 */
const ORGANIZATION = parseOrganizationId(424_242);
const INPUT: ProvisioningInput = {
  signUpId: "signUpIdForTheTest00",
  accountId: "accountIdForTheTest01",
  passwordHash:
    "$argon2id$v=19$m=1,t=1,p=1$c2VudGluZWxzYWx0c2VudGluZWw$c2VudGluZWxoYXNoc2VudGluZWw",
  consentVersion: "1.0",
  versionId: "versionIdForTheTest01",
  tenantApex: "tenants.example.test",
};

const ACCEPTED = [
  "tenants.example.test",
  "sirbu.xyz",
  "a.b",
  "a-b.c-d.example",
  "9.example",
  "x".repeat(63) + ".test",
];

const LONGEST_SLUG = "s".repeat(63);
const HOST_COLUMN_LENGTH = 253;

/** Labels of 63 characters joined by dots, as long as `length` allows. */
function apexOfLength(length: number): string {
  const labels: string[] = [];
  let remaining = length;
  while (remaining > 0) {
    const label = Math.min(63, remaining);
    labels.push("a".repeat(label));
    remaining -= label + 1;
  }
  return labels.join(".");
}

const REFUSED: readonly (readonly [string, string])[] = [
  ["empty", ""],
  ["one label", "test"],
  ["a leading dot", ".tenants.example.test"],
  ["a leading hyphen", "-x.test"],
  ["a leading underscore", "_x.test"],
  ["an underscore in a label", "x_y.test"],
  ["a hyphen at the start of a label", "tenants.-x.test"],
  ["a hyphen at the end of a label", "tenants-.test"],
  ["an empty label", "tenants..test"],
  ["a trailing dot", "tenants.example.test."],
  ["an upper-case letter", "Tenants.example.test"],
  ["a port", "tenants.example.test:8080"],
  ["a slash", "tenants.example.test/x"],
  ["a space", "tenants .example.test"],
  ["a label of 64 characters", `${"x".repeat(64)}.test`],
  ["a non-ASCII letter", "tenants.exämple.test"],
  ["more than 253 characters", `${"a".repeat(60)}.`.repeat(5) + "test"],
];

async function sentFor(tenantApex: string): Promise<number> {
  const { executor, transactions } = newRecordingExecutor(ORGANIZATION);
  try {
    await executor.queryAll(
      (scope) => [...provisioningStatements(scope, { ...INPUT, tenantApex })],
      { repeat: "never" },
    );
  } catch {
    // A refusal is the point.
  }
  return transactions.length;
}

describe("requireTenantApexShape", () => {
  it.each(ACCEPTED)("accepts %s", (apex) => {
    expect(() => {
      requireTenantApexShape(apex);
    }).not.toThrow();
  });

  it.each(REFUSED)("refuses %s", (_reason, apex) => {
    expect(() => {
      requireTenantApexShape(apex);
    }).toThrow(RangeError);
  });

  it("leaves room for the longest slug in the host column, and not a character more", () => {
    const longest = apexOfLength(LONGEST_TENANT_APEX);
    const tooLong = apexOfLength(LONGEST_TENANT_APEX + 1);

    expect(longest).toHaveLength(LONGEST_TENANT_APEX);
    expect(`${LONGEST_SLUG}.${longest}`).toHaveLength(HOST_COLUMN_LENGTH);
    expect(() => {
      requireTenantApexShape(longest);
    }).not.toThrow();
    expect(tooLong).toHaveLength(LONGEST_TENANT_APEX + 1);
    expect(() => {
      requireTenantApexShape(tooLong);
    }).toThrow(RangeError);
  });

  it("holds none of the refused apex in its message", () => {
    expect(() => {
      requireTenantApexShape("Secret-Apex_.test");
    }).toThrow(/^(?!.*secret)/is);
  });

  it("accepts any host made of valid labels and refuses it once a character that no label may hold is added", () => {
    const label = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
    const apexes = fc
      .array(label, { minLength: 2, maxLength: 4 })
      .map((labels) => labels.join("."));
    const bad = fc.constantFrom(".", "-", "_", " ", ":", "/", "A", "é");

    fc.assert(
      fc.property(apexes, bad, (apex, character) => {
        requireTenantApexShape(apex);
        expect(() => {
          requireTenantApexShape(character + apex);
        }).toThrow(RangeError);
        expect(() => {
          requireTenantApexShape(apex + character);
        }).toThrow(RangeError);
      }),
      { numRuns: 200, seed: 20_261_224 },
    );
  });
});

describe("the batch with a refused apex", () => {
  it.each(REFUSED)("sends nothing for %s", async (_reason, apex) => {
    expect(await sentFor(apex)).toBe(0);
  });

  it("sends the batch for an accepted apex", async () => {
    expect(await sentFor(INPUT.tenantApex)).toBe(1);
  });
});
