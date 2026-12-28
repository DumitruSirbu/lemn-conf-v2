import {
  ORGANIZATION_KINDS as DOMAIN_ORGANIZATION_KINDS,
  type OrganizationKind as DomainOrganizationKind,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  ORGANIZATION_KINDS as PERSISTENCE_ORGANIZATION_KINDS,
  type OrganizationKind as PersistenceOrganizationKind,
} from "../src/organization-directory.js";

type MutuallyAssignable<First, Second> = [First] extends [Second]
  ? [Second] extends [First]
    ? true
    : false
  : false;

// Compile-time half: `pnpm run typecheck` turns red when one side gains a kind the other lacks.
const kindTypesAreMutuallyAssignable: MutuallyAssignable<
  DomainOrganizationKind,
  PersistenceOrganizationKind
> = true;

describe("the organization kinds the domain and persistence declare", () => {
  it("are the same set, so a kind added to one side alone fails here", () => {
    expect([...DOMAIN_ORGANIZATION_KINDS].sort()).toEqual(
      [...PERSISTENCE_ORGANIZATION_KINDS].sort(),
    );
  });

  it("are mutually assignable types", () => {
    expect(kindTypesAreMutuallyAssignable).toBe(true);
  });
});
