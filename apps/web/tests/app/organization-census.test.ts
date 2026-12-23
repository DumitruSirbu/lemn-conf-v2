import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, posix, sep } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import {
  keyOf,
  MESSAGE_PROVIDER_KEY,
  resolutionsOfAll,
  type EntrySource,
  type Resolutions,
} from "./organization-census-calls";
import {
  ALLOWLIST,
  ENTRY_READERS,
  FAILURE_LINE_READERS,
  LAYOUT_PROTECTED,
  LOCALE_LAYOUT_PATH,
  MESSAGE_LOADERS,
  STAFF_API_ROUTES,
  type AllowlistEntry,
  type EntryReader,
} from "./organization-census-allowlist";

/**
 * M23 W1 S5, the static census (plan section 7). Every `page.tsx`, `route.ts`, `layout.tsx` and `not-found.tsx` under
 * `src/app` is in exactly one class:
 *
 * 1. resolves: the file CALLS `resolveRequestOrganization` or a named entry reader, or hands one on as a method
 *    (`export { resumeVisitorRoute as GET } from ...`). An import with no call is nothing, and neither is a name in a
 *    comment, a type-only import, a local function that happens to share a reader's name, or the same name from
 *    another module;
 * 2. through its messages: the file calls `getTranslations` or `getMessages` of `next-intl/server`, and
 *    `i18n/request.ts` resolves (proved in `organization-entry-readers.test.ts`);
 * 3. allowlisted, with a reason.
 *
 * The judge is a pure function over `{ path, source }`, so every plant below lives in memory and none touches `src`.
 */

const SRC_ROOT = join(import.meta.dirname, "..", "..", "src");
const APP_ROOT = join(SRC_ROOT, "app");

/**
 * Every file name Next serves a request from under `app/` with its default `pageExtensions`, written out by hand from its
 * file conventions: the pages, layouts and handlers, the other special files (template, default, loading, error,
 * global-error, forbidden, unauthorized), and the metadata files (sitemap, robots, manifest, icons and share images),
 * as code and, for the metadata files, as static assets. None but four exists today. A new one is a file nobody has
 * judged, so the census fails until it is classed.
 */
const CODE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js"];
const CODE_STEMS = [
  "page",
  "route",
  "layout",
  "not-found",
  "template",
  "default",
  "loading",
  "error",
  "global-error",
  "forbidden",
  "unauthorized",
  "sitemap",
  "robots",
  "manifest",
  "opengraph-image",
  "twitter-image",
  "icon",
  "apple-icon",
];
const IMAGE_STEMS = ["icon", "apple-icon", "opengraph-image", "twitter-image"];
const IMAGE_EXTENSIONS = [".ico", ".jpg", ".jpeg", ".png", ".svg", ".gif"];
const STATIC_FILE_NAMES = [
  "favicon.ico",
  "sitemap.xml",
  "robots.txt",
  "manifest.json",
  "manifest.webmanifest",
];
/** `icon2.png`, `opengraph-image3.tsx`: Next accepts a number after the stem of an image file. */
const NUMBERED_IMAGE_FILE = new RegExp(
  `^(${IMAGE_STEMS.join("|")})\\d+(${[...CODE_EXTENSIONS, ...IMAGE_EXTENSIONS]
    .map((extension) => extension.replace(".", "\\."))
    .join("|")})$`,
);
const ENTRY_FILE_NAMES: ReadonlySet<string> = new Set([
  ...CODE_STEMS.flatMap((stem) =>
    CODE_EXTENSIONS.map((extension) => `${stem}${extension}`),
  ),
  ...IMAGE_STEMS.flatMap((stem) =>
    IMAGE_EXTENSIONS.map((extension) => `${stem}${extension}`),
  ),
  ...STATIC_FILE_NAMES,
]);
const NO_RESOLUTIONS: Resolutions = {
  calls: new Set(),
  handedOn: new Set(),
  renders: new Set(),
};

const isEntryFileName = (name: string): boolean =>
  ENTRY_FILE_NAMES.has(name) || NUMBERED_IMAGE_FILE.test(name);
const isRouteFile = (path: string): boolean =>
  /(^|\/)route\.(tsx?|jsx?)$/.test(path);
const isCodeFile = (path: string): boolean =>
  CODE_EXTENSIONS.some((extension) => path.endsWith(extension));

type FileClass = "resolves" | "messages" | "allowlisted" | "layout";
type Listing = "allowlisted" | "layout" | undefined;

interface Verdict {
  readonly classOf: ReadonlyMap<string, FileClass>;
  /** The readers each entry file calls or hands on, as `module#name`. */
  readonly readersOf: ReadonlyMap<string, readonly string[]>;
  readonly problems: readonly string[];
}

interface CensusRules {
  readonly readers: readonly EntryReader[];
  readonly allowlist: readonly AllowlistEntry[];
  /** Pages that stand on the `[locale]` layout's body alone; none when absent. */
  readonly layoutProtected?: readonly AllowlistEntry[];
}

const LOCALE_PAGE = /^\[locale\]\/(.+\/)?page\.(tsx?|jsx?)$/;

