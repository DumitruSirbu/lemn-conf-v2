import { fc } from "@fast-check/vitest";

/**
 * An independent model of `organization_settings` as section 5 of the M23 W2 plan describes it (migration `0057`), and
 * generators of rows that sit on both sides of every one of its lines. Written from the plan's SQL and not from
 * `src/organization-settings.ts`: no regular expression, bound or helper is shared with it. `qa-m23-w2-s2-model-is-
 * section-5.adversarial.test.ts` checks these constants against the plan's own text, so the model cannot drift from the
 * document it models.
 */
export interface RowFields {
  readonly locales: unknown;
  readonly defaultLocale: unknown;
  readonly displayName: unknown;
  readonly notificationAddress: unknown;
  readonly usesDeploymentNotificationAddress: unknown;
  readonly usesDeploymentShopPhone: unknown;
  readonly usesDeploymentOrigin: unknown;
}

export const SECTION_5 = {
  localeCount: { least: 1, most: 8 },
  joinedPattern: "^[a-z]{2}(,[a-z]{2})*$",
  joinedLengthFactor: 3,
  joinedLengthOffset: 1,
  displayName: { least: 1, most: 120 },
  notificationAddress: { least: 3, most: 254 },
} as const;

/** `char_length`: code points, counted by hand so that no `Array.from` or spread is shared with the code under test. */
export function codePointLength(text: string): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    const next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
    const startsPair = unit >= 0xd800 && unit <= 0xdbff;
    const endsPair = next >= 0xdc00 && next <= 0xdfff;
    if (startsPair && endsPair) index += 1;
    count += 1;
  }
  return count;
}

/**
 * What the table says of a one-dimensional `text[]`. `withLengthLine` false is section 5 as it stood before its last
 * line, kept to show the line is what refuses an element that holds two codes.
 */
export function tableAcceptsLocales(
  locales: unknown,
  withLengthLine = true,
): boolean {
  if (!Array.isArray(locales)) return false;
  const count = locales.length;
  const { least, most } = SECTION_5.localeCount;
  if (count < least || count > most) return false;
  if (locales.some((element) => element === null)) return false;
  if (!locales.every((element) => typeof element === "string")) return false;
  const joined = locales.join(",");
  if (!new RegExp(SECTION_5.joinedPattern).test(joined)) return false;
  if (!withLengthLine) return true;
  return (
    codePointLength(joined) ===
    SECTION_5.joinedLengthFactor * count - SECTION_5.joinedLengthOffset
  );
}

/** Every line of section 5 on one row, which the table would hold. */
export function tableAcceptsRow(row: RowFields): boolean {
  if (!tableAcceptsLocales(row.locales)) return false;
  const { defaultLocale, displayName, notificationAddress } = row;
  if (typeof defaultLocale !== "string") return false;
  if (!(row.locales as string[]).includes(defaultLocale)) return false;
  if (!isTextBetween(displayName, SECTION_5.displayName)) return false;
  const isAbsent = notificationAddress === null;
  if (
    !isAbsent &&
    !isTextBetween(notificationAddress, SECTION_5.notificationAddress)
  ) {
    return false;
  }
  return [
    row.usesDeploymentNotificationAddress,
    row.usesDeploymentShopPhone,
    row.usesDeploymentOrigin,
  ].every((flag) => typeof flag === "boolean");
}

/** What a `text` column cannot hold: a NUL, or a half of a surrogate pair. By hand, so no rule is shared with the code. */
export function canBeStoredAsText(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit === 0) return false;
    if (unit < 0xd800 || unit > 0xdfff) continue;
    const next = index + 1 < text.length ? text.charCodeAt(index + 1) : 0;
    const isPair = unit <= 0xdbff && next >= 0xdc00 && next <= 0xdfff;
    if (!isPair) return false;
    index += 1;
  }
  return true;
}

/** The table's rule and the one rule it cannot hold, a locale named twice (the store may be stricter: the ruling). */
export function storeAcceptsRow(row: RowFields): boolean {
  if (!tableAcceptsRow(row)) return false;
  const locales = row.locales as string[];
  return new Set(locales).size === locales.length;
}

function isTextBetween(
  value: unknown,
  { least, most }: { readonly least: number; readonly most: number },
): boolean {
  if (typeof value !== "string" || !canBeStoredAsText(value)) return false;
  const length = codePointLength(value);
  return length >= least && length <= most;
}

// ---------------------------------------------------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------------------------------------------------

