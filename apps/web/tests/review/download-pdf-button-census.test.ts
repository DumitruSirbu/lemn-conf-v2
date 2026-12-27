// The button exists only on the consumer's review (C-16): the share view, the editor and the done page render none, and
// nothing that makes the PDF is reached from them.
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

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
      /<ReviewScene[^>]*\bisCapturable\b/u.test(text),
    ).map(({ name }) => name);

    expect(callers).toEqual(["app/d/[id]/review/document-review-screen.tsx"]);
  });
});
