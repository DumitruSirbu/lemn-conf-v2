import { describe, expect, it } from "vitest";

import {
  describeWhereTheRunIs,
  reasonsTheConnectionIsNotTheApplicationRole,
} from "./support/connection-facts.js";
import type { ConnectionFacts } from "./support/connection-facts.js";

const THE_APPLICATION_ROLE: ConnectionFacts = {
  databaseName: "some-database",
  roleName: "some-role",
  isSuperuser: false,
  memberOf: [],
  designsExists: true,
  isDesignsOwnerOrMemberOfIt: false,
  isSchemaOwnerOrMemberOfIt: false,
  canCreateInSchema: false,
};

describe("reasonsTheConnectionIsNotTheApplicationRole", () => {
  it("finds nothing against a role with no attribute, membership or ownership", () => {
    expect(
      reasonsTheConnectionIsNotTheApplicationRole(THE_APPLICATION_ROLE),
    ).toEqual([]);
  });

  it.each<[string, Partial<ConnectionFacts>, RegExp]>([
    ["a superuser", { isSuperuser: true }, /superuser/],
    [
      "a member of another role",
      { memberOf: ["neon_superuser"] },
      /neon_superuser/,
    ],
    [
      "the owner of designs",
      { isDesignsOwnerOrMemberOfIt: true },
      /owns public\.designs/,
    ],
    ["a database with no designs table", { designsExists: false }, /not found/],
  ])("refuses %s, saying what it found", (_label, difference, wording) => {
    const reasons = reasonsTheConnectionIsNotTheApplicationRole({
      ...THE_APPLICATION_ROLE,
      ...difference,
    });

    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toMatch(wording);
  });

  it("refuses the staging owner as measured on 2026-12-15: not a superuser, but a member of two roles and the owner of every table (W8b-7)", () => {
    const stagingOwner: ConnectionFacts = {
      ...THE_APPLICATION_ROLE,
      roleName: "the-owner",
      memberOf: ["app_m18", "neon_superuser"],
      isDesignsOwnerOrMemberOfIt: true,
      isSchemaOwnerOrMemberOfIt: true,
      canCreateInSchema: true,
    };

    const reasons = reasonsTheConnectionIsNotTheApplicationRole(stagingOwner);

    expect(reasons).toEqual([
      "it is a member of app_m18, neon_superuser",
      "it owns public.designs or is a member of the role that does",
    ]);
  });

  it("lists every reason at once", () => {
    const reasons = reasonsTheConnectionIsNotTheApplicationRole({
      ...THE_APPLICATION_ROLE,
      isSuperuser: true,
      memberOf: ["a"],
      isDesignsOwnerOrMemberOfIt: true,
    });

    expect(reasons).toHaveLength(3);
  });
});

describe("describeWhereTheRunIs", () => {
  it("names the database and the role as the server gave them", () => {
    expect(describeWhereTheRunIs(THE_APPLICATION_ROLE)).toBe(
      'reached database "some-database" as role "some-role"',
    );
  });
});
