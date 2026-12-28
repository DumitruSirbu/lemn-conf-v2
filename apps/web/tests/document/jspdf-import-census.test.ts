// jsPDF is heavy and is wanted only on the press of one button, so exactly one module imports it, and that module is
// itself reached only by `import()` (C-6): no page's first load can carry the library. The dependency is pinned exactly,
// as the owner approved it.
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

/** The dependency sections of a manifest, and the root's override table, that could pull a package in. */
const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

interface Manifest {
  readonly name?: string;
  readonly pnpm?: { readonly overrides?: Record<string, string> };
  readonly [section: string]: unknown;
}

interface NamedManifest {
  readonly path: string;
  readonly manifest: Manifest;
}

/** Every `package.json` of the workspace: the root and each directory `pnpm-workspace.yaml` globs (`apps/*`, `packages/*`). */
function workspaceManifests(): NamedManifest[] {
  const repoRoot = join(WEB_ROOT, "../..");
  const directories = [
    repoRoot,
    ...["apps", "packages"].flatMap((group) =>
      readdirSync(join(repoRoot, group), { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(repoRoot, group, entry.name)),
    ),
  ].filter((directory) => existsSync(join(directory, "package.json")));
  return directories.map((directory) => ({
    path: relative(repoRoot, join(directory, "package.json")),
    manifest: JSON.parse(
      readFileSync(join(directory, "package.json"), "utf8"),
    ) as Manifest,
  }));
}

/** Where each manifest names jspdf: `"<manifest>: <section> <range>"`, one line per mention. */
function jspdfDeclarations(manifests: readonly NamedManifest[]): string[] {
  return manifests.flatMap(({ path, manifest }) => [
    ...DEPENDENCY_SECTIONS.flatMap((section) => {
      const range = (manifest[section] as Record<string, string> | undefined)
        ?.jspdf;
      return range === undefined ? [] : [`${path}: ${section} ${range}`];
    }),
    ...Object.entries(manifest.pnpm?.overrides ?? {})
      .filter(([target]) => /(^|>)jspdf(@|$)/u.test(target))
      .map(([target, range]) => `${path}: override ${target} ${range}`),
  ]);
}

describe("the dependency", () => {
  it("is pinned to 4.2.1 exactly, in the web package alone, of every package.json of the workspace", () => {
    const manifests = workspaceManifests();

    expect(manifests.length).toBeGreaterThan(4);
    expect(jspdfDeclarations(manifests)).toEqual([
      "apps/web/package.json: dependencies 4.2.1",
    ]);
  });

  it("counts a second package's declaration, wherever it stands: shown on a fixture of three-adapter's manifest naming it", () => {
    const real = workspaceManifests();
    const adapter = real.find(
      ({ path }) => path === "packages/three-adapter/package.json",
    );
    if (adapter === undefined)
      throw new Error("the workspace has no three-adapter manifest");
    const withTheLibraryAdded = real.map((entry) =>
      entry === adapter
        ? {
            ...entry,
            manifest: {
              ...entry.manifest,
              devDependencies: {
                ...(entry.manifest.devDependencies as Record<string, string>),
                jspdf: "4.2.1",
              },
            },
          }
        : entry,
    );

    expect(jspdfDeclarations(withTheLibraryAdded)).toEqual([
      "apps/web/package.json: dependencies 4.2.1",
      "packages/three-adapter/package.json: devDependencies 4.2.1",
    ]);
  });
});
