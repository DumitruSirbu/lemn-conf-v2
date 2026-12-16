import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  SHORTEST_SLUG_MARKER_LENGTH,
  assertSafeSlugMarker,
  assertSafeTableIdentifier,
} from "./support/slug-marker-guard.js";

/**
 * The guard `createTestOrganizations` and `removeMarkedOrganizations` run before any query (the M18 W9 fix round): the
 * cleanup deletes every organization whose slug starts with the marker, so an empty, short or wildcard marker reaches
 * organizations that are not the suite's. Offline; it imports only the pure check, not `test-organizations.ts`, which
 * opens connections.
 */

const TESTS_DIRECTORY = dirname(fileURLToPath(import.meta.url));

describe("assertSafeSlugMarker", () => {
  it.each<[string, string]>([
    ["an empty marker", ""],
    ["a one-character marker", "w"],
    ["a four-character marker", "w9-b"],
    ["a marker with a like percent", "w9-property-%"],
    ["a marker with a like underscore", "w9_property-"],
    ["a marker with a backslash", "w9-prop\\erty-"],
    ["a marker that is only a wildcard", "%%%%%%"],
  ])("refuses %s", (_label, marker) => {
    expect(() => {
      assertSafeSlugMarker(marker);
    }).toThrow(/Refusing the slug marker/);
  });

  it.each<[string, string]>([
    ["a five-character marker", "w9-bo"],
    ["a marker of the shape every suite uses", "w9-bootstrap-"],
    ["a marker with digits and hyphens", "w4a-config-editable-"],
  ])("allows %s", (_label, marker) => {
    expect(marker.length).toBeGreaterThanOrEqual(SHORTEST_SLUG_MARKER_LENGTH);
    expect(() => {
      assertSafeSlugMarker(marker);
    }).not.toThrow();
  });

  it("quotes the refused marker so an empty one is visible", () => {
    expect(() => {
      assertSafeSlugMarker("");
    }).toThrow('Refusing the slug marker "":');
  });
});

describe("assertSafeTableIdentifier", () => {
  it.each<[string, string]>([
    ["an empty name", ""],
    ["a statement after the name", "designs; drop table designs"],
    ["a quoted name", '"designs"'],
    ["a schema-qualified name", "public.designs"],
    ["a name with a space", "design notes"],
    ["an uppercase name", "Designs"],
    ["a name that starts with a digit", "1designs"],
    ["a comment", "designs--"],
    ["a trailing newline", "designs\n"],
  ])("refuses %s", (_label, table) => {
    expect(() => {
      assertSafeTableIdentifier(table);
    }).toThrow(/Refusing the table/);
  });

  it.each(["designs", "csp_report_cursor", "_staging2", "rate_limit_counters"])(
    "allows %s",
    (table) => {
      expect(() => {
        assertSafeTableIdentifier(table);
      }).not.toThrow();
    },
  );
});

describe("both cleanup entry points run the guard before any query", () => {
  const source = readFileSync(
    join(TESTS_DIRECTORY, "support/test-organizations.ts"),
    "utf8",
  );

  function bodyOf(functionName: string): string {
    const start = source.indexOf(`export async function ${functionName}`);
    return source.slice(start, source.indexOf("\n}\n", start));
  }

  it("createTestOrganizations guards before it removes or inserts anything", () => {
    const body = bodyOf("createTestOrganizations");
    const guard = body.indexOf("assertSafeSlugMarker(slugMarker)");

    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(body.indexOf("removeMarkedOrganizations("));
  });

  it("removeMarkedOrganizations checks every extra table's name before it builds a statement or calls neon()", () => {
    const body = bodyOf("removeMarkedOrganizations");
    const guard = body.indexOf(
      "extraTables.forEach(assertSafeTableIdentifier)",
    );

    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(body.indexOf("const tables"));
    expect(guard).toBeLessThan(body.indexOf("neon("));
  });

  it("removeMarkedOrganizations guards before it builds a pattern or calls neon()", () => {
    const body = bodyOf("removeMarkedOrganizations");
    const guard = body.indexOf("assertSafeSlugMarker(slugMarker)");

    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(body.indexOf("const pattern"));
    expect(guard).toBeLessThan(body.indexOf("neon("));
  });
});
