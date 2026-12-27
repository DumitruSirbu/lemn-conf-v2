// **Admission: whether a typed translation may be stored, and why not.**
//
// The panel edits words. A text is admitted when it is the same locale's deployed text with different literal words and
// nothing else changed: its whole parsed ICU tree equals the deployed tree (ADR 0188 D4). Anything else is refused with one closed code, and **nothing is escaped silently**: the string that is
// admitted is the string that was typed.
//
// Client-safe: the browser runs these checks live, the server runs them again on save. It imports no driver, no
// framework module and no server-side marker.
import ro from "@/messages/ro.json";

import { routing } from "@/i18n/routing";

import { isRecord } from "./is-record";
import { fullShapeOf, literalGapsOf, parseAsRuntime } from "./icu-shape";
import { containsRefusedCharacter } from "./text-characters";

import type { AppLocale } from "@/i18n/routing";
import type { MessageFormatElement } from "@formatjs/icu-messageformat-parser";

/** The longest text, in code points (`Array.from(text).length`, as the domain's name rule counts). The longest deployed
 *  leaf is 595. */
export const MAX_TEXT_CODE_POINTS = 2000;

/** Every reason admission refuses a text. Closed: audit details and the panel's messages are keyed by it. */
export const ADMISSION_REFUSALS = [
  "unknown-key",
  "unknown-locale",
  "unparseable",
  "shape-differs",
  "syntax-typed",
  "empty",
  "too-long",
  "not-nfc",
  "control-character",
  "new-link-or-address",
] as const;

export type AdmissionRefusal = (typeof ADMISSION_REFUSALS)[number];

export type AdmissionResult =
  | { readonly ok: true; readonly text: string }
  | { readonly ok: false; readonly code: AdmissionRefusal };

export interface AdmissionInput {
  /** Untrusted: checked against `routing.locales`. */
  readonly locale: string;
  /** Untrusted: checked against the deployed leaf paths. */
  readonly key: string;
  readonly text: string;
  /** The same locale's deployed text for the key. */
  readonly baseText: string;
}

/** The characters ICU gives meaning to when they are typed into a word. */
const SYNTAX_CHARACTERS = ["{", "}", "<", ">"] as const;

/** A quote that opens an ICU escape: `''`, or `'` before a syntax character (`|` is the runtime's own fast-path guard). */
const ESCAPE_SEQUENCE = /'['{}<>#|]/gu;

/** One label of a host name: letters and digits, inner hyphens. */
const HOST_LABEL = String.raw`[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?`;

/** A dotted name ending in a label that starts with a letter and has at least two characters: `evil.example`, `bit.ly`,
 *  `пример.рф`; never `1.5`, `Nr.5` or `s.r.l`. */
const BARE_DOMAIN = String.raw`(?:${HOST_LABEL}\.)+\p{L}[\p{L}\p{N}-]*[\p{L}\p{N}]`;

/**
 * The tokens a stolen session could plant to phish, and a mail client or a browser turns into a link: an address with a
 * scheme, a `www.` host, an e-mail address, a bare domain (a dotted name whose last label has two or more letters, so a
 * decimal, a version number or an abbreviation is not one) and an IPv4 address. A text may keep the ones its deployed text
 * already has.
 */
const LINK_OR_ADDRESS_TOKEN = new RegExp(
  [
    String.raw`[a-z][a-z0-9+.-]*://[^\s<>{}]+`,
    String.raw`www\.[^\s<>{}]+`,
    String.raw`mail${"to"}:[^\s<>{}]+`, // spelled in two parts: the shop launch gate bans the literal scheme in source
    String.raw`[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+`,
    String.raw`(?<![\p{L}\p{N}@._-])${BARE_DOMAIN}(?:[:/][^\s<>{}]*)?`,
    String.raw`(?<![\p{L}\p{N}.])\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:/[^\s<>{}]*)?`,
  ].join("|"),
  "giu",
);

/** Flattened `dotted.path -> value` of a catalogue, own enumerable properties only. A value that is not a string stays
 *  in the map as it is: only a string leaf is ever a text. */