function judgeCensus(
  files: readonly EntrySource[],
  rules: CensusRules,
): Verdict {
  const layoutProtected = rules.layoutProtected ?? [];
  const problems = [
    ...listProblems(files, rules.allowlist, "allowlist entry"),
    ...listProblems(files, layoutProtected, "layout-protected entry"),
  ];
  const listingOf = listingsOf(rules.allowlist, layoutProtected);
  const readerKeys = new Set(rules.readers.map((r) => keyOf(r.module, r.name)));
  const classOf = new Map<string, FileClass>();
  const readersOf = new Map<string, readonly string[]>();
  const resolutionsByPath = resolutionsOfAll(files);

  for (const file of files) {
    const resolutions = resolutionsByPath.get(file.path) ?? NO_RESOLUTIONS;
    const readersCalled = [
      ...resolutions.calls,
      ...resolutions.handedOn,
    ].filter((key) => readerKeys.has(key));
    readersOf.set(file.path, readersCalled);
    const own = ownClassOf(readersCalled.length > 0, resolutions);
    const listing = listingOf(file.path);
    const fileClass = classOfFile(own, listing);
    if (fileClass === "none") {
      problems.push(
        `${file.path}: forgets the organization (no resolver call, no message load, not allowlisted)`,
      );
    } else if (fileClass === "redundant") {
      problems.push(
        `${listing === "layout" ? "layout-protected" : "allowlist"} entry ${file.path}: redundant, the file resolves or loads messages already`,
      );
    } else {
      classOf.set(file.path, fileClass);
    }
  }
  problems.push(
    ...layoutProtectedProblems(layoutProtected, rules.allowlist, classOf),
    ...unusedReaderProblems(rules.readers, readersOf),
  );
  return { classOf, readersOf, problems };
}

/** What the file does for itself: a reader called, or the request's messages loaded (a call, or the provider rendered). */
function ownClassOf(
  callsAReader: boolean,
  { calls, renders }: Resolutions,
): "resolves" | "messages" | undefined {
  if (callsAReader) return "resolves";
  const messageKeys = MESSAGE_LOADERS.map((m) => keyOf(m.module, m.name));
  const loadsMessages =
    messageKeys.some((key) => calls.has(key)) ||
    renders.has(MESSAGE_PROVIDER_KEY);
  return loadsMessages ? "messages" : undefined;
}

/** What the file does for itself wins; a listing on such a file is redundant, and one on a file that does nothing stands. */
function classOfFile(
  own: "resolves" | "messages" | undefined,
  listing: Listing,
): FileClass | "none" | "redundant" {
  if (own !== undefined) return listing === undefined ? own : "redundant";
  return listing ?? "none";
}

function listingsOf(
  allowlist: readonly AllowlistEntry[],
  layoutProtected: readonly AllowlistEntry[],
): (path: string) => Listing {
  const allowed = new Set(allowlist.map((entry) => entry.path));
  const protectedPaths = new Set(layoutProtected.map((entry) => entry.path));
  return (path) => {
    if (allowed.has(path)) return "allowlisted";
    return protectedPaths.has(path) ? "layout" : undefined;
  };
}

function listProblems(
  files: readonly EntrySource[],
  entries: readonly AllowlistEntry[],
  label: string,
): string[] {
  const problems: string[] = [];
  const entryPaths = new Set(files.map((file) => file.path));
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.reason.trim() === "") {
      problems.push(`${label} ${entry.path}: has no reason`);
    }
    if (seen.has(entry.path)) {
      problems.push(`${label} ${entry.path}: listed twice`);
    }
    if (!entryPaths.has(entry.path)) {
      problems.push(`${label} ${entry.path}: no such entry file`);
    }
    seen.add(entry.path);
  }
  return problems;
}

/**
 * A page listed as standing on the locale layout needs the link to hold: it is a page under `[locale]/` (a route handler
 * takes no part in a layout), it is in no other list, and the layout resolves in its own body in this very run.
 */
function layoutProtectedProblems(
  layoutProtected: readonly AllowlistEntry[],
  allowlist: readonly AllowlistEntry[],
  classOf: ReadonlyMap<string, FileClass>,
): string[] {
  const allowed = new Set(allowlist.map((entry) => entry.path));
  const layoutClass = classOf.get(LOCALE_LAYOUT_PATH);
  const layoutResolves =
    layoutClass === "resolves" || layoutClass === "messages";
  return layoutProtected.flatMap(({ path }) => {
    const problems: string[] = [];
    if (!LOCALE_PAGE.test(path)) {
      problems.push(
        `layout-protected entry ${path}: not a page under [locale]/`,
      );
    }
    if (allowed.has(path)) {
      problems.push(
        `${path}: in both the allowlist and the layout-protected list`,
      );
    }
    if (!layoutResolves) {
      problems.push(
        `layout-protected entry ${path}: ${LOCALE_LAYOUT_PATH} does not resolve in its body`,
      );
    }
    return problems;
  });
}

function unusedReaderProblems(
  readers: readonly EntryReader[],
  readersOf: ReadonlyMap<string, readonly string[]>,
): string[] {
  const used = new Set([...readersOf.values()].flat());
  return readers
    .filter((reader) => !used.has(keyOf(reader.module, reader.name)))
    .map((reader) => `reader ${reader.name}: called by no entry file`);
}

function entrySourcesOnDisk(): EntrySource[] {
  return readdirSync(APP_ROOT, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.split(sep).join("/"))
    .filter((entry) => isEntryFileName(posix.basename(entry)))
    .sort()
    .map((path) => ({
      path,
      source: isCodeFile(path)
        ? readFileSync(join(APP_ROOT, path), "utf8")
        : "",
    }));
}

