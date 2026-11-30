// The characters no translation may carry, in one client-safe module: the panel's live checks run in the browser, and the
// mail sender that first named the class cannot be imported by a browser module.

/** A character that ends or breaks a line, as the domain names the categories. The notice asks this same class of
 *  every line it writes, so what it writes passes the predicate. `mail-sender.ts` re-exports it; this is its one
 *  definition. */
export const LINE_BREAKING_CHARACTER = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** The characters that reorder or isolate the text around them: the Arabic letter mark, the left-to-right and
 *  right-to-left marks, the embeddings and overrides, the isolates. The domain's widest set
 *  (`preset-name-rule.ts`'s `BIDI_CHARACTER`); a translation holding one can show one word and mean another. */
export const BIDI_CONTROL_CHARACTER =
  /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;

/** Whether a text holds a control, line-separator, paragraph-separator or bidi-control character. */
export function containsRefusedCharacter(text: string): boolean {
  return (
    LINE_BREAKING_CHARACTER.test(text) || BIDI_CONTROL_CHARACTER.test(text)
  );
}
