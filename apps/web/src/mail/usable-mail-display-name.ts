import { LINE_BREAKING_CHARACTER } from "@/translations/text-characters";

// Client-safe: the sign-up form asks this rule in the browser, so nothing here may import from `lib/server`.

const FORMAT_CHARACTER = /\p{Cf}/u;
// Private-use characters have no meaning of their own: what a reader draws for one is not what the sender wrote.
const PRIVATE_USE_CHARACTER = /\p{Co}/u;
// Half of a surrogate pair. UTF-8 cannot write it, so the library rewrites it to U+FFFD, and no table can hold one.
const LONE_SURROGATE = /\p{Cs}/u;
// What opens an RFC 2047 encoded word. Readers differ on the malformed ones they still decode, into text the other rules
// never saw, and every one of them needs this opener.
const ENCODED_WORD_OPENER = "=?";
// Characters that draw nothing. U+2800 (braille blank) is not default-ignorable but is as empty.
const VISIBLE_CHARACTER =
  /[^\p{White_Space}\p{Default_Ignorable_Code_Point}\p{M}\u2800]/u;

declare const usableMailDisplayNameBrand: unique symbol;

/**
 * A name `isUsableMailDisplayName` accepted. It is only a type, and only that guard makes one, so a function that asks
 * for it cannot be handed a string nobody judged.
 */
export type UsableMailDisplayName = string & {
  readonly [usableMailDisplayNameBrand]: true;
};

/**
 * Whether a name may stand as a From display name and as `{brand}` in a subject. Refused, never rewritten: a control,
 * format, line-separator, paragraph-separator or private-use character (the format class holds the bidi marks and the
 * zero-width characters, which reorder or hide the text around them); half of a surrogate pair, which no table can hold
 * and the library would write as U+FFFD; the opener of an encoded word, which a reader may decode into any of those;
 * and a name with nothing to see, which the library writes as the bare address and so reads as the deployment's. A
 * value that is not a string is refused.
 */
export function isUsableMailDisplayName(
  name: unknown,
): name is UsableMailDisplayName {
  return (
    typeof name === "string" &&
    VISIBLE_CHARACTER.test(name) &&
    !LINE_BREAKING_CHARACTER.test(name) &&
    !FORMAT_CHARACTER.test(name) &&
    !PRIVATE_USE_CHARACTER.test(name) &&
    !LONE_SURROGATE.test(name) &&
    !name.includes(ENCODED_WORD_OPENER)
  );
}
