import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACME_HOST,
  SUSPENDED_HOST,
} from "../lib/server/organization/directory-for-tests";
import { serveRequestsFrom } from "../support/request-world";

/**
 * M23 W1 S3 (plan section 9, row 3): `/ro` and `/ro/configurator/configure` on a host whose organization is suspended
 * redirect to the room page, where the page itself refuses, and the visitor's cookie stays. The route reads a suspended
 * organization as a lookup failure (a design route's `503` is a redirect here, M18 W4a R12), so it asks no repository,
 * sets no cookie and clears none, even a malformed one. The same request on an active host is the positive control: the
 * repository would have found the design.
 */
const VISITOR_COOKIE_NAME = "__Host-lemnaria_visitor";
const WELL_FORMED_VALUE = "Ab0_-".repeat(8) + "xyz";
const MALFORMED_VALUE = "not-a-visitor-cookie";
const REDIRECT_STATUS = 307;

const repository = vi.hoisted(() => ({
  resumeCalls: 0,
  organizationsAsked: [] as unknown[],
}));
vi.mock("@/lib/server/repository", () => ({
  getRepository: (organization: unknown) => {
    repository.organizationsAsked.push(organization);
    return {
      resume: () => {
        repository.resumeCalls += 1;
        return Promise.resolve({ kind: "found", id: "abc" });
      },
    };
  },
}));

const ROUTES = {
  "/{l}": await import("../../src/app/[locale]/route"),
  "/{l}/configurator/configure": await import(
    "../../src/app/[locale]/configurator/configure/route"
  ),
} as const;

afterEach(() => {
  vi.restoreAllMocks();
  repository.resumeCalls = 0;
  repository.organizationsAsked.length = 0;
});

function requestCarrying(cookieValue: string): NextRequest {
  return new NextRequest("https://lemnaria.test/ro", {
    headers: { cookie: `${VISITOR_COOKIE_NAME}=${cookieValue}` },
  });
}

const params = { params: Promise.resolve({ locale: "ro" }) };

describe.each(Object.entries(ROUTES))("%s", (_name, { GET }) => {
  it("resumes the design on an active host (the control)", async () => {
    serveRequestsFrom(ACME_HOST);

    const response = await GET(requestCarrying(WELL_FORMED_VALUE), params);

    expect(response.status).toBe(REDIRECT_STATUS);
    expect(response.headers.get("location")).toBe("/ro/d/abc");
    expect(repository.resumeCalls).toBe(1);
  });

  it.each([
    ["a well-formed visitor cookie", WELL_FORMED_VALUE],
    ["a malformed visitor cookie", MALFORMED_VALUE],
  ])(
    "redirects to the room, asks no repository and leaves the cookie alone, for %s on a suspended host",
    async (_label, cookieValue) => {
      serveRequestsFrom(SUSPENDED_HOST);

      const response = await GET(requestCarrying(cookieValue), params);

      expect(response.status).toBe(REDIRECT_STATUS);
      expect(response.headers.get("location")).toBe("/ro/configurator/room");
      expect(response.headers.getSetCookie()).toEqual([]);
      expect(repository.resumeCalls).toBe(0);
      expect(repository.organizationsAsked).toEqual([]);
    },
  );
});
