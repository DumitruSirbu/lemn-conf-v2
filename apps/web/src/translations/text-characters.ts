// The characters no translation may carry, in one client-safe module: the panel's live checks run in the browser, and the
// mail sender that first named the class cannot be imported by a browser module.

/** A character that ends or breaks a line, as the domain names the categories. The notice asks this same class of
 *  every line it writes, so what it writes passes the predicate. `mail-sender.ts` re-exports it; this is its one
 *  definition. */
export const LINE_BREAKING_CHARACTER = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** Format and private-use characters: the bidi marks, embeddings and isolates that reorder the text around them (a
 *  translation holding one can show one word and mean another), and the zero-width, joiner, word-joiner, soft-hyphen and
 *  byte-order characters that render nothing, so a link or a blank could hide behind them. The deployed files hold none. */
export const NON_RENDERING_CHARACTER = /[\p{Cf}\p{Co}]/u;

/** Whether a text holds a control, line-separator, paragraph-separator, format or private-use character. */
export function containsRefusedCharacter(text: string): boolean {
  return (
    LINE_BREAKING_CHARACTER.test(text) || NON_RENDERING_CHARACTER.test(text)
  );
}