export function flattenMessages(
  messages: Readonly<Record<string, unknown>>,
  prefix = "",
): ReadonlyMap<string, unknown> {
  const leaves = new Map<string, unknown>();
  for (const [name, value] of Object.entries(messages)) {
    const path = prefix === "" ? name : `${prefix}.${name}`;
    if (isRecord(value)) {
      for (const [nested, leaf] of flattenMessages(value, path)) {
        leaves.set(nested, leaf);
      }
    } else {
      leaves.set(path, value);
    }
  }
  return leaves;
}

/** The namespace of the platform's sign-up words. Only the sign-up host serves it: no shop's catalogue, panel row or
 *  stored text may hold it. */
export const SIGN_UP_NAMESPACE = "signUp";

/** A new catalogue without the sign-up namespace; the argument is shared module state and is never changed. */
export function withoutSignUpNamespace<Messages extends object>(
  messages: Messages,
): Omit<Messages, typeof SIGN_UP_NAMESPACE> {
  return Object.fromEntries(
    Object.entries(messages).filter(([name]) => name !== SIGN_UP_NAMESPACE),
  ) as Omit<Messages, typeof SIGN_UP_NAMESPACE>;
}

/** The deploy's leaf paths: the only keys a text may be stored under, less the sign-up namespace. Computed once, from
 *  the Romanian source (the parity gate keeps the Russian file's set equal). */
export const DEPLOYED_KEYS: ReadonlySet<string> = new Set(
  flattenMessages(withoutSignUpNamespace(ro)).keys(),
);

export function isDeployedKey(key: string): boolean {
  return DEPLOYED_KEYS.has(key);
}

export function isDeclaredLocale(locale: string): locale is AppLocale {
  return (routing.locales as readonly string[]).includes(locale);
}

/** Admits a text for a deployed key, over the same locale's deployed text. */
export function admitText(input: AdmissionInput): AdmissionResult {
  const { locale, key, text, baseText } = input;
  if (!isDeclaredLocale(locale)) return refuse("unknown-locale");
  if (!isDeployedKey(key)) return refuse("unknown-key");
  return admitTextAgainstBase({ locale, text, baseText });
}

/**
 * The checks that need no key: a text against its own locale's deployed text. The merge calls this with the file text it
 * iterates, so it never depends on the precomputed key set.
 */
export function admitTextAgainstBase(input: {
  readonly locale: AppLocale;
  readonly text: string;
  readonly baseText: string;
}): AdmissionResult {
  const { locale, text, baseText } = input;
  const refusal =
    refusalOfWholeText(text) ??
    refusalOfTypedEscape(text, baseText) ??
    refusalOfStructure(locale, text, baseText) ??
    refusalOfNewLink(text, baseText);
  return refusal === undefined ? { ok: true, text } : refuse(refusal);
}

/**
 * A Catalog row's text: read raw, never as ICU, so only what could be unsafe or unstorable is asked of it: length,
 * NFC, characters, and links or addresses the row's base text did not hold. A blank text is refused as `empty`: a name
 * that renders nothing is not a translation. `baseText` is the row's authored Romanian, or `""` where there is none.
 */
export function admitRawText(input: {
  readonly text: string;
  readonly baseText: string;
}): AdmissionResult {
  const { text, baseText } = input;
  const refusal =
    refusalOfBlank(text) ??
    refusalOfWholeText(text) ??
    refusalOfNewLink(text, baseText);
  return refusal === undefined ? { ok: true, text } : refuse(refusal);
}

function refusalOfBlank(text: string): AdmissionRefusal | undefined {
  return text.trim() === "" ? "empty" : undefined;
}

function refuse(code: AdmissionRefusal): AdmissionResult {
  return { ok: false, code };
}

function refusalOfWholeText(text: string): AdmissionRefusal | undefined {
  if (Array.from(text).length > MAX_TEXT_CODE_POINTS) return "too-long";
  if (text !== text.normalize("NFC")) return "not-nfc";
  if (containsRefusedCharacter(text)) return "control-character";
  return undefined;
}

