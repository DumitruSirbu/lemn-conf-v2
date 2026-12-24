// Cabinet-type tiers (backlog 382). Every insertable catalogue row is declared here with no default, so a row added
// without a tier fails the catalogue sweep test rather than silently becoming basic.

export const CABINET_TIERS = Object.freeze(["basic", "premium"] as const);
export type CabinetTier = (typeof CABINET_TIERS)[number];

// A frozen record, never exported: a `Map` can be rewritten through its prototype's methods.
const CABINET_TIER_BY_BUILD_ID: Readonly<Record<string, CabinetTier>> =
  Object.freeze({
    "base-cabinet": "basic",
    "base-3drawer": "basic",
    "base-panbank": "basic",
    "base-hob-2drawer": "basic",
    "base-hob-oven": "basic",
    "base-bottle-cargo": "basic",
    "base-sink": "basic",
    "base-dishwasher": "basic",
    "wall-cabinet": "basic",
    "wall-lift": "basic",
    "open-shelf": "basic",
    hood: "basic",
    "tall-pantry": "basic",
    "tall-oven-tower": "basic",
    "tall-fridge-housing": "basic",
    "fridge-free": "basic",
  });

/** The declared build ids as a fresh array, for the catalogue sweep and later the placement-tier rule. */
export function tieredBuildIds(): readonly string[] {
  return Object.keys(CABINET_TIER_BY_BUILD_ID);
}

/** A build id the tier map does not declare: a programming error, never a tier to guess. */
export class UnknownCabinetTypeError extends Error {
  constructor(buildId: string) {
    super(`No cabinet tier declared for build id "${buildId}".`);
    this.name = "UnknownCabinetTypeError";
  }
}

/** The tier a cabinet type belongs to. Own keys only, so `"constructor"` and `"__proto__"` are unknown ids. */
export function cabinetTierOf(buildId: string): CabinetTier {
  const tier = Object.hasOwn(CABINET_TIER_BY_BUILD_ID, buildId)
    ? CABINET_TIER_BY_BUILD_ID[buildId]
    : undefined;
  if (tier === undefined) {
    throw new UnknownCabinetTypeError(buildId);
  }
  return tier;
}
