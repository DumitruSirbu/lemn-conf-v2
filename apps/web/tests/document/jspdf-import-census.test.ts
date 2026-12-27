// jsPDF is heavy and is wanted only on the press of one button, so exactly one module imports it, and that module is
// itself reached only by `import()` (C-6): no page's first load can carry the library. The dependency is pinned exactly,
// as the owner approved it.
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { filesUnder } from "../support/files-under";

const WEB_ROOT = join(import.meta.dirname, "../..");
const SRC = join(WEB_ROOT, "src");
const WRITER = "document/write-kitchen-pdf.ts";

const SOURCES = filesUnder(SRC)
  .filter((path) => /\.(ts|tsx)$/u.test(path))
  .map((path) => ({
    name: relative(SRC, path),
    text: readFileSync(path, "utf8"),
  }));

const NAMES_JSPDF = /["']jspdf["']/u;
const NAMES_WRITER = /write-kitchen-pdf["']/u;
const STATIC_FORM =
  /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s+["'][^"']*write-kitchen-pdf["']/u;
const STATIC_VALUE_FORM =
  /(?:^|\n)\s*import\s+["'][^"']*write-kitchen-pdf["']/u;
const TYPE_ONLY_FORM =
  /(?:^|\n)\s*import\s+type\s[^;]*?from\s+["'][^"']*write-kitchen-pdf["']/u;
const DYNAMIC_FORM = /\bimport\(\s*["'][^"']*write-kitchen-pdf["']\s*\)/u;

describe("who imports jsPDF", () => {
  it("is the writer alone", () => {
    expect(
      SOURCES.filter(({ text }) => NAMES_JSPDF.test(text)).map(
        ({ name }) => name,
      ),
    ).toEqual([WRITER]);
  });

  it("is a static import in the writer, which `import()` alone reaches", () => {
    const writer = SOURCES.find(({ name }) => name === WRITER);

    expect(writer?.text).toMatch(/import\s+\{\s*jsPDF\s*\}\s+from\s+"jspdf"/u);
  });
});

describe("who reaches the writer", () => {
  const others = SOURCES.filter(
    ({ name, text }) => name !== WRITER && NAMES_WRITER.test(text),
  );

  it("is the build step, by a dynamic import and by nothing static", () => {
    expect(others.map(({ name }) => name)).toEqual([
      "document/build-kitchen-pdf.ts",
    ]);
    for (const { text } of others) {
      expect(text).toMatch(DYNAMIC_FORM);
      expect(text).not.toMatch(STATIC_FORM);
      expect(text).not.toMatch(STATIC_VALUE_FORM);
    }
  });

  it("is never named by a runtime static import, anywhere in the source", () => {
    for (const { name, text } of SOURCES) {
      const withoutTypeImports = text.replace(
        new RegExp(TYPE_ONLY_FORM, "gu"),
        "",
      );
      expect(STATIC_FORM.test(withoutTypeImports), name).toBe(false);
    }
  });
});

describe("the dependency", () => {
  it("is pinned to 4.2.1 exactly, in the web package alone", () => {
    const manifest = JSON.parse(
      readFileSync(join(WEB_ROOT, "package.json"), "utf8"),
    ) as {
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };

    expect(manifest.dependencies.jspdf).toBe("4.2.1");
    expect(manifest.devDependencies.jspdf).toBeUndefined();
  });
});
