import { readFileSync, readdirSync } from "node:fs";
import { join, posix, sep } from "node:path";

import { describe, expect, it } from "vitest";

import {
  ALLOWLIST,
  ENTRY_READERS,
  MESSAGE_LOADERS,
} from "./organization-census-allowlist";
import {
  MESSAGE_PROVIDER_KEY,
  keyOf,
  resolutionsOfAll,
} from "./organization-census-calls";
import type { EntrySource } from "./organization-census-calls";

/**
 * M23 W1 QA rounds 2 and 3, the scanner of the census (`organization-census-calls.ts`). Controls first: what the scanner
 * must count and what it must refuse, so the harness can say both. Then the metadata functions (not credited: Next sends the
 * body without waiting for them) and the `NextIntlClientProvider` credit. Control-flow plants that a static scan cannot
 * decide (a callback that never runs, a refusal swallowed by a `catch`) are deliberately not asserted: the scanner's head
 * says so. `passes` is the scanner's own verdict: whether the reader's key is among the calls or the hands-on of the file.
 */
const RESOLVER_MODULE = "lib/server/organization/request-organization";
const RESOLVER = `import { resolveRequestOrganization } from "@/${RESOLVER_MODULE}";`;
const ROUTE_READER_MODULE =
  "lib/server/organization/read-organization-or-refuse";
const ROUTE_READER = `import { readOrganizationOrRefuse } from "@/${ROUTE_READER_MODULE}";`;
const PAGE = "[locale]/planted/page.tsx";
const ROUTE = "api/planted/route.ts";

function passes(path: string, source: string, key: string): boolean {
  const resolutions = resolutionsOfAll([{ path, source }]).get(path);
  return (
    resolutions !== undefined &&
    (resolutions.calls.has(key) || resolutions.handedOn.has(key))
  );
}

const resolverKey = keyOf(RESOLVER_MODULE, "resolveRequestOrganization");
const readerKey = keyOf(ROUTE_READER_MODULE, "readOrganizationOrRefuse");
const pageHas = (body: string): boolean =>
  passes(PAGE, `${RESOLVER}\n${body}`, resolverKey);
const routeHas = (body: string): boolean =>
  passes(ROUTE, `${ROUTE_READER}\n${body}`, readerKey);

describe("the controls: what the scanner must count", () => {
  it.each([
    [
      "an awaited call in the default export",
      `export default async function Page() { await resolveRequestOrganization(); return null; }`,
    ],
    [
      "a call in a local function the page calls",
      `async function load() { return resolveRequestOrganization(); }\nexport default async function Page() { await load(); return null; }`,
    ],
    [
      "the default export named by an identifier",
      `const Page = async () => { await resolveRequestOrganization(); return null; };\nexport default Page;`,
    ],
    [
      "a component rendered as JSX",
      `async function Inner() { await resolveRequestOrganization(); return null; }\nexport default function Page() { return <Inner />; }`,
    ],
  ])("counts %s", (_name, body) => {
    expect(pageHas(body)).toBe(true);
  });
});

describe("more of what the scanner counts, one reading of each branch", () => {
  it.each(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"])(
    "counts a reader awaited in the %s method of a route",
    (method) => {
      expect(
        routeHas(
          `export async function ${method}() { const answer = await readOrganizationOrRefuse({ report: () => undefined, unavailable: () => new Response(null) }); return answer.kind === "refused" ? answer.response : new Response("ok"); }`,
        ),
      ).toBe(true);
    },
  );

  it.each([
    [
      "a call returned from one branch",
      `export default async function Page() { return Math.random() ? resolveRequestOrganization() : null; }`,
    ],
    [
      "a call on the right of false ||",
      `export default async function Page() { return false || (await resolveRequestOrganization()); }`,
    ],
    [
      "a call on the right of true &&",
      `export default async function Page() { return true && (await resolveRequestOrganization()); }`,
    ],
    [
      "a call in the else of a literal false",
      `export default async function Page() { if (false) { return null; } else { await resolveRequestOrganization(); } return null; }`,
    ],
  ])("counts %s", (_name, body) => {
    expect(pageHas(body)).toBe(true);
  });

  it("counts a type-free re-export of a reader as a method, and not one with a type-only specifier", () => {
    const reexport = (specifier: string): boolean =>
      passes(
        ROUTE,
        `export { ${specifier} as GET } from "@/${ROUTE_READER_MODULE}";`,
        readerKey,
      );

    expect(reexport("readOrganizationOrRefuse")).toBe(true);
    expect(reexport("type readOrganizationOrRefuse")).toBe(false);
  });
});

