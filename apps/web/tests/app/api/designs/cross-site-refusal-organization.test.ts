import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BETA_ORGANIZATION } from "../../../support/test-organizations";

// M18 W7 D3 for the design routes' cross-site refusals and the preset read routes' resolver failure: a refusal written
// before a route holds an organization names the one the request's host names, read only when the line is written, and
// `unresolved` when that cannot be told. A resolver failure line names `unresolved`, never an organization.

const resolution = vi.hoisted(() => ({
  resolve: undefined as unknown as () => Promise<{ id: number }>,
}));

vi.mock("@/lib/server/organization/request-organization", async (original) => ({
  ...(await original<
    typeof import("@/lib/server/organization/request-organization")
  >()),
  resolveRequestOrganization: () => resolution.resolve(),
}));

const mint = await import("../../../../src/app/api/designs/route");
const share = await import("../../../../src/app/api/designs/[id]/share/route");
const preset = await import(
  "../../../../src/app/api/designs/[id]/preset/route"
);
const presets = await import("../../../../src/app/api/presets/route");

const DESIGN_ID = "design-1";
const ROUTE_PARAMS = { params: Promise.resolve({ id: DESIGN_ID }) };

function crossSite(method: string, path: string): NextRequest {
  return new NextRequest(`https://lemnaria.test${path}`, {
    method,
    headers: { "sec-fetch-site": "cross-site" },
  });
}

const CROSS_SITE_REFUSALS = [
  [
    "mint",
    "design-operation-refused",
    "mint",
    () => mint.POST(crossSite("POST", "/api/designs")),
  ],
  [
    "share issue",
    "design-operation-refused",
    "share-issue",
    () =>
      share.POST(
        crossSite("POST", `/api/designs/${DESIGN_ID}/share`),
        ROUTE_PARAMS,
      ),
  ],
  [
    "share revoke",
    "design-operation-refused",
    "share-revoke",
    () =>
      share.DELETE(
        crossSite("DELETE", `/api/designs/${DESIGN_ID}/share`),
        ROUTE_PARAMS,
      ),
  ],
  [
    "share status",
    "design-operation-refused",
    "share-status",
    () =>
      share.GET(
        crossSite("GET", `/api/designs/${DESIGN_ID}/share`),
        ROUTE_PARAMS,
      ),
  ],
  [
    "preset save",
    "design-operation-refused",
    "preset-save",
    () =>
      preset.POST(
        crossSite("POST", `/api/designs/${DESIGN_ID}/preset`),
        ROUTE_PARAMS,
      ),
  ],
  [
    "preset update",
    "design-operation-refused",
    "preset-save",
    () =>
      preset.PUT(
        crossSite("PUT", `/api/designs/${DESIGN_ID}/preset`),
        ROUTE_PARAMS,
      ),
  ],
] as const;

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function linesOf(spy: ReturnType<typeof vi.spyOn>): unknown[] {
  return spy.mock.calls.map(([, line]) => line);
}

describe("a cross-site design request's refusal line", () => {
  it.each(CROSS_SITE_REFUSALS)(
    "%s: names the organization the request's host names",
    async (_route, event, operation, send) => {
      resolution.resolve = () => Promise.resolve({ id: BETA_ORGANIZATION });

      const answer = await send();

      expect(answer.status).toBeGreaterThanOrEqual(400);
      expect(linesOf(warn)).toEqual([
        expect.objectContaining({
          event,
          operation,
          organizationId: BETA_ORGANIZATION,
        }),
      ]);
    },
  );

  it.each(CROSS_SITE_REFUSALS)(
    "%s: names 'unresolved' when the host cannot be resolved, and still refuses",
    async (_route, event, operation, send) => {
      resolution.resolve = () => Promise.reject(new Error("directory down"));

      const answer = await send();

      expect(answer.status).toBeGreaterThanOrEqual(400);
      expect(linesOf(warn)).toEqual([
        expect.objectContaining({
          event,
          operation,
          organizationId: "unresolved",
        }),
      ]);
      expect(JSON.stringify(warn.mock.calls)).not.toContain("directory down");
    },
  );
});

describe("a resolver failure on a route that reads presets", () => {
  it("names 'unresolved' on the preset read line, and nothing the resolver failed with", async () => {
    resolution.resolve = () => Promise.reject(new Error("directory down"));

    const answer = await presets.GET(
      new NextRequest("https://lemnaria.test/api/presets"),
    );

    expect(answer.status).toBe(503);
    expect(linesOf(error)).toEqual([
      expect.objectContaining({
        event: "preset-read-failed",
        operation: "preset-list",
        organizationId: "unresolved",
      }),
    ]);
    expect(JSON.stringify(error.mock.calls)).not.toContain("directory down");
  });
});
