import { readFileSync, readdirSync } from "node:fs";
import { join, posix, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { ALLOWLIST, ENTRY_READERS } from "./organization-census-allowlist";
import { isCodeFile, type EntrySource } from "./organization-census-calls";
import { judgeCensus, type CensusRules } from "./organization-census-judge";

/**
 * M23 W1 QA round 4: the census judge on the text-only pages and on plants of the helper they ask
 * (`requireOrganizationOrOutage`). A page that stops asking must be named by the judge; a plant that only looks like an
 * ask must not be credited. Plants live in memory. The judge is a static scan: a swallowed refusal (`catch`, `.catch`,
 * a race) and a page whose guard sits under a boundary are out of its reach and are not asserted here.
 */
const APP_ROOT = join(import.meta.dirname, "..", "..", "src", "app");
const RULES: CensusRules = { readers: ENTRY_READERS, allowlist: ALLOWLIST };

const HELPER_MODULE = "lib/server/organization/require-organization-or-outage";
const HELPER = "requireOrganizationOrOutage";
/** The contact page needs the organization it asks for, so it calls the reader that hands it on. */
const CONTACT_PAGE = "[locale]/configurator/contact/page.tsx";
const CONTACT_PAGE_HELPER = "resolveRequestOrganizationOrOutage";

const TEXT_PAGES = [
  "[locale]/account/confirm-email/page.tsx",
  "[locale]/account/forgot-password/page.tsx",
  "[locale]/account/login/page.tsx",
  "[locale]/account/register/page.tsx",
  "[locale]/account/reset-password/page.tsx",
  "[locale]/account/revert-email/page.tsx",
  "[locale]/account/verify-email/page.tsx",
  CONTACT_PAGE,
];

function helperOf(path: string): string {
  return path === CONTACT_PAGE ? CONTACT_PAGE_HELPER : HELPER;
}

function guardOf(path: string): string {
  return `await ${helperOf(path)}();`;
}

function entrySourcesOnDisk(): EntrySource[] {
  return readdirSync(APP_ROOT, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.split(sep).join("/"))
    .filter((entry) =>
      /^(page|route|layout|not-found)\.(tsx?|jsx?)$/.test(
        posix.basename(entry),
      ),
    )
    .sort()
    .map((path) => ({
      path,
      source: isCodeFile(path)
        ? readFileSync(join(APP_ROOT, path), "utf8")
        : "",
    }));
}

function problemsNaming(
  path: string,
  replacement: string | undefined,
): readonly string[] {
  const files = entrySourcesOnDisk().map((file) =>
    file.path === path && replacement !== undefined
      ? { path, source: replacement }
      : file,
  );
  return judgeCensus(files, RULES).problems.filter((problem) =>
    problem.includes(path),
  );
}

describe("the eight pages that ask the helper, each with its guard taken out in memory", () => {
  const files = entrySourcesOnDisk();

  it("finds the real tree whole, and no problem in it", () => {
    expect(files.length).toBeGreaterThan(50);
    expect(judgeCensus(files, RULES).problems).toEqual([]);
  });

  it.each(TEXT_PAGES)("%s asks the helper once, in its body", (path) => {
    const source = files.find((file) => file.path === path)?.source ?? "";

    expect(source.split(guardOf(path))).toHaveLength(2);
  });

  it.each(TEXT_PAGES)(
    "names %s as forgetting the organization when its guard line is gone",
    (path) => {
      const source = files.find((file) => file.path === path)?.source ?? "";

      const problems = problemsNaming(
        path,
        source.replace(guardOf(path), "undefined;"),
      );

      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/forgets the organization/);
    },
  );

  it.each(TEXT_PAGES)(
    "names %s as forgetting the organization when the guard is only imported",
    (path) => {
      const source = files.find((file) => file.path === path)?.source ?? "";

      const problems = problemsNaming(
        path,
        source.replace(guardOf(path), `${helperOf(path)};`),
      );

      expect(problems).toHaveLength(1);
    },
  );
});

describe("the privacy notice, whose guard is its own message load", () => {
  const PATH = "[locale]/privacy-notice/page.tsx";
  const LOAD = "const translate = await getTranslations({ locale });";
  const NO_LOAD = "const translate = ((key: string) => key) as never;";
  const source =
    entrySourcesOnDisk().find((file) => file.path === PATH)?.source ?? "";
  /** The load of its body is the last one: the first is in `generateMetadata`, which Next does not wait for. */
  const bodyLoadAt = source.lastIndexOf(LOAD);
  const withoutBodyLoad =
    source.slice(0, bodyLoadAt) +
    NO_LOAD +
    source.slice(bodyLoadAt + LOAD.length);

  it("loads its messages in generateMetadata and again in its body", () => {
    expect(source.split(LOAD)).toHaveLength(3);
  });

  it("is named as forgetting the organization when the body's load is taken out, the metadata's staying", () => {
    const problems = problemsNaming(PATH, withoutBodyLoad);

    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/forgets the organization/);
  });
});

