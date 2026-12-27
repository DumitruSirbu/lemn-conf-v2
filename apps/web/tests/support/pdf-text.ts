// The words of an uncompressed PDF written with one embedded Identity-H font, as its bytes spell them: every `<hex> Tj`
// in the content streams, its glyph numbers mapped back to characters through the font's `ToUnicode` table. Test-only, and
// no more of a PDF reader than that one file shape needs.
const GLYPH_TO_CHARACTER = /<([0-9a-f]{4})>\s*<([0-9a-f]{4})>/giu;
const SHOWN_TEXT = /<([0-9a-f]+)>\s*Tj/giu;
const GLYPH_DIGITS = 4;

export function textShownIn(pdfAsLatin1: string): string[] {
  const table = unicodeTableOf(pdfAsLatin1);
  return [...pdfAsLatin1.matchAll(SHOWN_TEXT)].map(([, glyphs]) =>
    (glyphs?.match(new RegExp(`.{${String(GLYPH_DIGITS)}}`, "gu")) ?? [])
      .map((glyph) => table.get(glyph.toLowerCase()) ?? "\uFFFD")
      .join(""),
  );
}

function unicodeTableOf(pdfAsLatin1: string): Map<string, string> {
  const start = pdfAsLatin1.indexOf("beginbfchar");
  const end = pdfAsLatin1.indexOf("endbfchar", start);
  if (start === -1 || end === -1)
    throw new Error("the PDF has no ToUnicode table");
  const table = new Map<string, string>();
  for (const [, glyph, character] of pdfAsLatin1
    .slice(start, end)
    .matchAll(GLYPH_TO_CHARACTER)) {
    if (glyph !== undefined && character !== undefined)
      table.set(
        glyph.toLowerCase(),
        String.fromCharCode(parseInt(character, 16)),
      );
  }
  return table;
}