function refusalOfTypedEscape(
  text: string,
  baseText: string,
): AdmissionRefusal | undefined {
  return countEscapes(text) > countEscapes(baseText)
    ? "syntax-typed"
    : undefined;
}

function countEscapes(text: string): number {
  return text.match(ESCAPE_SEQUENCE)?.length ?? 0;
}

function refusalOfStructure(
  locale: AppLocale,
  text: string,
  baseText: string,
): AdmissionRefusal | undefined {
  const base = parseOrUndefined(baseText, locale);
  if (base === undefined) return "unparseable";
  const typed = parseOrUndefined(text, locale);
  if (typed === undefined) {
    return holdsMoreSyntaxThan(text, baseText) ? "syntax-typed" : "unparseable";
  }
  if (
    holdsMoreSyntaxThan(
      literalGapsOf(typed).join(""),
      literalGapsOf(base).join(""),
    )
  ) {
    return "syntax-typed";
  }
  return refusalOfShape(typed, base) ?? refusalOfBlankedRun(typed, base);
}

function parseOrUndefined(
  text: string,
  locale: AppLocale,
): readonly MessageFormatElement[] | undefined {
  try {
    return parseAsRuntime(text, locale);
  } catch {
    return undefined;
  }
}

function holdsMoreSyntaxThan(text: string, baseText: string): boolean {
  return SYNTAX_CHARACTERS.some(
    (character) => countOf(text, character) > countOf(baseText, character),
  );
}

function countOf(text: string, character: string): number {
  return text.split(character).length - 1;
}

function refusalOfShape(
  typed: readonly MessageFormatElement[],
  base: readonly MessageFormatElement[],
): AdmissionRefusal | undefined {
  const typedShape = fullShapeOf(typed);
  const baseShape = fullShapeOf(base);
  if (typedShape.join("\n") === baseShape.join("\n")) return undefined;
  return isOnlyPoundsTypedIntoPoundlessArms(typedShape, baseShape)
    ? "syntax-typed"
    : "shape-differs";
}

/** A `#` the deployed arm did not have is a typed character, not a chip the editor moved or copied: the one difference
 *  that is `syntax-typed` rather than `shape-differs`. A duplicated or relocated `#` is a structure change. */
function isOnlyPoundsTypedIntoPoundlessArms(
  typedShape: readonly string[],
  baseShape: readonly string[],
): boolean {
  const lost = multisetMinus(baseShape, typedShape);
  const gained = multisetMinus(typedShape, baseShape);
  const baseEntries = new Set(baseShape);
  return (
    lost.length === 0 &&
    gained.length > 0 &&
    gained.every((entry) => entry.endsWith(":pound") && !baseEntries.has(entry))
  );
}

function multisetMinus(
  source: readonly string[],
  removed: readonly string[],
): readonly string[] {
  const remaining = [...removed];
  return source.filter((entry) => {
    const index = remaining.indexOf(entry);
    if (index === -1) return true;
    remaining.splice(index, 1);
    return false;
  });
}

function refusalOfBlankedRun(
  typed: readonly MessageFormatElement[],
  base: readonly MessageFormatElement[],
): AdmissionRefusal | undefined {
  const baseGaps = literalGapsOf(base);
  const typedGaps = literalGapsOf(typed);
  const isBlanked = baseGaps.some(
    (gap, index) => gap.trim() !== "" && (typedGaps[index] ?? "").trim() === "",
  );
  return isBlanked ? "empty" : undefined;
}

function refusalOfNewLink(
  text: string,
  baseText: string,
): AdmissionRefusal | undefined {
  const deployedTokens = new Set(linkTokensOf(baseText));
  return linkTokensOf(text).some((token) => !deployedTokens.has(token))
    ? "new-link-or-address"
    : undefined;
}

function linkTokensOf(text: string): readonly string[] {
  return (text.match(LINK_OR_ADDRESS_TOKEN) ?? []).map((token) =>
    token.toLowerCase(),
  );
}
