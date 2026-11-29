import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  CAPABILITIES,
  ROLES,
  hasCapability,
  type Capability,
  type Role,
} from "../../src/index.js";

/**
 * M13 W7a adversarial pass over `rate-limit.exempt` (ADR 0187 decision 1; A7a-1): the client's set pinned whole, the
 * capability list free of duplicates, and no role name that is not a role (own keys or inherited ones) holding it.
 */
const EXEMPT: Capability = "rate-limit.exempt";
const ROLE_NAMES = Object.keys(ROLES) as Role[];

describe("rate-limit.exempt: who holds it, whole sets pinned (A7a-1)", () => {
  it("the client's set is exactly what it was: its own designs and its own sign-in details", () => {
    expect([...ROLES.client].sort()).toEqual([
      "account.manage.own",
      "design.edit.own",
      "design.read.own",
    ]);
  });

  it("is held by exactly the roles that are not the client", () => {
    expect(ROLE_NAMES.filter((role) => hasCapability(role, EXEMPT))).toEqual([
      "operator",
      "administrator",
    ]);
  });

  it("is listed once, and every role's set lists each capability at most once", () => {
    expect(new Set(CAPABILITIES).size).toBe(CAPABILITIES.length);
    for (const role of ROLE_NAMES) {
      expect(new Set(ROLES[role]).size).toBe(ROLES[role].length);
    }
  });

  it("the operator gained it and nothing else, and the administrator holds every capability a client does not own", () => {
    expect(ROLES.operator).toContain(EXEMPT);
    expect(ROLES.operator).toHaveLength(7);
    expect([...ROLES.administrator].sort()).toEqual(
      CAPABILITIES.filter(
        (capability) =>
          capability !== "design.read.own" && capability !== "design.edit.own",
      ).sort(),
    );
  });
});

describe("a role name that is not a role never holds it (A7-1, A7a-1)", () => {
  const INHERITED_AND_ODD_NAMES = [
    "__proto__",
    "constructor",
    "toString",
    "hasOwnProperty",
    "valueOf",
    "prototype",
    "OPERATOR",
    " operator",
    "operator ",
    "operator\n",
    "operator\u0000",
    "administrator​",
    "",
  ];

  it.each(INHERITED_AND_ODD_NAMES)("%j holds nothing", (name) => {
    expect(hasCapability(name, EXEMPT)).toBe(false);
  });

  it("holds for no arbitrary text but the two staff names", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }), (name) => {
        expect(hasCapability(name, EXEMPT)).toBe(
          name === "operator" || name === "administrator",
        );
      }),
      { numRuns: 500 },
    );
  });
});