const REAL_RULES: CensusRules = {
  readers: ENTRY_READERS,
  allowlist: ALLOWLIST,
  layoutProtected: LAYOUT_PROTECTED,
};
const READER = "lib/server/organization/read-organization-or-refuse";
const IMPORT_READER = `import { readOrganizationOrRefuse } from "@/${READER}";`;

describe("the census of the real tree", () => {
  const files = entrySourcesOnDisk();
  const verdict = judgeCensus(files, REAL_RULES);

  it("puts every page, route, layout and not-found in a class, and finds nothing that forgets the organization", () => {
    expect(verdict.problems).toEqual([]);
    expect(verdict.classOf.size).toBe(files.length);
  });

  it("reads the whole tree: the four file names, at the depth where the families live", () => {
    const paths = files.map((file) => file.path);

    expect(files.length).toBeGreaterThanOrEqual(117);
    for (const sample of [
      "[locale]/layout.tsx",
      "[locale]/account/not-found.tsx",
      "[locale]/d/[id]/page.tsx",
      "api/designs/route.ts",
      "api/staff/prices/route.ts",
      "internal/layout.tsx",
    ]) {
      expect(paths).toContain(sample);
    }
  });

  it("allowlists exactly the entries of the list, none of which resolves or loads messages", () => {
    const allowlisted = [...verdict.classOf]
      .filter(([, fileClass]) => fileClass === "allowlisted")
      .map(([path]) => path)
      .sort();

    expect(allowlisted).toEqual(ALLOWLIST.map((entry) => entry.path).sort());
  });

  it("has every named reader's module on disk, exporting that name", () => {
    for (const reader of ENTRY_READERS) {
      const path = [".ts", ".tsx"]
        .map((extension) => join(SRC_ROOT, `${reader.module}${extension}`))
        .find((candidate) => existsSync(candidate));
      expect(path, `${reader.module} exists`).toBeDefined();
      expect(
        exportedNamesOf(readFileSync(path ?? "", "utf8")),
        `${reader.module} exports ${reader.name}`,
      ).toContain(reader.name);
    }
  });

  it("names no failure-line reader as an entry reader", () => {
    const named = ENTRY_READERS.map((reader) => reader.name);

    for (const failureOnly of FAILURE_LINE_READERS) {
      expect(named).not.toContain(failureOnly);
    }
  });

  it("credits each reader marked routes to a route that calls no driven reader, so the runtime census speaks for it", () => {
    const drivenKeys = new Set(
      ENTRY_READERS.filter((r) => r.proof === "driven").map((r) =>
        keyOf(r.module, r.name),
      ),
    );
    const allowlisted = new Set(ALLOWLIST.map((entry) => entry.path));
    const routeOnlyCallers = files.filter(
      (file) =>
        isRouteFile(file.path) &&
        !allowlisted.has(file.path) &&
        !(verdict.readersOf.get(file.path) ?? []).some((key) =>
          drivenKeys.has(key),
        ),
    );

    for (const reader of ENTRY_READERS.filter((r) => r.proof === "routes")) {
      const key = keyOf(reader.module, reader.name);
      const callers = routeOnlyCallers.filter((file) =>
        (verdict.readersOf.get(file.path) ?? []).includes(key),
      );
      expect(callers, `${reader.name} has a route that proves it`).not.toEqual(
        [],
      );
    }
  });

  it("gives every allowlist entry a reason", () => {
    for (const entry of ALLOWLIST) {
      expect(entry.reason.trim().length, entry.path).toBeGreaterThan(20);
    }
  });
});

function exportedNamesOf(source: string): string[] {
  const tree = ts.createSourceFile(
    "reader.tsx",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const names: string[] = [];
  for (const statement of tree.statements) {
    const isExported = ts
      .getModifiers(statement as ts.HasModifiers)
      ?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
    if (isExported && ts.isFunctionDeclaration(statement) && statement.name) {
      names.push(statement.name.text);
    }
    if (isExported && ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name))
          names.push(declaration.name.text);
      }
    }
  }
  return names;
}

