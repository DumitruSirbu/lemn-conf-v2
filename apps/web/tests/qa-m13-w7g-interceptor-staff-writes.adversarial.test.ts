import type { NextResponse } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";

import {
  currentAccountWorld,
  type AccountWorld,
} from "./support/account-world";
import {
  seedConfirmedSession,
  seedUnconfirmedSession,
} from "./support/exemption-sessions";
import {
  A_DESIGN,
  installInterceptorWorld,
  interceptorOverTheFigure,
  requestTo,
} from "./support/page-interceptor-world";

/**
 * Wave M13-W7g removed the client's wait for a `429` of the note, status and unhide routes. The page interceptor is the
 * one shared layer in front of every route that could still give it; with its limiter refusing every read, it must hand
 * these routes back at once, uncounted, and never as a `429`, for a session of every standing.
 */

installInterceptorWorld();

let world: AccountWorld;

beforeEach(() => {
  world = currentAccountWorld();
});

const STAFF_WRITE_PATHS: readonly [string, string][] = [
  ["a note", `/api/staff/kitchens/${A_DESIGN}/notes`],
  ["a status", `/api/staff/kitchens/${A_DESIGN}/status`],
  ["an unhide", `/api/staff/kitchens/${A_DESIGN}/unhide`],
  ["a note under a locale", `/ro/api/staff/kitchens/${A_DESIGN}/notes`],
  ["a note to a kitchen named d", "/api/staff/kitchens/d/notes"],
  ["a note to a kitchen named like a step", "/api/staff/kitchens/review/notes"],
  [
    "a status to a kitchen named like a picture",
    "/api/staff/kitchens/a.png/status",
  ],
  [
    "an unhide with a trailing slash",
    `/api/staff/kitchens/${A_DESIGN}/unhide/`,
  ],
];

async function cookieOf(
  standing: "operator" | "administrator" | "unconfirmed" | "none",
): Promise<string | undefined> {
  if (standing === "none") return undefined;
  if (standing === "unconfirmed") {
    return (await seedUnconfirmedSession("operator")).cookie;
  }
  return (await seedConfirmedSession(standing)).cookie;
}

describe("the staff write routes behind a limiter that refuses every read", () => {
  it.each(
    (["operator", "administrator", "unconfirmed", "none"] as const).flatMap(
      (standing) =>
        STAFF_WRITE_PATHS.map(
          ([label, path]) => [standing, label, path] as const,
        ),
    ),
  )(
    "hands back, for a %s, %s at once: no count, no lookup, no 429",
    async (standing, _label, path) => {
      const cookie = await cookieOf(standing);
      const { proxy, recorded } = await interceptorOverTheFigure();
      world.calls.length = 0;

      const answer = proxy(
        requestTo(path, cookie === undefined ? {} : { cookie }),
      );

      expect(answer).not.toBeInstanceOf(Promise);
      expect((answer as NextResponse).status).not.toBe(429);
      expect(recorded).not.toHaveBeenCalled();
      expect(world.calls).toEqual([]);
    },
  );
});
