import { readFileSync, readdirSync } from "node:fs";
import { join, sep } from "node:path";

import { describe, expect, it } from "vitest";

import roMessages from "../../src/messages/ro.json";
import ruMessages from "../../src/messages/ru.json";
import {
  PAGE_CENSUS,
  isVisited,
  type CensusRow,
  type NamedState,
} from "./page-census-table";

const SOURCE_ROOT = join(import.meta.dirname, "..", "..", "src");
const APP_ROOT = join(SOURCE_ROOT, "app");
const PAGE_FILE = /(^|\/)page\.tsx$/;

function pageFilesOnDisk(): string[] {
  return readdirSync(APP_ROOT, { recursive: true, encoding: "utf8" })
    .map((entry) => entry.split(sep).join("/"))
    .filter((entry) => PAGE_FILE.test(entry));
}

function readSource(file: string): string {
  return readFileSync(join(SOURCE_ROOT, file), "utf8");
}

/** How the files and the rows disagree: a page no row lists, a row whose file is gone, a page listed twice. */
function censusDefects(
  files: readonly string[],
  rows: readonly CensusRow[],
): string[] {
  const listed = rows.map((row) => row.page);
  return [
    ...files
      .filter((file) => !listed.includes(file))
      .map((file) => `unlisted page: ${file}`),
    ...listed
      .filter((page) => !files.includes(page))
      .map((page) => `row with no file: ${page}`),
    ...listed
      .filter((page, index) => listed.indexOf(page) !== index)
      .map((page) => `listed twice: ${page}`),
  ];
}

function hasCatalogueKey(catalogue: object, key: string): boolean {
  let node: unknown = catalogue;
  for (const part of key.split(".")) {
    node = (node as Record<string, unknown> | undefined)?.[part];
  }
  return typeof node === "string";
}

function stateDefects(
  state: NamedState,
  sourceOf: (file: string) => string,
): string[] {
  const { file, text } = state.source;
  const defects = sourceOf(file).includes(text)
    ? []
    : [`${file} no longer holds ${text}`];
  if (state.by !== "message") return defects;
  const isWritten = [roMessages, ruMessages].every((catalogue) =>
    hasCatalogueKey(catalogue, state.messageKey),
  );
  return isWritten ? defects : [...defects, `no key ${state.messageKey}`];
}

/** A visited row with no named state, and every citation that no longer holds. */
function citationDefects(
  rows: readonly CensusRow[],
  sourceOf: (file: string) => string,
): string[] {
  return rows.filter(isVisited).flatMap((row) => {
    if (row.states.length === 0) return [`${row.page} names no state`];
    return row.states.flatMap((state) => stateDefects(state, sourceOf));
  });
}

const FILES = pageFilesOnDisk();

describe("the page census lists every page of the app", () => {
  it("holds one row per page.tsx, and no row without its file", () => {
    expect(FILES).toContain("[locale]/staff/kitchens/page.tsx");
    expect(censusDefects(FILES, PAGE_CENSUS)).toEqual([]);
  });

  it("fails on a planted page no row lists", () => {
    const planted = [...FILES, "[locale]/staff/planted/page.tsx"];

    expect(censusDefects(planted, PAGE_CENSUS)).toEqual([
      "unlisted page: [locale]/staff/planted/page.tsx",
    ]);
  });

  it("fails on a planted row whose file is gone", () => {
    const planted: CensusRow = {
      page: "[locale]/gone/page.tsx",
      audience: "excluded",
      reason: "planted",
    };

    expect(censusDefects(FILES, [...PAGE_CENSUS, planted])).toEqual([
      "row with no file: [locale]/gone/page.tsx",
    ]);
  });

  it("counts every page under the staff area as a staff visit", () => {
    const staffRows = PAGE_CENSUS.filter(isVisited)
      .filter((row) => row.audience.startsWith("staff-"))
      .map((row) => row.page)
      .sort();

    expect(staffRows).toEqual(
      FILES.filter((file) => file.startsWith("[locale]/staff/")).sort(),
    );
  });
});

describe("every visited page names its state", () => {
  it("cites a file that still holds the state, in both catalogues where it is words", () => {
    expect(citationDefects(PAGE_CENSUS, readSource)).toEqual([]);
  });

  it("fails on a planted row with no state", () => {
    const planted: CensusRow = {
      page: "planted/page.tsx",
      audience: "visitor",
      precondition: "planted",
      status: 200,
      states: [],
    };

    expect(citationDefects([planted], readSource)).toEqual([
      "planted/page.tsx names no state",
    ]);
  });

  it("fails on a planted citation its file does not hold", () => {
    const planted: CensusRow = {
      page: "planted/page.tsx",
      audience: "visitor",
      precondition: "planted",
      status: 200,
      states: [
        {
          by: "message",
          messageKey: "planted.title",
          source: { file: "planted.tsx", line: 1, text: "{copy.title}" },
        },
      ],
    };

    expect(citationDefects([planted], () => "")).toEqual([
      "planted.tsx no longer holds {copy.title}",
      "no key planted.title",
    ]);
  });
});