describe("the judge, on planted sources that never touch src", () => {
  const GOOD_PAGE: EntrySource = {
    path: "[locale]/good/page.tsx",
    source: `${IMPORT_READER}\nexport default async function Page() { await readOrganizationOrRefuse({}); return null; }`,
  };
  const PLANT = "api/planted/route.ts";

  function problemsOf(
    plant: EntrySource,
    rules: CensusRules = REAL_RULES,
  ): readonly string[] {
    const baseline = [GOOD_PAGE, ...otherReadersUsed(rules)];
    return judgeCensus([...baseline, plant], rules).problems.filter((problem) =>
      problem.includes(plant.path),
    );
  }

  /** One planted caller for every other reader, so a plant is judged alone and not drowned by unused-reader lines. */
  function otherReadersUsed(rules: CensusRules): EntrySource[] {
    return rules.readers.map((reader, index) => ({
      path: `[locale]/caller-${String(index)}/page.tsx`,
      source: `import { ${reader.name} } from "@/${reader.module}";\nexport default function P() { return ${reader.name}(); }`,
    }));
  }

  const FORGOTTEN = "forgets the organization";

  it("accepts a page that calls a named reader, an aliased one, a namespace one and a re-exported handler", () => {
    for (const source of [
      `${IMPORT_READER}\nexport async function GET() { return readOrganizationOrRefuse({}); }`,
      `import { readOrganizationOrRefuse as ask } from "@/${READER}";\nexport async function GET() { return ask({}); }`,
      `import * as organization from "@/${READER}";\nexport async function GET() { return organization.readOrganizationOrRefuse({}); }`,
      `export { readOrganizationOrRefuse as GET } from "@/${READER}";`,
      `import { readOrganizationOrRefuse } from "@/${READER}";\nexport { readOrganizationOrRefuse as GET };`,
      `import { readOrganizationOrRefuse } from "../../../${READER}";\nexport async function GET() { return readOrganizationOrRefuse({}); }`,
    ]) {
      expect(problemsOf({ path: PLANT, source }), source).toEqual([]);
    }
  });

  it("fails a page that reads nothing", () => {
    const [problem] = problemsOf({
      path: "[locale]/planted/page.tsx",
      source: `export default function Page() { return null; }`,
    });

    expect(problem).toContain(FORGOTTEN);
  });

  it("fails a route that imports a reader and never calls it", () => {
    const [problem] = problemsOf({
      path: PLANT,
      source: `${IMPORT_READER}\nexport async function GET() { return new Response(null); }`,
    });

    expect(problem).toContain(FORGOTTEN);
  });

  it.each([
    [
      "a route re-exporting the resolver under a name that is not an HTTP method",
      PLANT,
      `export { resolveRequestOrganization as helper } from "@/lib/server/organization/request-organization";`,
    ],
    [
      "a page re-exporting a reader under its own name",
      "[locale]/planted/page.tsx",
      `export { readOrganizationOrRefuse } from "@/${READER}";`,
    ],
    [
      "a page re-exporting a message loader",
      "[locale]/planted/page.tsx",
      `export { getTranslations } from "next-intl/server";`,
    ],
  ])("fails %s", (_name, path, source) => {
    const [problem] = problemsOf({ path, source });

    expect(problem).toContain(FORGOTTEN);
  });

  it("accepts a page that hands a reader on as its default export", () => {
    const plant: EntrySource = {
      path: "[locale]/planted/page.tsx",
      source: `export { readOrganizationOrRefuse as default } from "@/${READER}";`,
    };

    expect(problemsOf(plant)).toEqual([]);
  });

  it("fails a type-only re-export of a reader", () => {
    const [problem] = problemsOf({
      path: PLANT,
      source: `export type { readOrganizationOrRefuse as GET } from "@/${READER}";`,
    });

    expect(problem).toContain(FORGOTTEN);
  });

  it.each([
    [
      "a whole type-only import",
      `import type { readOrganizationOrRefuse } from "@/${READER}";\nexport function GET() { return readOrganizationOrRefuse(); }`,
    ],
    [
      "a type-only specifier",
      `import { type readOrganizationOrRefuse } from "@/${READER}";\nexport function GET() { return readOrganizationOrRefuse(); }`,
    ],
    [
      "a local function with a reader's name",
      `function readOrganizationOrRefuse() { return 1; }\nexport function GET() { return readOrganizationOrRefuse(); }`,
    ],
    [
      "the reader's name from another module",
      `import { readOrganizationOrRefuse } from "./elsewhere";\nexport function GET() { return readOrganizationOrRefuse(); }`,
    ],
    [
      "the reader's name in a comment and a string",
      `// readOrganizationOrRefuse()\n/** await resolveRequestOrganization() */\nexport function GET() { return "readOrganizationOrRefuse()"; }`,
    ],
    [
      "a dynamic import that is never called",
      `export async function GET() { await import("@/${READER}"); return null; }`,
    ],
    [
      "a failure-only helper",
      `import { organizationOfFailedRequest } from "@/lib/server/organization/organization-of-failed-request";\nexport async function GET() { return organizationOfFailedRequest(); }`,
    ],
    [
      "a message loader of another package",
      `import { getTranslations } from "./my-translations";\nexport async function GET() { return getTranslations(); }`,
    ],
  ])("fails %s", (_name, source) => {
    const [problem] = problemsOf({ path: PLANT, source });

    expect(problem).toContain(FORGOTTEN);
  });

  it("puts a file that loads messages through next-intl/server in class 2, and a hook of the client in none", () => {
    const loads: EntrySource = {
      path: "[locale]/planted/page.tsx",
      source: `import { getTranslations } from "next-intl/server";\nexport default async function P() { await getTranslations({ locale: "ro" }); return null; }`,
    };
    const hook: EntrySource = {
      path: "[locale]/planted-hook/page.tsx",
      source: `import { useTranslations } from "next-intl";\nexport default function P() { useTranslations(); return null; }`,
    };

    const verdict = judgeCensus([GOOD_PAGE, loads, hook], {
      readers: [],
      allowlist: [],
    });

    expect(verdict.classOf.get(loads.path)).toBe("messages");
    expect(verdict.classOf.has(hook.path)).toBe(false);
  });

  it("puts a file in exactly one class: the resolving class wins, and an allowlist entry on it fails as redundant", () => {
    const rules: CensusRules = {
      ...REAL_RULES,
      layoutProtected: [],
      allowlist: [
        { path: GOOD_PAGE.path, reason: "A reason that is long enough." },
      ],
    };

    const problems = judgeCensus([GOOD_PAGE], {
      ...rules,
      readers: ENTRY_READERS.filter(
        (r) => r.name === "readOrganizationOrRefuse",
      ),
    }).problems;

    expect(problems).toEqual([
      `allowlist entry ${GOOD_PAGE.path}: redundant, the file resolves or loads messages already`,
    ]);
  });

  it("allowlists a file that reads nothing when the entry has a reason", () => {
    const plant: EntrySource = {
      path: "internal/planted/page.tsx",
      source: `export default function Page() { return null; }`,
    };
    const rules: CensusRules = {
      readers: [],
      allowlist: [
        { path: plant.path, reason: "Holds nothing of an organization." },
      ],
    };

    const verdict = judgeCensus([plant], rules);

    expect(verdict.problems).toEqual([]);
    expect(verdict.classOf.get(plant.path)).toBe("allowlisted");
  });

  it.each(["", "   ", "\n\t"])(
    "fails an allowlist entry whose reason is %j",
    (reason) => {
      const plant: EntrySource = {
        path: "internal/planted/page.tsx",
        source: `export default function Page() { return null; }`,
      };

      const { problems } = judgeCensus([plant], {
        readers: [],
        allowlist: [{ path: plant.path, reason }],
      });

      expect(problems).toEqual([
        `allowlist entry ${plant.path}: has no reason`,
      ]);
    },
  );

  it("fails an allowlist entry for a file that no longer exists", () => {
    const { problems } = judgeCensus([GOOD_PAGE], {
      readers: ENTRY_READERS.filter(
        (r) => r.name === "readOrganizationOrRefuse",
      ),
      allowlist: [
        {
          path: "internal/deleted/page.tsx",
          reason: "It used to hold nothing.",
        },
      ],
    });

    expect(problems).toEqual([
      "allowlist entry internal/deleted/page.tsx: no such entry file",
    ]);
  });

  it("fails an allowlist entry listed twice, and a file that is not an entry file", () => {
    const plant: EntrySource = {
      path: "internal/planted/page.tsx",
      source: `export default function Page() { return null; }`,
    };
    const entry = {
      path: plant.path,
      reason: "Holds nothing of an organization.",
    };

    const { problems } = judgeCensus([plant], {
      readers: [],
      allowlist: [
        entry,
        entry,
        { path: "internal/planted/helper.ts", reason: "Not an entry." },
      ],
    });

    expect(problems).toEqual([
      `allowlist entry ${plant.path}: listed twice`,
      "allowlist entry internal/planted/helper.ts: no such entry file",
    ]);
  });

  it("fails a named reader that no entry file calls", () => {
    const { problems } = judgeCensus([GOOD_PAGE], {
      allowlist: [],
      readers: [
        ...ENTRY_READERS.filter((r) => r.name === "readOrganizationOrRefuse"),
        { name: "readNothing", module: "lib/server/nothing", proof: "driven" },
      ],
    });

    expect(problems).toEqual(["reader readNothing: called by no entry file"]);
  });
});

