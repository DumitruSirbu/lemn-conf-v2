import type { NextResponse } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LIMIT_EXEMPTION_DEADLINE_MS } from "@/lib/server/rate-limit/limit-exemption";
import {
  CONTENT_SECURITY_POLICY_MODE,
  cspResponseHeaderName,
} from "@/lib/security-headers";

import {
  currentAccountWorld,
  type AccountWorld,
} from "./support/account-world";
import {
  EXEMPTION_LOOKUP,
  exemptionLookupCount,
  makeTheExemptionLookupNeverAnswer,
  seedConfirmedSession,
} from "./support/exemption-sessions";
import { LEMNARIA_ORGANIZATION_ID } from "./support/lemnaria-organization";
import {
  A_DESIGN_PAGE,
  freshInterceptor,
  installInterceptorWorld,
  interceptorOverTheFigure,
  requestTo,
} from "./support/page-interceptor-world";

/**
 * The page-read interceptor and the exemption (ADR 0187 decision 4). The interceptor asks for the exemption
 * only for a page the limiter refuses, reads the session through the non-throwing lookup, and keeps the `429` on any
 * failure: the catch-all that serves a page whose limiter fails (`proxy-page-read.test.ts`) must never see it. The
 * limiter's counter is faked to answer "past the figure"; the session lookup, the capability table and the
 * interceptor are the real ones. Who is and is not exempt, over every cookie and origin, is
 * `proxy-page-read-exemption.adversarial.test.ts`.
 */

const LIVE_POLICY_HEADER = cspResponseHeaderName(CONTENT_SECURITY_POLICY_MODE);
const EXEMPTION_LOAD_FAILURE_EVENT = "page-read-exemption-unavailable";
const EXEMPTION_LOG_LABEL = "[page-limit-exemption]";

const PAGES: readonly [string, string][] = [
  ["a design's page", A_DESIGN_PAGE],
  ["a locale's root", "/ru"],
  ["a share's view", "/ro/s/abcdefghijkl"],
];

installInterceptorWorld();

let world: AccountWorld;

beforeEach(() => {
  world = currentAccountWorld();
});

function isExemptionLoadLine(fields: unknown): boolean {
  return (
    typeof fields === "object" &&
    fields !== null &&
    "event" in fields &&
    fields.event === EXEMPTION_LOAD_FAILURE_EVENT
  );
}

describe("an exempt session is served a page the limiter refuses", () => {
  it.each(
    (["operator", "administrator"] as const).flatMap((role) =>
      PAGES.map(([label, path]) => [role, label, path] as const),
    ),
  )(
    "serves a %s %s, having counted the hit and asked once",
    async (role, _label, path) => {
      const { cookie } = await seedConfirmedSession(role);
      const { proxy, recorded } = await interceptorOverTheFigure();
      world.calls.length = 0;

      const answer = await proxy(requestTo(path, { cookie }));

      expect(answer.status).toBe(200);
      expect(answer.headers.get(LIVE_POLICY_HEADER)).toContain("'nonce-");
      expect(answer.headers.get("retry-after")).toBeNull();
      expect(recorded).toHaveBeenCalledTimes(1);
      expect(exemptionLookupCount()).toBe(1);
    },
  );

  it("is not made exempt by anything a request says", async () => {
    const { proxy } = await interceptorOverTheFigure();

    const answer = await proxy(
      requestTo(`${A_DESIGN_PAGE}?exempt=1&role=administrator`, {
        headers: {
          "x-rate-limit-exempt": "true",
          "x-lemnaria-role": "administrator",
          "x-capabilities": "rate-limit.exempt",
        },
      }),
    );

    expect(answer.status).toBe(429);
  });
});

describe("any failure of the exemption keeps the 429", () => {
  it("keeps it when the lookup never answers, once its deadline has passed and not before", async () => {
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy } = await interceptorOverTheFigure();
    // The first refusal loads the exemption's chain, which is not done under a faked clock.
    await proxy(requestTo(A_DESIGN_PAGE, { cookie }));
    makeTheExemptionLookupNeverAnswer();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let status: number | undefined;
    const pending = (
      proxy(requestTo(A_DESIGN_PAGE, { cookie })) as Promise<NextResponse>
    ).then((response) => {
      status = response.status;
    });

    await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS - 1);
    expect(status).toBeUndefined();
    await vi.advanceTimersByTimeAsync(LIMIT_EXEMPTION_DEADLINE_MS);
    await pending;

    expect(status).toBe(429);
  });

  it("keeps it when the exemption cannot be loaded, with one line and the error's name only", async () => {
    vi.doMock("@/lib/server/rate-limit/limit-exemption", () => {
      throw new TypeError("LOAD-MARKER-5521 /private/path/to/chain");
    });
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy } = await interceptorOverTheFigure();

    for (let read = 0; read < 3; read += 1) {
      const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));
      expect(answer.status).toBe(429);
    }

    const lines = vi
      .mocked(console.warn)
      .mock.calls.filter(([, fields]) => isExemptionLoadLine(fields));
    expect(lines).toEqual([
      [
        EXEMPTION_LOG_LABEL,
        {
          event: EXEMPTION_LOAD_FAILURE_EVENT,
          organizationId: LEMNARIA_ORGANIZATION_ID,
          errorName: expect.stringMatching(/Error$/) as string,
        },
      ],
    ]);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toMatch(
      /MARKER|private/,
    );
  });

  it("keeps it when the cross-site check cannot be loaded, and reads no session", async () => {
    vi.doMock("@/lib/server/cross-site-request", () => {
      throw new TypeError("LOAD-MARKER-5522");
    });
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy } = await interceptorOverTheFigure();

    const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(answer.status).toBe(429);
    expect(world.calls).not.toContain(EXEMPTION_LOOKUP);
  });

  it("still serves the page, as before, when the limiter itself cannot judge, and asks nobody", async () => {
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy, recorded } = await freshInterceptor();
    recorded.mockRejectedValue(new Error("down"));
    world.calls.length = 0;

    const answer = await proxy(requestTo(A_DESIGN_PAGE, { cookie }));

    expect(answer.status).toBe(200);
    expect(world.calls).toEqual([]);
  });
});
