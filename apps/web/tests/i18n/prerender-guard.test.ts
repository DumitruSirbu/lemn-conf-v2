import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  readSource,
  sourceFilesMatching,
} from "../lib/server/server-source-support";

// What keeps "a publish is live on the next request" true (M14 W3, ADR 0188 D3): no route that reads copy is prerendered
// with the files' text frozen into it, and nothing in `src` caches a render across requests, so there is nothing for a
// publish to invalidate.

const PRERENDER_MANIFEST = join(
  import.meta.dirname,
  "../../.next/prerender-manifest.json",
);

interface PrerenderManifest {
  readonly routes: Readonly<Record<string, unknown>>;
  readonly dynamicRoutes: Readonly<Record<string, unknown>>;
}

describe("no cache sits between a publish and the next request", () => {
  it.each([
    ["revalidateTag", /\brevalidateTag\b/],
    ["unstable_cache", /\bunstable_cache\b/],
    ['a "use cache" directive', /["']use cache(?:: \w+)?["']/],
    ["a static segment", /dynamic\s*=\s*["']force-static["']/],
  ])("has no %s anywhere in src", (_name, pattern) => {
    expect(sourceFilesMatching(pattern)).toEqual([]);
  });
});

describe("the request config opts the route out of prerendering", () => {
  it("calls connection() in the request entry of the loader, and only there", () => {
    const loader = readSource("lib/server/translations/effective-messages.ts");

    expect(loader).toMatch(
      /export async function loadEffectiveMessagesForRequest[\s\S]*?await connection\(\);[\s\S]*?return loadEffectiveMessages\(overlayOrganization, locale\)/,
    );
    expect(loader.match(/await connection\(\)/g)).toHaveLength(1);
  });

  it("is what the request config calls, and nothing else in src calls it: connection() throws inside after()", () => {
    expect(
      sourceFilesMatching(/\bloadEffectiveMessagesForRequest\b/).sort(),
    ).toEqual([
      "i18n/request.ts",
      "lib/server/translations/effective-messages.ts",
    ]);
  });

  it.skipIf(!existsSync(PRERENDER_MANIFEST))(
    "leaves no [locale] route in the prerender manifest of the last build",
    () => {
      const manifest = JSON.parse(
        readFileSync(PRERENDER_MANIFEST, "utf8"),
      ) as PrerenderManifest;

      const listed = [
        ...Object.keys(manifest.routes),
        ...Object.keys(manifest.dynamicRoutes),
      ];

      expect(
        listed.filter((route) => /^\/(?:ro|ru)(?:\/|$)|\[locale\]/.test(route)),
      ).toEqual([]);
    },
  );
});
