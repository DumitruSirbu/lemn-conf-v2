import type { OrganizationDirectory } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getDesign } from "../../../../src/app/api/designs/[id]/route";
import { GET as getPriceNotice } from "../../../../src/app/api/designs/[id]/price-notice/route";
import { GET as getShareStatus } from "../../../../src/app/api/designs/[id]/share/route";
import { POST as mintDesign } from "../../../../src/app/api/designs/route";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  rateLimitStoreOf,
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { directoryWithoutFallback } from "../../../lib/server/organization/directory-for-tests";

/**
 * A request whose organization cannot be told is the route's own `503`, never the platform's `500`: the directory
 * that cannot be asked is not the framework's `404` for a host that resolves to nothing. Nothing is counted, and
 * what the directory failed with reaches no log line.
 */
const DESIGN_ID = "A".repeat(22);
const DIRECTORY_FAILURE_MARKER = "DIRECTORY-FAILURE-MARKER-6203";
const SERVICE_UNAVAILABLE = 503;

const downDirectory: OrganizationDirectory = {
  resolveHost: () => Promise.reject(new Error(DIRECTORY_FAILURE_MARKER)),
  listOrganizations: () => Promise.reject(new Error("not asked")),
};

type RouteHandler = (
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) => Promise<Response>;

const designRoutes: readonly (readonly [string, RouteHandler, string])[] = [
  ["mint (POST /api/designs)", mintDesign, "POST"],
  ["read (GET /api/designs/{id})", getDesign, "GET"],
  ["share status (GET /api/designs/{id}/share)", getShareStatus, "GET"],
  ["price notice (GET /api/designs/{id}/price-notice)", getPriceNotice, "GET"],
];

let loggedLines: string[];

beforeEach(() => {
  useOrganizationDirectory(downDirectory);
  loggedLines = [];
  for (const method of ["error", "warn", "info", "log"] as const) {
    vi.spyOn(console, method).mockImplementation((...line: unknown[]) => {
      loggedLines.push(JSON.stringify(line));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a design route whose request's organization cannot be told", () => {
  it.each(designRoutes)(
    "answers 503 for the %s, counting nothing and logging nothing of what failed",
    async (_title, handler, method) => {
      const counted = vi.spyOn(
        rateLimitStoreOf(LEMNARIA_ORGANIZATION_ID),
        "recordHits",
      );
      const request = new NextRequest(
        `https://lemnaria.test/api/designs/${DESIGN_ID}`,
        { method, headers: { "sec-fetch-site": "same-origin" } },
      );

      const answer = await handler(request, {
        params: Promise.resolve({ id: DESIGN_ID }),
      });

      expect(answer.status).toBe(SERVICE_UNAVAILABLE);
      expect(counted).not.toHaveBeenCalled();
      expect(loggedLines.join("\n")).not.toContain(DIRECTORY_FAILURE_MARKER);
    },
  );
});

describe("a design route on a host that resolves to no organization", () => {
  it.each(designRoutes)(
    "lets the framework's 404 through for the %s",
    async (_title, handler, method) => {
      useOrganizationDirectory(directoryWithoutFallback());
      serveRequestsFrom("unmapped.example");
      const request = new NextRequest(
        `https://lemnaria.test/api/designs/${DESIGN_ID}`,
        { method, headers: { "sec-fetch-site": "same-origin" } },
      );

      const failure: unknown = await handler(request, {
        params: Promise.resolve({ id: DESIGN_ID }),
      }).catch((thrown: unknown) => thrown);

      expect(failure).toMatchObject({
        digest: "NEXT_HTTP_ERROR_FALLBACK;404",
      });
    },
  );
});