describe("a call the scanner does refuse (what its header promises, held here against a regression)", () => {
  it.each([
    [
      "a function nobody mentions",
      `async function unused() { return resolveRequestOrganization(); }\nexport default function Page() { return null; }`,
    ],
    [
      "a component declared inside the page and never mentioned",
      `export default function Page() { async function Unused() { return resolveRequestOrganization(); } return null; }`,
    ],
    [
      "a call after a return",
      `export default async function Page() { return null; await resolveRequestOrganization(); }`,
    ],
    [
      "a call under a literal that is never true",
      `export default async function Page() { if (0) { await resolveRequestOrganization(); } return null; }`,
    ],
    [
      "an arrow function assigned to a name nobody mentions",
      `export default function Page() { const unused = async () => { await resolveRequestOrganization(); }; return null; }`,
    ],
    [
      "a call under a literal false conditional expression",
      `export default async function Page() { return false ? await resolveRequestOrganization() : null; }`,
    ],
    [
      "a call under a literal true conditional expression, on the false side",
      `export default async function Page() { return true ? null : await resolveRequestOrganization(); }`,
    ],
    [
      "a call on the right of false &&",
      `export default async function Page() { return false && (await resolveRequestOrganization()); }`,
    ],
    [
      "a call on the right of true ||",
      `export default async function Page() { return true || (await resolveRequestOrganization()); }`,
    ],
    [
      "a call under a null literal",
      `export default async function Page() { if (null) { await resolveRequestOrganization(); } return null; }`,
    ],
    [
      "a call under an empty string literal",
      `export default async function Page() { if ("") { await resolveRequestOrganization(); } return null; }`,
    ],
    [
      "a call that is only a condition, never awaited",
      `export default async function Page() { return resolveRequestOrganization() ? null : null; }`,
    ],
    [
      "a call whose answer is called and not awaited",
      `export default async function Page() { resolveRequestOrganization()(); return null; }`,
    ],
    [
      "a call whose answer nothing waits for",
      `export default async function Page() { const dropped = resolveRequestOrganization(); return null; }`,
    ],
    [
      "a call after a throw in an if and else",
      `export default async function Page() { if (Math.random()) { throw new Error("a"); } else { throw new Error("b"); } await resolveRequestOrganization(); }`,
    ],
  ])("does not credit %s", (_name, body) => {
    expect(pageHas(body)).toBe(false);
  });
});

describe("a call that the body of the page does not wait for is not a resolution of the page", () => {
  it("is not credited when it is made only in generateMetadata", () => {
    expect(
      pageHas(
        `export async function generateMetadata() { await resolveRequestOrganization(); return {}; }\nexport default function Page() { return null; }`,
      ),
    ).toBe(false);
  });

  it("is not credited when it is made only in generateViewport", () => {
    expect(
      pageHas(
        `export async function generateViewport() { await resolveRequestOrganization(); return {}; }\nexport default function Page() { return null; }`,
      ),
    ).toBe(false);
  });

  it("is credited when the default export asks as well as generateMetadata", () => {
    expect(
      pageHas(
        `export async function generateMetadata() { return {}; }\nexport default async function Page() { await resolveRequestOrganization(); return null; }`,
      ),
    ).toBe(true);
  });
});

describe("the real tree: no entry file stands on a metadata call alone", () => {
  const APP_ROOT = join(import.meta.dirname, "..", "..", "src", "app");
  const ENTRY_NAME = /^(page|layout|route|not-found)\.(tsx?|jsx?)$/;
  const files: EntrySource[] = readdirSync(APP_ROOT, {
    recursive: true,
    encoding: "utf8",
  })
    .map((entry) => entry.split(sep).join("/"))
    .filter((entry) => ENTRY_NAME.test(posix.basename(entry)))
    .sort()
    .map((path) => ({
      path,
      source: readFileSync(join(APP_ROOT, path), "utf8"),
    }));
  const keysOfClass = new Set([
    ...ENTRY_READERS.map((reader) => keyOf(reader.module, reader.name)),
    ...MESSAGE_LOADERS.map((loader) => keyOf(loader.module, loader.name)),
  ]);
  const allowlisted = new Set(ALLOWLIST.map((entry) => entry.path));

  function classKeysOf(sources: readonly EntrySource[]): Map<string, string[]> {
    return new Map(
      [...resolutionsOfAll(sources)].map(([path, { calls, handedOn }]) => [
        path,
        [...calls, ...handedOn].filter((key) => keysOfClass.has(key)),
      ]),
    );
  }

  /** The same file with `generateMetadata` and `generateViewport` no longer exported, so Next would not run them. */
  function withoutMetadataExports(source: string): string {
    return source.replace(
      /export\s+((?:async\s+)?function\s+generate(?:Metadata|Viewport)\b)/g,
      "$1",
    );
  }

  it("reads the whole tree", () => {
    expect(files.length).toBeGreaterThanOrEqual(117);
  });

  it("finds every entry file that resolves or loads messages still doing so once its metadata functions are not run", () => {
    const asIs = classKeysOf(files);
    const withoutMetadata = classKeysOf(
      files.map(({ path, source }) => ({
        path,
        source: withoutMetadataExports(source),
      })),
    );

    const standingOnMetadata = files
      .map(({ path }) => path)
      .filter(
        (path) =>
          !allowlisted.has(path) &&
          (asIs.get(path) ?? []).length > 0 &&
          (withoutMetadata.get(path) ?? []).length === 0,
      );

    expect(standingOnMetadata).toEqual([]);
  });
});

