import { createHash, randomBytes } from "node:crypto";

import { generateAccountId } from "@lemnaria/persistence";

import { ownerQuery, countOf, type Row } from "./owner-database";

// The rows the specs plant and read as the owner. A sign-up row is planted with the hash of a token the spec drew, which
// is what the mail's link would have carried, so the confirmation page can be opened without reading a mail.

const TOKEN_BYTES = 32;
const LIFETIME_HOURS = 24;

export interface DrawnToken {
  /** What the link carries after `#t=`: 43 URL-safe characters. */
  readonly value: string;
  /** What the table keeps: the SHA-256 of the value, as 64 hexadecimal characters. */
  readonly hash: string;
}

export function drawToken(): DrawnToken {
  const value = randomBytes(TOKEN_BYTES).toString("base64url");
  return {
    value,
    hash: createHash("sha256").update(value, "utf8").digest("hex"),
  };
}

export interface PlantedSignUp {
  readonly slug: string;
  readonly displayName: string;
  readonly email: string;
  readonly token: DrawnToken;
}

export interface SignUpToPlant {
  readonly slug: string;
  readonly displayName?: string;
  /** How old the row is: a row older than its 24 hours is expired, and both its stamps are moved back. */
  readonly ageHours?: number;
}

/** A sign-up row for `slug`, live unless `ageHours` is past the lifetime. Its address is `<slug>@example.test`. */
export async function plantSignUp({
  slug,
  displayName = `Planted ${slug}`,
  ageHours = 0,
}: SignUpToPlant): Promise<PlantedSignUp> {
  const token = drawToken();
  const email = `${slug}@example.test`;
  await ownerQuery(
    `insert into organization_signups (
       id, token_hash, slug, display_name, email, email_normal_form, locales, default_locale, created_at, expires_at
     ) values (
       $1, $2, $3, $4, $5, $5, array['ro'], 'ro',
       now() - ($6::double precision * interval '1 hour'),
       now() - ($6::double precision * interval '1 hour') + ($7::double precision * interval '1 hour')
     )`,
    [
      generateAccountId(),
      token.hash,
      slug,
      displayName,
      email,
      ageHours,
      LIFETIME_HOURS,
    ],
  );
  return { slug, displayName, email, token };
}

/** The unconsumed row that holds `slug`, as the owner sees it, or nothing. */
export async function heldRowOf(slug: string): Promise<Row | undefined> {
  const [row] = await ownerQuery(
    "select * from organization_signups where slug = $1::text and consumed_at is null",
    [slug],
  );
  return row;
}

export async function signUpRowCount(slug: string): Promise<number> {
  return countOf(
    "select count(*)::int as count from organization_signups where slug = $1::text",
    [slug],
  );
}

/** The row of a sign-up by the hash of its token, which is how the confirmation finds it. */
export async function signUpRowOfToken(
  token: DrawnToken,
): Promise<Row | undefined> {
  const [row] = await ownerQuery(
    "select * from organization_signups where token_hash = $1::text",
    [token.hash],
  );
  return row;
}

export interface OrganizationFacts {
  readonly organizations: number;
  readonly organizationId: number | undefined;
  readonly domains: readonly string[];
  readonly canonicalDomains: number;
  readonly administrators: readonly Row[];
  readonly priceBookVersions: number;
  readonly priceBookDrafts: number;
}

/** Everything the confirmation is meant to create for a slug, counted where it lands. */
export async function factsOfOrganization(
  slug: string,
): Promise<OrganizationFacts> {
  const organizations = await ownerQuery(
    "select id::int as id from organizations where slug = $1::text",
    [slug],
  );
  const organizationId = organizations[0]?.id as number | undefined;
  if (organizationId === undefined) {
    return {
      organizations: organizations.length,
      organizationId,
      domains: [],
      canonicalDomains: 0,
      administrators: [],
      priceBookVersions: 0,
      priceBookDrafts: 0,
    };
  }
  const domains = await ownerQuery(
    "select host, is_canonical from organization_domains where organization_id = $1::bigint order by host",
    [organizationId],
  );
  return {
    organizations: organizations.length,
    organizationId,
    domains: domains.map((row) => String(row.host)),
    canonicalDomains: domains.filter((row) => row.is_canonical === true).length,
    administrators: await ownerQuery(
      "select id, email, role, password_hash, privacy_notice_version, email_verified_at from accounts where organization_id = $1::bigint",
      [organizationId],
    ),
    priceBookVersions: await countOf(
      "select count(*)::int as count from price_book_versions where organization_id = $1::bigint",
      [organizationId],
    ),
    priceBookDrafts: await countOf(
      "select count(*)::int as count from price_book_draft where organization_id = $1::bigint",
      [organizationId],
    ),
  };
}
