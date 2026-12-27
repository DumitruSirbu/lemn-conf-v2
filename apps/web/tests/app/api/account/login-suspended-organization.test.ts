import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SESSION_COOKIE_NAME } from "@/lib/server/account/session-cookie";

import {
  ACME_HOST,
  SUSPENDED_HOST,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  DEFAULT_PASSWORD,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  hashingLedger,
  jsonOf,
  seedVerifiedAccount,
  setCookieLinesOf,
  type AccountWorld,
} from "../../../support/account-world";
import { worldState } from "../../../support/request-world-state";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/turnstile-verification", () =>
  import("../../../support/account-world").then((world) =>
    world.turnstileModule(),
  ),
);
vi.mock("@/lib/server/account/password-hash", async (original) => {
  const world = await import("../../../support/account-world");
  return world.passwordHashModule(
    await original<typeof import("@/lib/server/account/password-hash")>(),
  );
});

const { POST: signIn } = await import("@/app/api/account/login/route");

/**
 * M23 W1 S3 (plan section 9, row 1): a sign-in on a host whose organization is suspended is `503`, with no session
 * made, no cookie set, no password hashed, no limiter hit, no store reached and no line written. The account and its
 * password are right, and the one fake store is shared by every host, so a route that did not refuse by itself would
 * sign this person in: the same request on an active host is the positive control.
 */
const ADDRESS = "client.of.a.suspended.shop@example.test";

let world: AccountWorld;
let captured: ReturnType<typeof captureConsole>;

beforeEach(async () => {
  world = freshAccountWorld();
  captured = captureConsole();
  useOrganizationDirectory(directoryWithFallback());
  await seedVerifiedAccount({ email: ADDRESS });
  world.calls.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function signInOn(host: string): Promise<Response> {
  serveRequestsFrom(host);
  return signIn(
    accountRequest("/api/account/login", {
      method: "POST",
      json: { email: ADDRESS, password: DEFAULT_PASSWORD },
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
  );
}

function hitsCounted(): number {
  return worldState().rateLimitTables?.windowsByIdentity.size ?? 0;
}

function sessionCookieLinesOf(answer: Response): string[] {
  return setCookieLinesOf(answer).filter((line) =>
    line.startsWith(`${SESSION_COOKIE_NAME}=`),
  );
}

describe("POST /api/account/login on an active host (the control)", () => {
  it("signs the person in: a session cookie, a session, a counted hit and a hashed password", async () => {
    const answer = await signInOn(ACME_HOST);

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toMatchObject({ status: "signed-in" });
    expect(sessionCookieLinesOf(answer)).toHaveLength(1);
    expect(world.calls).toContain("sessions.create");
    expect(hitsCounted()).toBeGreaterThan(0);
    expect(hashingLedger.checks).toBeGreaterThan(0);
  });
});

describe("POST /api/account/login on a host whose organization is suspended", () => {
  it("is a 503 that makes no session and sets no cookie", async () => {
    const answer = await signInOn(SUSPENDED_HOST);

    expect(answer.status).toBe(503);
    expect(sessionCookieLinesOf(answer)).toEqual([]);
    expect(world.calls).toEqual([]);
  });

  it("counts no limiter hit, hashes no password and sends no mail", async () => {
    await signInOn(SUSPENDED_HOST);

    expect(hitsCounted()).toBe(0);
    expect(hashingLedger.checks).toBe(0);
    expect(world.mail.sent).toEqual([]);
  });

  it("writes no account line, because nothing failed and no organization is told", async () => {
    await signInOn(SUSPENDED_HOST);

    expect(captured.accountLines()).toEqual([]);
  });
});
