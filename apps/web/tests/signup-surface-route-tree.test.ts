import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  FOLDERS_WITH_THEIR_OWN_CATCH_ALL,
  listedSignUpPages,
  UNMATCHED_SEGMENT,
} from "../src/lib/server/signup/signup-surface";

/**
 * M23 W5-S2: the facts about `src/app` that the proxy's sign-up rules lean on, read from the disk so that a change to
 * the tree fails here and not in a browser (plan section 3a, A2 to A4).
 */

const APP_DIRECTORY = join(import.meta.dirname, "../src/app");
const PROXY_SOURCE = join(import.meta.dirname, "../src/proxy.ts");
const ROUTE_FILE = /^(page|route)\.(tsx?|jsx?)$/;
const CATCH_ALL_FOLDER = /^\[{1,2}\.\.\.[A-Za-z]+\]{1,2}$/;

function entriesUnder(
  directory: string,
): { path: string; isFolder: boolean }[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true }).map(
    (entry) => ({
      path: join(entry.parentPath, entry.name).slice(APP_DIRECTORY.length + 1),
      isFolder: entry.isDirectory(),
    }),
  );
}

function topLevelFolders(): string[] {
  return readdirSync(APP_DIRECTORY, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

describe("the route folder the rewrite names", () => {
  it("no folder under app/ is called _unmatched, so the rewrite's target falls to a catch-all", () => {
    const folders = entriesUnder(APP_DIRECTORY)
      .filter(({ isFolder }) => isFolder)
      .map(({ path }) => path.split("/"))
      .flat();

    expect(UNMATCHED_SEGMENT).toBe("_unmatched");
    expect(folders).not.toContain(UNMATCHED_SEGMENT);
  });

  it("no route file sits in a folder that is private to Next, which a `_` prefix makes", () => {
    const privateRoutes = entriesUnder(APP_DIRECTORY).filter(
      ({ path }) =>
        ROUTE_FILE.test(path.split("/").pop() ?? "") &&
        path.split("/").some((segment) => segment.startsWith("_")),
    );

    expect(privateRoutes.map(({ path }) => path)).toEqual([]);
  });
});

describe("the two folders the rewrite never enters", () => {
  it("are the top-level folders, other than the locale's, that carry a catch-all of their own", () => {
    const withCatchAll = topLevelFolders().filter(
      (name) =>
        !name.startsWith("[") &&
        readdirSync(join(APP_DIRECTORY, name)).some((child) =>
          CATCH_ALL_FOLDER.test(child),
        ),
    );

    expect(withCatchAll.sort()).toEqual(
      [...FOLDERS_WITH_THEIR_OWN_CATCH_ALL].sort(),
    );
    expect(withCatchAll.sort()).toEqual(["api", "internal"]);
  });

  it("leave the other top-level folders without a page or a route, so /{x}/signup there reaches [locale] as at HEAD", () => {
    const others = topLevelFolders().filter(
      (name) =>
        !name.startsWith("[") &&
        !name.startsWith("(") &&
        !FOLDERS_WITH_THEIR_OWN_CATCH_ALL.includes(name),
    );

    const routes = entriesUnder(APP_DIRECTORY).filter(
      ({ path }) =>
        others.includes(path.split("/")[0] ?? "") &&
        ROUTE_FILE.test(path.split("/").pop() ?? ""),
    );

    expect(others.sort()).toEqual(["configurator", "d", "s"]);
    expect(routes).toEqual([]);
  });
});

describe("the listed sign-up pages", () => {
  it.each(listedSignUpPages().map((page) => page.segments.join("/")))(
    "%s has a page.tsx in the sign-up group",
    (segments) => {
      expect(
        existsSync(
          join(APP_DIRECTORY, "(platform)", "[locale]", segments, "page.tsx"),
        ),
      ).toBe(true);
    },
  );

  it("are the form page and the confirmation page: a page joins the list in the commit that adds its page.tsx", () => {
    expect(listedSignUpPages()).toEqual([
      { segments: ["signup"], kind: "form" },
      { segments: ["signup", "verify"], kind: "verify" },
    ]);
  });
});

describe("proxy.ts", () => {
  it("makes its dynamic imports of the same five modules as before the sign-up surface, the one of the sign-up page count (plan A7) and the one of the suspended organization's page (M23 Q12)", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(PROXY_SOURCE, "utf8");

    const specifiers = [...source.matchAll(/\bimport\(\s*"([^"]+)"/g)].map(
      (match) => match[1],
    );

    expect(specifiers.sort()).toEqual([
      "@/lib/server/organization/organization-directory-instance",
      "@/lib/server/organization/organization-of-request",
      "@/lib/server/organization/organization-settings-reader",
      // The suspended organization's page, its words from the message files, which this file may not import itself.
      "@/lib/server/organization/suspended-page",
      "@/lib/server/rate-limit/limits-unless-exempt",
      "@/lib/server/rate-limit/page-limit-response",
      "@/lib/server/rate-limit/signup-page-count",
    ]);
  });

  it("imports the sign-up surface statically and nothing of persistence", async () => {
    const { readFileSync } = await import("node:fs");
    const source = readFileSync(PROXY_SOURCE, "utf8");

    const statics = [
      ...source.matchAll(/^import [^;]*?from "([^"]+)";/gms),
    ].map((match) => match[1]);

    expect(statics).toContain("@/lib/server/signup/signup-surface");
    expect(
      statics.filter((path) => (path ?? "").includes("persistence")),
    ).toEqual([]);
  });
});
