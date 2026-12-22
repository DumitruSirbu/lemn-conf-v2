import { RESERVED_SUBDOMAINS } from "./reserved-subdomains.js";

/** The `organizations_slug_is_a_dns_label` check of the `organizations` table. */
const DNS_LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** In characters: the product's own limits, inside the 63 the table allows. */
export const SUBDOMAIN_MIN_LENGTH = 3;
export const SUBDOMAIN_MAX_LENGTH = 40;

/** DNS reserves labels with "--" in the third and fourth characters; "xn--" (punycode) can imitate another name. */
const RESERVED_LABEL_MARKER = "--";
const RESERVED_LABEL_MARKER_INDEX = 2;

const RESERVED_WORDS: ReadonlySet<string> = new Set(
  Object.values(RESERVED_SUBDOMAINS).flat(),
);

export type SubdomainRefusalCode = "reserved" | "invalid";

export type SubdomainJudgement =
  | { readonly ok: true; readonly slug: string }
  | { readonly ok: false; readonly code: SubdomainRefusalCode };

/** Judges request text exactly as given: nothing is trimmed or normalised, so an accepted `slug` is the input. */
export function judgeSubdomain(candidate: unknown): SubdomainJudgement {
  if (typeof candidate !== "string") return { ok: false, code: "invalid" };
  // Before the shape, so that "ADMIN" and the two-letter "ro" answer `reserved`.
  if (isReservedInAnyCase(candidate)) return { ok: false, code: "reserved" };
  if (!isSubdomainShape(candidate)) return { ok: false, code: "invalid" };
  return { ok: true, slug: candidate };
}

/** The shape alone: a reserved word such as "lemnaria" passes. */
export function isSubdomainShape(candidate: string): boolean {
  return (
    candidate.length >= SUBDOMAIN_MIN_LENGTH &&
    candidate.length <= SUBDOMAIN_MAX_LENGTH &&
    DNS_LABEL.test(candidate) &&
    !hasReservedLabelMarker(candidate)
  );
}

function isReservedInAnyCase(candidate: string): boolean {
  return RESERVED_WORDS.has(candidate.toLowerCase());
}

function hasReservedLabelMarker(candidate: string): boolean {
  return candidate.startsWith(
    RESERVED_LABEL_MARKER,
    RESERVED_LABEL_MARKER_INDEX,
  );
}
