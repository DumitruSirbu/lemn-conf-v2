import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACME,
  ACME_HOST,
  SUSPENDED_HOST,
} from "../lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
} from "../support/organization-settings-world";
import { serveRequestsFrom } from "../support/request-world";

/**
 * A mutation hole of the W2 S4 sweep: the resume handler's language backstop moved ahead of the host check, reading the
 * settings of an organization the host check had not yet found, left every test green. A suspended organization
 * has no organization to serve, so nothing to read settings of, and the room redirect it gets must not cost
 * a settings read, a store, or a line in the log for a reading that was never asked for.
 */
const VISITOR_COOKIE_NAME = "__Host-lemnaria_visitor";
const WELL_FORMED_VALUE = "Ab0_-".repeat(8) + "xyz";
const REDIRECT_STATUS = 307;

vi.mock("@/lib/server/repository", () => ({
  getRepository: () => ({
    resume: () => Promise.resolve({ kind: "found", id: "abc" }),
  }),
}));

const ROUTES = {
  "/{l}": await import("../../src/app/[locale]/route"),
  "/{l}/configurator/configure": await import(
    "../../src/app/[locale]/configurator/configure/route"
  ),
} as const;

afterEach(() => {
  vi.restoreAllMocks();
});

const CONSOLE_METHODS = ["error", "warn", "info", "log", "debug"] as const;

function requestCarryingACookie(): NextRequest {
  return new NextRequest("https://lemnaria.test/ro", {
    headers: { cookie: `${VISITOR_COOKIE_NAME}=${WELL_FORMED_VALUE}` },
  });
}

const params = { params: Promise.resolve({ locale: "ro" }) };

describe.each(Object.entries(ROUTES))(
  "%s on a suspended host",
  (_name, { GET }) => {
    it("redirects to the room and reads no settings, for a suspended host", async () => {
      const lines = CONSOLE_METHODS.map((method) =>
        vi.spyOn(console, method).mockImplementation(() => undefined),
      );
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve({ ...LEMNARIA_SETTINGS }),
      );
      seedSettings(ACME.id, { ...LEMNARIA_SETTINGS });
      serveRequestsFrom(SUSPENDED_HOST);

      const response = await GET(requestCarryingACookie(), params);

      expect(response.status).toBe(REDIRECT_STATUS);
      expect(response.headers.get("location")).toBe("/ro/configurator/room");
      expect(store.reads()).toBe(0);
      expect(lines.map((line) => line.mock.calls.length)).toEqual(
        CONSOLE_METHODS.map(() => 0),
      );
    });

    it("reads the settings once on a host that serves an organization (the control)", async () => {
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve({ ...LEMNARIA_SETTINGS }),
      );
      serveRequestsFrom(ACME_HOST);

      const response = await GET(requestCarryingACookie(), params);

      expect(response.status).toBe(REDIRECT_STATUS);
      expect(response.headers.get("location")).toBe("/ro/d/abc");
      expect(store.reads()).toBe(1);
    });
  },
);