describe("the NextIntlClientProvider credit: a server provider with no messages of its own awaits the request config", () => {
  const LAYOUT = "[locale]/layout.tsx";
  const IMPORT = `import { NextIntlClientProvider } from "next-intl";`;
  const rendersProvider = (source: string, path = LAYOUT): boolean =>
    resolutionsOfAll([{ path, source }])
      .get(path)
      ?.renders.has(MESSAGE_PROVIDER_KEY) ?? false;
  const layout = (element: string, imports = IMPORT): string =>
    `${imports}\nexport default function Layout({ children }: { children: unknown }) { return ${element}; }`;

  it.each([
    [
      "the provider as imported",
      layout("<NextIntlClientProvider>{children}</NextIntlClientProvider>"),
    ],
    ["a self-closing provider", layout("<NextIntlClientProvider />")],
    [
      "an aliased import",
      layout(
        "<Provider>{children}</Provider>",
        `import { NextIntlClientProvider as Provider } from "next-intl";`,
      ),
    ],
    [
      "a locale prop, which is not messages",
      layout(
        `<NextIntlClientProvider locale="ro">{children}</NextIntlClientProvider>`,
      ),
    ],
    [
      "a formats and a timeZone prop",
      layout(
        `<NextIntlClientProvider timeZone="UTC" now={new Date()}>{children}</NextIntlClientProvider>`,
      ),
    ],
    [
      "an inner provider with no messages inside an outer one that has them",
      layout(
        `<NextIntlClientProvider messages={{}}><NextIntlClientProvider>{children}</NextIntlClientProvider></NextIntlClientProvider>`,
      ),
    ],
    [
      "an outer provider with no messages around an inner one that has them",
      layout(
        `<NextIntlClientProvider><NextIntlClientProvider messages={{}}>{children}</NextIntlClientProvider></NextIntlClientProvider>`,
      ),
    ],
    [
      "a provider on one branch of a conditional",
      layout(
        `Math.random() ? <NextIntlClientProvider>{children}</NextIntlClientProvider> : children`,
      ),
    ],
    [
      "a directive that is not the first statement, which React does not read",
      `${IMPORT}\n"use client";\nexport default function Layout() { return <NextIntlClientProvider />; }`,
    ],
  ])("credits %s", (_name, source) => {
    expect(rendersProvider(source)).toBe(true);
  });

  it.each([
    [
      "a messages prop",
      layout(
        "<NextIntlClientProvider messages={{}}>{children}</NextIntlClientProvider>",
      ),
    ],
    [
      "a messages prop that is undefined",
      layout(
        "<NextIntlClientProvider messages={undefined}>{children}</NextIntlClientProvider>",
      ),
    ],
    [
      "a spread that may carry messages",
      layout(
        "<NextIntlClientProvider {...{ messages: {} }}>{children}</NextIntlClientProvider>",
      ),
    ],
    [
      "a provider of another module under the same name",
      layout(
        "<NextIntlClientProvider>{children}</NextIntlClientProvider>",
        `import { NextIntlClientProvider } from "./provider";`,
      ),
    ],
    [
      "another export of next-intl rendered as an element",
      layout(
        '<Link href="/">{children}</Link>',
        `import { Link } from "next-intl";`,
      ),
    ],
    [
      "a provider from next-intl/client",
      layout(
        "<NextIntlClientProvider>{children}</NextIntlClientProvider>",
        `import { NextIntlClientProvider } from "next-intl/client";`,
      ),
    ],
    [
      "a type-only import",
      layout(
        "<NextIntlClientProvider>{children}</NextIntlClientProvider>",
        `import type { NextIntlClientProvider } from "next-intl";`,
      ),
    ],
    [
      "a local component with the provider's name",
      `function NextIntlClientProvider({ children }: { children: unknown }) { return children; }\nexport default function Layout({ children }: { children: unknown }) { return <NextIntlClientProvider>{children}</NextIntlClientProvider>; }`,
    ],
    [
      "a parameter that shadows the import",
      `${IMPORT}\nexport default function Layout({ NextIntlClientProvider, children }: { NextIntlClientProvider: any; children: unknown }) { return <NextIntlClientProvider>{children}</NextIntlClientProvider>; }`,
    ],
    [
      "a provider only in a function nobody mentions",
      `${IMPORT}\nfunction Unused() { return <NextIntlClientProvider />; }\nexport default function Layout({ children }: { children: unknown }) { return children; }`,
    ],
    [
      "a provider only in generateMetadata",
      `${IMPORT}\nexport async function generateMetadata() { return <NextIntlClientProvider /> as never; }\nexport default function Layout({ children }: { children: unknown }) { return children; }`,
    ],
    [
      "a client component with a double-quoted directive",
      `"use client";\n${layout("<NextIntlClientProvider />")}`,
    ],
    [
      "a client component with a single-quoted directive",
      `'use client';\n${layout("<NextIntlClientProvider />")}`,
    ],
    [
      "a client component whose directive follows another one",
      `"use strict";\n"use client";\n${layout("<NextIntlClientProvider />")}`,
    ],
  ])("does not credit %s", (_name, source) => {
    expect(rendersProvider(source)).toBe(false);
  });

  it("does not take a source module of the application for the package that bears its name", () => {
    const path = "[locale]/planted/page.tsx";
    const resolutions = resolutionsOfAll([
      {
        path,
        source: `import { getTranslations } from "@/next-intl/server";\nexport default async function Page() { await getTranslations(); return null; }`,
      },
    ]).get(path);

    expect(
      resolutions?.calls.has(keyOf("next-intl/server", "getTranslations")),
    ).toBe(false);
  });
});

