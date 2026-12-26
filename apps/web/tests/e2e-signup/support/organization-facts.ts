import { expect } from "@playwright/test";

import { TENANT_APEX } from "../servers";
import { isHashOf } from "./argon2-check";
import {
  factsOfOrganization,
  signUpRowCount,
  signUpRowOfToken,
  type DrawnToken,
  type OrganizationFacts,
  type PlantedSignUp,
} from "./sign-up-rows";

// What a confirmed sign-up must have made, asserted where it landed: the one organization, its canonical host, its one
// administrator holding a hash of a password someone chose, and the price book's first version with its draft. The
// sign-up row is consumed and holds no address any more.

export async function expectOneOrganizationOf(
  planted: PlantedSignUp,
): Promise<OrganizationFacts> {
  const facts = await factsOfOrganization(planted.slug);
  expect(facts.organizations, "one organization of this slug").toBe(1);
  expect(facts.domains, "its one host, under the apex").toEqual([
    `${planted.slug}.${TENANT_APEX}`,
  ]);
  expect(facts.canonicalDomains, "that host is canonical").toBe(1);
  expect(facts.administrators, "one administrator").toHaveLength(1);
  const [administrator] = facts.administrators;
  expect(administrator).toMatchObject({
    email: planted.email,
    role: "administrator",
  });
  expect(
    administrator?.email_verified_at ?? null,
    "the address was confirmed (a missing column is no confirmation either)",
  ).not.toBeNull();
  expect(
    administrator?.privacy_notice_version,
    "the version of the terms the administrator accepted",
  ).toMatch(/^[a-z0-9.-]{1,32}$/);
  expect(facts.priceBookVersions, "the first price book version").toBe(1);
  expect(facts.priceBookDrafts, "the price book's draft").toBe(1);
  return facts;
}

export async function expectSignUpConsumedInto(
  planted: PlantedSignUp,
  organizationId: number | undefined,
): Promise<void> {
  const row = await signUpRowOfToken(planted.token);
  expect(row?.consumed_at, "the sign-up row is consumed").not.toBeNull();
  expect(Number(row?.organization_id)).toBe(organizationId);
  expect(row?.email, "a consumed row holds no address").toBeNull();
  expect(row?.email_normal_form).toBeNull();
  expect(await signUpRowCount(planted.slug)).toBe(1);
}

/** Whether the stored hash of the one administrator was made from `password`. */
export async function administratorHashIsOf(
  facts: OrganizationFacts,
  password: string,
): Promise<boolean> {
  return isHashOf(String(facts.administrators[0]?.password_hash), password);
}

export async function expectNothingMadeFor(
  planted: PlantedSignUp,
): Promise<void> {
  const facts = await factsOfOrganization(planted.slug);
  expect(facts.organizations).toBe(0);
  expect(facts.administrators).toHaveLength(0);
  const row = await signUpRowOfToken(planted.token);
  expect(row?.consumed_at, "the row is still unconsumed").toBeNull();
}

export function expectTokenInNoRequest(
  token: DrawnToken,
  watched: { urls: readonly string[]; referers: readonly string[] },
): void {
  for (const seen of [...watched.urls, ...watched.referers]) {
    expect(seen, "no request URL or Referer holds the token").not.toContain(
      token.value,
    );
  }
}
