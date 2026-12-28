// The button exists only on the consumer's review (C-16): the share view, the editor and the done page render none, and
// nothing that makes the PDF is reached from them.
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { filesUnder } from "../support/files-under";

const SRC = join(import.meta.dirname, "../../src");
const SOURCES = filesUnder(SRC).map((path) => ({
  name: relative(SRC, path),
  text: readFileSync(path, "utf8"),
}));

function importersOf(moduleName: string): string[] {
  const named = new RegExp(`["'][^"']*/${moduleName}["']`, "u");
  return SOURCES.filter(({ text }) => named.test(text)).map(({ name }) => name);
}

/** Whether `text` draws a `<ReviewScene>` carrying an `isCapturable` attribute, read through the parser so a prop whose value
 *  holds `>` (an arrow function, a generic) cannot hide it. */
function drawsACapturableReviewScene(text: string): boolean {
  const file = ts.createSourceFile(
    "scene.tsx",
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let found = false;
  const visit = (node: ts.Node): void => {
    if (
      (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
      node.tagName.getText(file) === "ReviewScene" &&
      node.attributes.properties.some(
        (attribute) =>
          ts.isJsxAttribute(attribute) &&
          attribute.name.getText(file) === "isCapturable",
      )
    ) {
      found = true;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

describe("who reaches the download", () => {
  it("is drawn by the consumer review screen alone", () => {
    expect(importersOf("download-pdf-button")).toEqual([
      "app/d/[id]/review/document-review-screen.tsx",
    ]);
  });

  it("is driven by the button alone", () => {
    expect(importersOf("use-kitchen-pdf")).toEqual([
      "review/download-pdf-button.tsx",
    ]);
  });

  it("is built by the hook alone", () => {
    expect(importersOf("build-kitchen-pdf")).toEqual([
      "document/use-kitchen-pdf.ts",
    ]);
  });

  it("is offered the canvas for its pictures by the consumer review screen alone", () => {
    const callers = SOURCES.filter(({ text }) =>
      drawsACapturableReviewScene(text),
    ).map(({ name }) => name);

    expect(callers).toEqual(["app/d/[id]/review/document-review-screen.tsx"]);
  });

  it("sees isCapturable after a prop whose value holds an arrow, which a scan to the first `>` missed", () => {
    const hidden = `export const Screen = () => (
  <ReviewScene onSettled={() => undefined} isCapturable>
    <p />
  </ReviewScene>
);`;

    expect(/<ReviewScene[^>]*\bisCapturable\b/u.test(hidden)).toBe(false);
    expect(drawsACapturableReviewScene(hidden)).toBe(true);
  });

  it("does not see it where the attribute is only named in a string or a comment", () => {
    const named = `// <ReviewScene isCapturable>
export const Screen = () => <ReviewScene support="supported" title="isCapturable" />;`;

    expect(drawsACapturableReviewScene(named)).toBe(false);
  });
});
