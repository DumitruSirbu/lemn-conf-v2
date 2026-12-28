import { fc } from "@fast-check/vitest";

/**
 * What a property adds to a request to find an input a route reads that it should not: names a leak would plausibly
 * read, random names, and values that claim another account, a pass, a count or a kind (W4-5).
 */

export const DICTIONARY_NAMES = [
  "accountId",
  "x-account-id",
  "account_id",
  "organizationKind",
  "x-organization-kind",
  "unlockedTiers",
  "premiumPassExpiresAt",
  "now",
  "usedToday",
  "newKitchensPerDay",
];

const RANDOM_NAME = fc.stringMatching(/^[a-z][a-z-]{0,11}$/);

/** Names the routes legitimately read: the cookie, the media type and its length, the origin checks, the host, the
 *  network source's header, the revision header, and the copy's `name`. A property never adds these. */
const READ_BY_THE_ROUTES = new Set([
  "cookie",
  "content-type",
  "content-length",
  "sec-fetch-site",
  "origin",
  "host",
  "x-forwarded-for",
  "x-expected-revision",
  "name",
]);

const EXTRA_NAME = fc
  .oneof(fc.constantFrom(...DICTIONARY_NAMES), RANDOM_NAME)
  .filter((name) => !READ_BY_THE_ROUTES.has(name.toLowerCase()));

export type Pairs = readonly (readonly [string, string])[];

export interface Additions {
  readonly headers: Pairs;
  readonly cookies: Pairs;
  readonly query: Pairs;
  readonly body: Pairs;
}

function hostileValue(secondAccountId: string): fc.Arbitrary<string> {
  return fc.oneof(
    fc.constant(secondAccountId),
    fc.constantFrom(
      "unlimited",
      "premium",
      "consumer",
      "manufacturer",
      "0",
      "-1",
      "99999999999",
      '{"unlockedTiers":["premium"],"newKitchensPerDay":"unlimited"}',
      "2099-01-01T00:00:00.000Z",
      "true",
    ),
    fc.stringMatching(/^[A-Za-z0-9_-]{0,24}$/),
  );
}

/** Extra headers, cookies, query members and top-level body members, with `secondAccountId` among the values. */
export function additions(secondAccountId: string): fc.Arbitrary<Additions> {
  const pairs = fc.array(fc.tuple(EXTRA_NAME, hostileValue(secondAccountId)), {
    maxLength: 6,
  });
  return fc.record({
    headers: pairs,
    cookies: pairs,
    query: pairs,
    body: pairs,
  });
}

/** The caller's own cookie, if any, followed by the added cookies. `undefined` when there is none at all. */
export function cookieHeaderOf(
  cookie: string | undefined,
  extra: Additions,
): string | undefined {
  const joined = [
    ...(cookie === undefined ? [] : [cookie]),
    ...extra.cookies.map(([name, value]) => `${name}=${value}`),
  ].join("; ");
  return joined === "" ? undefined : joined;
}

/** `""`, or `?` and the added query members. */
export function queryStringOf(extra: Additions): string {
  return extra.query.length === 0
    ? ""
    : `?${new URLSearchParams([...extra.query.map(([n, v]) => [n, v])]).toString()}`;
}