describe("plants of the guard on a page that otherwise asks nothing", () => {
  const PLANT = "[locale]/planted/page.tsx";
  const IMPORT = `import { requireOrganizationOrOutage } from "@/${HELPER_MODULE}";`;

  function judgesAsAsking(source: string): boolean {
    const others = RULES.readers
      .filter((reader) => reader.name !== "requireOrganizationOrOutage")
      .map(
        (reader, index): EntrySource => ({
          path: `[locale]/caller-${String(index)}/page.tsx`,
          source: `import { ${reader.name} } from "@/${reader.module}";\nexport default function P() { return ${reader.name}(); }`,
        }),
      );
    const real = entrySourcesOnDisk().filter((file) =>
      TEXT_PAGES.includes(file.path),
    );
    const { problems } = judgeCensus(
      [...others, ...real, { path: PLANT, source }],
      RULES,
    );
    return !problems.some((problem) => problem.includes(PLANT));
  }

  it.each([
    [
      "an awaited call",
      `${IMPORT}\nexport default async function Page() { await requireOrganizationOrOutage(); return null; }`,
    ],
    [
      "an awaited call after the element is built",
      `${IMPORT}\nexport default async function Page() { const element = <p />; await requireOrganizationOrOutage(); return element; }`,
    ],
    [
      "an aliased import",
      `import { requireOrganizationOrOutage as guard } from "@/${HELPER_MODULE}";\nexport default async function Page() { await guard(); return null; }`,
    ],
    [
      "a namespace import",
      `import * as guards from "@/${HELPER_MODULE}";\nexport default async function Page() { await guards.requireOrganizationOrOutage(); return null; }`,
    ],
  ])("credits %s", (_name, source) => {
    expect(judgesAsAsking(source)).toBe(true);
  });

  it.each([
    [
      "a bare call nobody awaits",
      `${IMPORT}\nexport default async function Page() { requireOrganizationOrOutage(); return null; }`,
    ],
    [
      "a call under void",
      `${IMPORT}\nexport default async function Page() { void requireOrganizationOrOutage(); return null; }`,
    ],
    [
      "a promise held and never awaited",
      `${IMPORT}\nexport default async function Page() { const pending = requireOrganizationOrOutage(); return pending === undefined ? null : null; }`,
    ],
    [
      "a call only in generateMetadata",
      `${IMPORT}\nexport async function generateMetadata() { await requireOrganizationOrOutage(); return {}; }\nexport default async function Page() { return null; }`,
    ],
    [
      "a call only in generateViewport",
      `${IMPORT}\nexport async function generateViewport() { await requireOrganizationOrOutage(); return {}; }\nexport default async function Page() { return null; }`,
    ],
    [
      "an import that is never called",
      `${IMPORT}\nexport default async function Page() { return null; }`,
    ],
    [
      "a function of that name from another module",
      `import { requireOrganizationOrOutage } from "@/lib/server/other/require-organization-or-outage";\nexport default async function Page() { await requireOrganizationOrOutage(); return null; }`,
    ],
    [
      "a local function of that name",
      `async function requireOrganizationOrOutage() { return undefined; }\nexport default async function Page() { await requireOrganizationOrOutage(); return null; }`,
    ],
    [
      "a call after a return",
      `${IMPORT}\nexport default async function Page() { return null; await requireOrganizationOrOutage(); }`,
    ],
    [
      "a parameter that shadows the helper",
      `${IMPORT}\nexport default async function Page(requireOrganizationOrOutage: () => Promise<void>) { await requireOrganizationOrOutage(); return null; }`,
    ],
  ])("does not credit %s", (_name, source) => {
    expect(judgesAsAsking(source)).toBe(false);
  });
});

describe("the provider credit is for the layout file, not for a page", () => {
  const PROVIDER = `import { NextIntlClientProvider } from "next-intl";`;
  const SIBLING = `${PROVIDER}\nexport default function Page() { return (<><main /><NextIntlClientProvider locale="ro" /></>); }`;

  function problemsOfPlant(path: string, source: string): readonly string[] {
    const { problems } = judgeCensus([{ path, source }], {
      readers: [],
      allowlist: [],
    });
    return problems.filter((problem) => problem.includes(path));
  }

  it("classes a layout that renders the server provider as loading the request's messages", () => {
    expect(
      problemsOfPlant(
        "[locale]/layout.tsx",
        `${PROVIDER}\nexport default function Layout({ children }: { children: unknown }) { return <NextIntlClientProvider>{children}</NextIntlClientProvider>; }`,
      ),
    ).toEqual([]);
  });

  it("does not class a page that renders the provider beside its own content: the body is sent whatever the provider does", () => {
    expect(problemsOfPlant("[locale]/planted/page.tsx", SIBLING)).toEqual([
      expect.stringMatching(/forgets the organization/),
    ]);
  });
});