const GOOD_CODES = ["ro", "ru", "xx", "de", "en", "fr", "it", "es", "pl", "nl"];
const BAD_ELEMENTS = [
  "",
  "r",
  "ron",
  "RO",
  "Ro",
  "ro,ru",
  "r,",
  "ru,",
  ",",
  ",ru",
  " ro",
  "ro ",
  "ro\n",
  "\nro",
  "ｒｏ",
  "é",
  "r1",
  "ro,ru,ro",
  "a,b,c",
  "ro\u0000",
];

const localeElement: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 12, arbitrary: fc.constantFrom(...GOOD_CODES) },
  { weight: 5, arbitrary: fc.constantFrom(...BAD_ELEMENTS) },
  { weight: 1, arbitrary: fc.constant(null) },
  { weight: 1, arbitrary: fc.constantFrom(1, undefined, true) },
);

export const localesArbitrary: fc.Arbitrary<unknown[]> = fc.array(
  localeElement,
  { minLength: 0, maxLength: 10 },
);

const TEXT_UNITS = [
  "a",
  "ж",
  "\u{1F600}",
  "e\u0301",
  "\u200d",
  " ",
  "\n",
  "\u{10FFFF}",
  "\u{1F468}\u200d\u{1F469}\u200d\u{1F467}",
];

const UNSTORABLE_UNITS = ["\u0000", "\ud800", "\udc00"];

/** Unstorable text is rare, so that enough of the generated rows are ones a table holds. */
const textUnit = fc.oneof(
  { weight: 24, arbitrary: fc.constantFrom(...TEXT_UNITS) },
  { weight: 1, arbitrary: fc.constantFrom(...UNSTORABLE_UNITS) },
);

/** Text of a given unit repeated near a bound, or short noise: lengths straddle 0, 1, 2, 3, 120, 121, 254 and 255. */
function textNear(bounds: readonly number[], maxRepeat: number) {
  const atBound = fc
    .tuple(textUnit, fc.constantFrom(...bounds))
    .chain(([unit, bound]) =>
      fc
        .integer({ min: -1, max: 1 })
        .map((delta) => unit.repeat(Math.max(0, bound + delta))),
    );
  const anywhere = fc
    .tuple(textUnit, fc.integer({ min: 0, max: maxRepeat }))
    .map(([unit, count]) => unit.repeat(count));
  const mixed = fc
    .array(textUnit, { minLength: 0, maxLength: 6 })
    .map((units) => units.join(""));
  return fc.oneof(atBound, anywhere, mixed);
}

const displayNameArbitrary: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 12, arbitrary: textNear([1, 120], 124) },
  { weight: 1, arbitrary: fc.constantFrom(null, undefined, 7, ["a"]) },
);

const notificationAddressArbitrary: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 4, arbitrary: fc.constant(null) },
  { weight: 10, arbitrary: textNear([3, 254], 257) },
  { weight: 1, arbitrary: fc.constantFrom(undefined, 7) },
);

const flagArbitrary: fc.Arbitrary<unknown> = fc.oneof(
  { weight: 12, arbitrary: fc.boolean() },
  { weight: 1, arbitrary: fc.constantFrom("true", 1, null, undefined) },
);

/** A row whose default is, most of the time, one of its own locales, so the default rule is reached and not shadowed. */
export const rowArbitrary: fc.Arbitrary<RowFields> = fc
  .tuple(
    localesArbitrary,
    fc.nat({ max: 9 }),
    fc.oneof(
      { weight: 6, arbitrary: fc.constant("own") },
      { weight: 1, arbitrary: fc.constantFrom("xx", "ro", "", null, 1) },
    ),
    displayNameArbitrary,
    notificationAddressArbitrary,
    flagArbitrary,
    flagArbitrary,
    flagArbitrary,
  )
  .map(
    ([locales, pick, defaultChoice, name, address, a, b, c]): RowFields => ({
      locales,
      defaultLocale:
        defaultChoice === "own"
          ? (locales[pick % (locales.length || 1)] ?? "ro")
          : defaultChoice,
      displayName: name,
      notificationAddress: address,
      usesDeploymentNotificationAddress: a,
      usesDeploymentShopPhone: b,
      usesDeploymentOrigin: c,
    }),
  );

/** The driver's answer for a row: the statement's column names, `locales` as parsed JSON. */
export function driverRowOf(row: RowFields): Record<string, unknown> {
  return {
    locales: row.locales,
    default_locale: row.defaultLocale,
    display_name: row.displayName,
    notification_address: row.notificationAddress,
    uses_deployment_notification_address: row.usesDeploymentNotificationAddress,
    uses_deployment_shop_phone: row.usesDeploymentShopPhone,
    uses_deployment_origin: row.usesDeploymentOrigin,
  };
}
