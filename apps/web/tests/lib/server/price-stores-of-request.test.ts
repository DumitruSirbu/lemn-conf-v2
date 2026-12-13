import { describe, expect, it } from "vitest";

import { codeOf, importClosureOf } from "../../support/source-import-closure";

// The helper that tells a request's organization is reached by customer code (the price root, the new-kitchen defaults),
// and the R-d guard reads those files' text, not what they import. This pins what the helper itself can reach: the
// resolver and the price stores, and nothing under `price-dashboard/`, where the drafts and the archive are read.

const HELPER = "lib/server/price-stores-of-request.ts";
const CUSTOMER_IMPORTERS = [
  "lib/server/active-price-book.ts",
  "lib/server/price-dashboard/new-kitchen-defaults.ts",
];
const REQUEST_ORGANIZATION = "@/lib/server/price-stores-of-request";

function specifiersOf(path: string): string[] {
  return [...codeOf(path).matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
}

describe("the helper that tells a request's organization", () => {
  it("imports the resolver and the price stores, and the persistence types", () => {
    expect(specifiersOf(HELPER).sort()).toEqual([
      "@/lib/server/organization/request-organization",
      "@/lib/server/price-stores",
      "@lemnaria/persistence",
      "server-only",
    ]);
  });

  it("reaches nothing under price-dashboard/, however far its imports go", () => {
    const reached = importClosureOf(HELPER).filter((path) =>
      path.startsWith("lib/server/price-dashboard/"),
    );

    expect(reached).toEqual([]);
  });

  it.each(CUSTOMER_IMPORTERS)(
    "%s takes requestOrganizationId of it, and nothing else",
    (path) => {
      const pattern = new RegExp(
        `import\\s*\\{([^}]*)\\}\\s*from\\s*"${REQUEST_ORGANIZATION}"`,
      );

      expect(pattern.exec(codeOf(path))?.[1]?.trim()).toBe(
        "requestOrganizationId",
      );
    },
  );
});