describe("pages that stand on the [locale] layout's body", () => {
  const PROVIDER_IMPORT = `import { NextIntlClientProvider } from "next-intl";`;
  const LAYOUT = (body: string): EntrySource => ({
    path: LOCALE_LAYOUT_PATH,
    source: `${PROVIDER_IMPORT}\n${body}`,
  });
  const WITH_PROVIDER = `export default function Layout({ children }: { children: unknown }) { return <html><body><NextIntlClientProvider>{children}</NextIntlClientProvider></body></html>; }`;
  const PAGE: EntrySource = {
    path: "[locale]/account/login/page.tsx",
    source: `import { getTranslations } from "next-intl/server";\nexport async function generateMetadata() { await getTranslations({ locale: "ro" }); return {}; }\nexport default function Page() { return null; }`,
  };
  const LISTED = [{ path: PAGE.path, reason: "Stands on the layout's body." }];
  const rules = (
    layoutProtected: readonly AllowlistEntry[] = LISTED,
  ): CensusRules => ({ readers: [], allowlist: [], layoutProtected });

  it("passes a page whose own message load is in generateMetadata when the layout renders the provider with no messages", () => {
    const verdict = judgeCensus([LAYOUT(WITH_PROVIDER), PAGE], rules());

    expect(verdict.problems).toEqual([]);
    expect(verdict.classOf.get(PAGE.path)).toBe("layout");
    expect(verdict.classOf.get(LOCALE_LAYOUT_PATH)).toBe("messages");
  });

  it("does not credit a page for its generateMetadata when it is not listed", () => {
    const { problems } = judgeCensus([LAYOUT(WITH_PROVIDER), PAGE], rules([]));

    expect(problems).toEqual([
      `${PAGE.path}: forgets the organization (no resolver call, no message load, not allowlisted)`,
    ]);
  });

  it.each([
    [
      "the provider removed",
      `export default function Layout({ children }: { children: unknown }) { return <html><body>{children}</body></html>; }`,
    ],
    [
      "the provider given a messages prop",
      `export default function Layout({ children }: { children: unknown }) { return <NextIntlClientProvider messages={{}}>{children}</NextIntlClientProvider>; }`,
    ],
    [
      "the provider given a spread that may carry messages",
      `export default function Layout({ children, ...rest }: { children: unknown }) { return <NextIntlClientProvider {...rest}>{children}</NextIntlClientProvider>; }`,
    ],
    [
      "the provider only in a function nobody mentions",
      `function Unused() { return <NextIntlClientProvider>{null}</NextIntlClientProvider>; }\nexport default function Layout({ children }: { children: unknown }) { return children; }`,
    ],
    [
      "a provider that is not the one of next-intl",
      `import { NextIntlClientProvider as Provider } from "./my-provider";\nexport default function Layout({ children }: { children: unknown }) { return <Provider>{children}</Provider>; }`,
    ],
    [
      "the layout made a client component, whose provider awaits nothing",
      `"use client";\n${WITH_PROVIDER}`,
    ],
  ])("fails the listed page when the layout has %s", (_name, body) => {
    const source = body.startsWith('"use client"')
      ? `"use client";\n${PROVIDER_IMPORT}\n${body.replace('"use client";\n', "")}`
      : body;
    const layout = body.startsWith('"use client"')
      ? { path: LOCALE_LAYOUT_PATH, source }
      : LAYOUT(source);

    const { problems } = judgeCensus([layout, PAGE], rules());

    expect(problems).toContain(
      `layout-protected entry ${PAGE.path}: ${LOCALE_LAYOUT_PATH} does not resolve in its body`,
    );
  });

  it("fails the listed page when the layout is gone altogether", () => {
    const { problems } = judgeCensus([PAGE], rules());

    expect(problems).toContain(
      `layout-protected entry ${PAGE.path}: ${LOCALE_LAYOUT_PATH} does not resolve in its body`,
    );
  });

  it.each([
    ["a page outside [locale]", "internal/planted/page.tsx"],
    ["a route handler under [locale]", "[locale]/planted/route.ts"],
    ["the layout itself", LOCALE_LAYOUT_PATH],
  ])("refuses %s in the list", (_name, path) => {
    const file: EntrySource = {
      path,
      source: `export default function P() { return null; }`,
    };

    const { problems } = judgeCensus(
      [LAYOUT(WITH_PROVIDER), file],
      rules([{ path, reason: "Stands on the layout's body." }]),
    );

    expect(problems).toContain(
      `layout-protected entry ${path}: not a page under [locale]/`,
    );
  });

  it("refuses an entry in both lists, one without a reason, one listed twice and one for a file that is gone", () => {
    const { problems } = judgeCensus([LAYOUT(WITH_PROVIDER), PAGE], {
      readers: [],
      allowlist: LISTED,
      layoutProtected: [
        ...LISTED,
        ...LISTED,
        { path: "[locale]/gone/page.tsx", reason: " " },
      ],
    });

    expect(problems).toEqual(
      expect.arrayContaining([
        `${PAGE.path}: in both the allowlist and the layout-protected list`,
        `layout-protected entry ${PAGE.path}: listed twice`,
        "layout-protected entry [locale]/gone/page.tsx: has no reason",
        "layout-protected entry [locale]/gone/page.tsx: no such entry file",
      ]),
    );
  });

  it("fails a listed page that resolves for itself, as redundant", () => {
    const own: EntrySource = {
      path: PAGE.path,
      source: `import { getTranslations } from "next-intl/server";\nexport default async function P() { await getTranslations(); return null; }`,
    };

    const { problems } = judgeCensus([LAYOUT(WITH_PROVIDER), own], rules());

    expect(problems).toEqual([
      `layout-protected entry ${PAGE.path}: redundant, the file resolves or loads messages already`,
    ]);
  });

  it("fails the real seven pages when the real layout's provider is taken out, in a plant of its source", () => {
    const real = entrySourcesOnDisk();
    const realLayout = real.find((file) => file.path === LOCALE_LAYOUT_PATH);
    expect(realLayout?.source).toContain("<NextIntlClientProvider>");
    const mutated = real.map((file) =>
      file.path === LOCALE_LAYOUT_PATH
        ? {
            ...file,
            source: file.source
              .replace("<NextIntlClientProvider>", "<>")
              .replace("</NextIntlClientProvider>", "</>"),
          }
        : file,
    );

    const { problems } = judgeCensus(mutated, REAL_RULES);

    expect(problems).toContain(
      `${LOCALE_LAYOUT_PATH}: forgets the organization (no resolver call, no message load, not allowlisted)`,
    );
    for (const entry of LAYOUT_PROTECTED) {
      expect(problems).toContain(
        `layout-protected entry ${entry.path}: ${LOCALE_LAYOUT_PATH} does not resolve in its body`,
      );
    }
  });

  it("lists exactly the seven account pages whose only message load is in generateMetadata", () => {
    expect(LAYOUT_PROTECTED.map((entry) => entry.path).sort()).toEqual(
      [
        "confirm-email",
        "forgot-password",
        "login",
        "register",
        "reset-password",
        "revert-email",
        "verify-email",
      ].map((page) => `[locale]/account/${page}/page.tsx`),
    );
  });
});