describe("round 4: a reader written inside a wrapper that changes nothing", () => {
  it.each([
    [
      "parentheses around the callee",
      `export default async function Page() { await (resolveRequestOrganization)(); return null; }`,
    ],
    [
      "a type assertion on the callee",
      `export default async function Page() { await (resolveRequestOrganization as () => Promise<unknown>)(); return null; }`,
    ],
    [
      "a non-null assertion on the callee",
      `export default async function Page() { await resolveRequestOrganization!(); return null; }`,
    ],
    [
      "a satisfies expression on the callee",
      `export default async function Page() { await (resolveRequestOrganization satisfies () => Promise<unknown>)(); return null; }`,
    ],
    [
      "parentheses around the awaited call",
      `export default async function Page() { await (resolveRequestOrganization()); return null; }`,
    ],
    [
      "a type assertion on the awaited call",
      `export default async function Page() { (await resolveRequestOrganization()) as unknown; return null; }`,
    ],
    [
      "a non-null assertion on the awaited call",
      `export default async function Page() { (await resolveRequestOrganization())!; return null; }`,
    ],
    [
      "a satisfies expression on the awaited call",
      `export default async function Page() { (await resolveRequestOrganization()) satisfies unknown; return null; }`,
    ],
    [
      "a default export that is wrapped",
      `const Page = async () => { await resolveRequestOrganization(); return null; };\nexport default (Page as () => Promise<null>);`,
    ],
  ])("counts it through %s", (_name, body) => {
    expect(pageHas(body)).toBe(true);
  });
});

describe("round 4: which file names are route handlers", () => {
  const GET = `export async function GET() { await readOrganizationOrRefuse({ report: () => undefined, unavailable: () => new Response(null) }); return new Response("ok"); }`;

  it.each([
    "route.ts",
    "route.tsx",
    "route.js",
    "route.jsx",
    "api/planted/route.ts",
    "api/planted/route.js",
    "api/planted/route.jsx",
    "api/planted/route.tsx",
  ])("counts the method of %s", (path) => {
    expect(passes(path, `${ROUTE_READER}\n${GET}`, readerKey)).toBe(true);
  });

  it.each([
    "api/planted/staff-route.ts",
    "api/planted/xroute.js",
    "api/planted/routes.ts",
    "api/planted/route.mjs",
    "api/planted/route.ts.txt",
  ])("does not count the method of %s: it is no route handler", (path) => {
    expect(passes(path, `${ROUTE_READER}\n${GET}`, readerKey)).toBe(false);
  });
});