describe("discovery: the census reads every file name Next serves a request from", () => {
  it.each([
    "page.tsx",
    "page.js",
    "route.ts",
    "route.jsx",
    "layout.ts",
    "not-found.js",
    "template.tsx",
    "default.tsx",
    "loading.tsx",
    "error.tsx",
    "global-error.tsx",
    "forbidden.tsx",
    "unauthorized.tsx",
    "sitemap.ts",
    "robots.ts",
    "manifest.ts",
    "icon.tsx",
    "icon.png",
    "icon2.png",
    "apple-icon.jpg",
    "opengraph-image.tsx",
    "opengraph-image3.png",
    "twitter-image.gif",
    "favicon.ico",
    "sitemap.xml",
    "robots.txt",
    "manifest.webmanifest",
  ])("reads %s", (name) => {
    expect(isEntryFileName(name)).toBe(true);
  });

  it.each([
    "helper.ts",
    "page-copy.tsx",
    "icon-large.png",
    "routes.ts",
    "page.tsx.bak",
  ])("does not read %s, which Next never serves", (name) => {
    expect(isEntryFileName(name)).toBe(false);
  });

  it.each([
    [
      "[locale]/loading.tsx",
      `export default function Loading() { return null; }`,
    ],
    ["sitemap.ts", `export default function sitemap() { return []; }`],
    [
      "[locale]/error.tsx",
      `"use client";\nexport default function E() { return null; }`,
    ],
    ["icon.png", ""],
  ])("fails a new %s until someone classes it", (path, source) => {
    const { problems } = judgeCensus([{ path, source }], {
      readers: [],
      allowlist: [],
    });

    expect(problems).toEqual([
      `${path}: forgets the organization (no resolver call, no message load, not allowlisted)`,
    ]);
  });
});

describe("the enumeration of api/staff/**/route.ts (backlog 401, enumeration half)", () => {
  const onDisk = entrySourcesOnDisk()
    .map((file) => file.path)
    .filter((path) => path.startsWith("api/staff/") && isRouteFile(path))
    .sort();

  it("matches the hand-written list both ways: a new staff route or a deleted one is a decision", () => {
    expect(onDisk).toEqual([...STAFF_API_ROUTES].sort());
  });

  it("lists no route twice, and sets none of them outside the census", () => {
    expect(new Set(STAFF_API_ROUTES).size).toBe(STAFF_API_ROUTES.length);
    const allowlisted = new Set(ALLOWLIST.map((entry) => entry.path));
    for (const route of STAFF_API_ROUTES) {
      expect(allowlisted.has(route), route).toBe(false);
    }
  });

  it("has every route on the list inside the resolves class of the real census", () => {
    const verdict = judgeCensus(entrySourcesOnDisk(), REAL_RULES);

    for (const route of STAFF_API_ROUTES) {
      expect(verdict.classOf.get(route), route).toBe("resolves");
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// M23 W1 S5, adversarial QA (part B): what the judge above cannot see. Each `it` below is one distinct escape; a red one
// is a finding about the census, not about the application (no such file exists in `src/app` today).

/**
 * Plants are PAGES (and a layout), because a route is also driven at run time by `organization-census-routes.test.ts`, so a
 * route that never asks is caught there, while nothing but this static judge looks at a page, a layout or a not-found.
 */
describe("QA part B: a page the judge passes although it does not resolve", () => {
  const PLANT = "[locale]/planted/page.tsx";
  const GOOD_PAGE: EntrySource = {
    path: "[locale]/good/page.tsx",
    source: `${IMPORT_READER}\nexport default async function Page() { await readOrganizationOrRefuse({}); return null; }`,
  };

  function problemsOfPlant(plant: EntrySource): readonly string[] {
    const others = REAL_RULES.readers.map(
      (reader, index): EntrySource => ({
        path: `[locale]/caller-${String(index)}/page.tsx`,
        source: `import { ${reader.name} } from "@/${reader.module}";\nexport default function P() { return ${reader.name}(); }`,
      }),
    );
    return judgeCensus(
      [GOOD_PAGE, ...others, plant],
      REAL_RULES,
    ).problems.filter((problem) => problem.includes(plant.path));
  }

  it.each([
    [
      "an uncalled local function",
      `${IMPORT_READER}\nasync function unused() { return readOrganizationOrRefuse({}); }\nexport default async function Page() { return null; }`,
    ],
    [
      "a call after a return",
      `${IMPORT_READER}\nexport default async function Page() { return null; await readOrganizationOrRefuse({}); }`,
    ],
    [
      "a call under a condition that is never true",
      `${IMPORT_READER}\nexport default async function Page() { if (false) { await readOrganizationOrRefuse({}); } return null; }`,
    ],
  ])(
    "fails %s: the reader is called in code that never runs",
    (_name, source) => {
      expect(problemsOfPlant({ path: PLANT, source })).not.toEqual([]);
    },
  );

  it("fails a page whose parameter shadows the imported reader, so the call it makes is not the reader", () => {
    const source = `${IMPORT_READER}\nexport default async function Page(readOrganizationOrRefuse: () => null) { return readOrganizationOrRefuse(); }`;

    expect(problemsOfPlant({ path: PLANT, source })).not.toEqual([]);
  });

  it("fails a page that calls the reader and never awaits it, so nothing waits for the refusal", () => {
    const source = `${IMPORT_READER}\nexport default async function Page() { void readOrganizationOrRefuse({}); return null; }`;

    expect(problemsOfPlant({ path: PLANT, source })).not.toEqual([]);
  });

  it("fails a layout whose reader call sits in dead code, as it fails a page", () => {
    const source = `${IMPORT_READER}\nfunction unused() { return readOrganizationOrRefuse({}); }\nexport default function Layout({ children }: { children: unknown }) { return children; }`;

    expect(
      problemsOfPlant({ path: "[locale]/planted/layout.tsx", source }),
    ).not.toEqual([]);
  });
});

describe("QA part B: the census discovers every file a request can be answered from", () => {
  /** What Next serves under `app/` with the default `pageExtensions`, written by hand from its file conventions. */
  const PAGE_FILE_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js"];
  const UI_FILES = [
    "page",
    "layout",
    "template",
    "default",
    "loading",
    "error",
    "global-error",
    "not-found",
    "forbidden",
    "unauthorized",
  ];
  const METADATA_ROUTE_FILES = [
    "sitemap",
    "robots",
    "manifest",
    "opengraph-image",
    "twitter-image",
    "icon",
    "apple-icon",
  ];

  it("reads a page or a route written with another extension (page.ts, page.jsx, page.js, route.js, route.tsx)", () => {
    const missing = ["page", "route"]
      .flatMap((name) =>
        PAGE_FILE_EXTENSIONS.map((extension) => `${name}${extension}`),
      )
      .filter((name) => !ENTRY_FILE_NAMES.has(name));

    expect(missing).toEqual([]);
  });

  it("reads the other files that render or answer for a route: loading, error, template, default, global-error, sitemap, robots, manifest, opengraph-image and the rest", () => {
    const stems = [
      ...UI_FILES.filter(
        (name) => !["page", "layout", "not-found"].includes(name),
      ),
      ...METADATA_ROUTE_FILES,
    ];
    const stemsNotRead = stems.filter(
      (stem) =>
        !PAGE_FILE_EXTENSIONS.some((extension) =>
          ENTRY_FILE_NAMES.has(`${stem}${extension}`),
        ),
    );

    expect(stemsNotRead).toEqual([]);
  });

  it("finds no app or pages directory outside src/app that Next would serve instead or beside it", () => {
    const appRoot = join(SRC_ROOT, "..");

    for (const directory of ["app", "pages", join("src", "pages")]) {
      expect(existsSync(join(appRoot, directory)), directory).toBe(false);
    }
  });
});

describe("QA part B: an allowlist entry whose reason can stop holding is pinned to what it imports today", () => {
  /** What each allowlisted file may import. A new import is a new decision about whether "it reads nothing of an
   *  organization" is still true, so it fails here until the reason and this table are both read again. */
  const ALLOWED_IMPORTS: Readonly<Record<string, readonly string[]>> = {
    "api/cron/backup-designs/route.ts": [
      "next/server",
      "@/lib/server/backup-designs",
      "@/lib/server/cron-auth",
    ],
    "api/cron/backup-presets/route.ts": [
      "next/server",
      "@/lib/server/backup-presets",
      "@/lib/server/cron-auth",
    ],
    "api/cron/backup-price-dashboard/route.ts": [
      "next/server",
      "@/lib/server/backup-price-dashboard",
      "@/lib/server/cron-auth",
      "@/lib/server/organization/organization-directory-instance",
    ],
    "api/cron/prune-rate-limits/route.ts": [
      "@lemnaria/persistence",
      "next/server",
      "@/lib/server/cron-auth",
      "@/lib/server/organization/organization-directory-instance",
      "@/lib/server/rate-limit/prune-rate-limits",
    ],
    "api/cron/staff-change-digest/route.ts": [
      "@lemnaria/persistence",
      "next/server",
      "@/lib/server/cron-auth",
      "@/lib/server/mail/create-mail-sender",
      "@/lib/server/mail/staff-change-digest",
      "@/lib/server/organization/directory-failure-fields",
      "@/lib/server/organization/log-organization",
      "@/lib/server/organization/organization-directory-instance",
      "@/lib/server/public-origin",
      "@/lib/server/staff/run-staff-change-digest",
      "@/lib/server/staff/run-staff-change-digest-for-manufacturers",
      "@/lib/server/translations/effective-messages",
    ],
    "api/[...unmatched]/route.ts": [],
    "internal/[...unmatched]/route.ts": [],
    "internal/layout.tsx": ["react", "@/i18n/routing", "../globals.css"],
    "internal/mirror-shot/page.tsx": [
      "next",
      "next/navigation",
      "../scene-shot/route-availability",
      "./mirror-shot",
    ],
    "internal/scene-shot/page.tsx": [
      "next",
      "next/navigation",
      "./route-availability",
      "./shot-request",
      "./scene-shot",
    ],
    "[locale]/[...unmatched]/page.tsx": ["next/navigation", "next/server"],
    "[locale]/account/[[...unmatched]]/page.tsx": [
      "next/navigation",
      "next/server",
    ],
    "[locale]/account/not-found.tsx": ["@/account/account-not-found"],
    "[locale]/configurator/contact/page.tsx": [
      "next/server",
      "@/contact/contact-screen",
      "@/lib/server/contact/contact-availability",
    ],
  };

  function specifiersOf(path: string): string[] {
    const tree = ts.createSourceFile(
      path,
      readFileSync(join(APP_ROOT, path), "utf8"),
      ts.ScriptTarget.Latest,
      true,
      path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const specifiers = new Set<string>();
    const visit = (node: ts.Node): void => {
      const isModuleReference =
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier !== undefined;
      if (isModuleReference) {
        specifiers.add((node.moduleSpecifier as ts.StringLiteral).text);
      }
      const isDynamicImport =
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (isDynamicImport) {
        const [argument] = node.arguments;
        specifiers.add(
          argument !== undefined && ts.isStringLiteralLike(argument)
            ? argument.text
            : "<computed dynamic import>",
        );
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
    return [...specifiers].sort();
  }

  it("lists a table row for every allowlist entry and for no other file", () => {
    expect(Object.keys(ALLOWED_IMPORTS).sort()).toEqual(
      ALLOWLIST.map((entry) => entry.path).sort(),
    );
  });

  it.each(ALLOWLIST.map((entry) => entry.path))(
    "%s imports only what its reason was written for",
    (path) => {
      expect(specifiersOf(path)).toEqual(
        [...(ALLOWED_IMPORTS[path] ?? [])].sort(),
      );
    },
  );
});
