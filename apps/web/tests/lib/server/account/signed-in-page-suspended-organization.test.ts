import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { OrganizationSuspendedError } from "@/lib/server/organization/request-organization";

import {
  ACME,
  ACME_HOST,
  SUSPENDED,
  SUSPENDED_HOST,
} from "../organization/directory-for-tests";
import {
  captureConsole,
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import { serveRequestsFrom } from "../../../support/request-world";

// The page jar is the test's own: what `cookies()` answers is the cookie a person's browser sent.
const browser = vi.hoisted(() => ({
  cookie: undefined as string | undefined,
}));

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve(jarOf(browser.cookie)),
}));
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);

function jarOf(cookie: string | undefined) {
  return {
    get: (name: string) => {
      const [carriedName, value] = (cookie ?? "").split("=");
      return carriedName === name && value !== undefined
        ? { name, value }
        : undefined;
    },
  };
}

const { readSignedInPage } = await import(
  "@/lib/server/account/signed-in-page"
);

/**
 * M23 W1 S3 (plan section 9, row 3 of S3): a signed-in page on a host whose organization is suspended, with a valid
 * session of that organization, throws `OrganizationSuspendedError`. It draws no "unavailable" screen (that read is for a
 * session store that cannot be read), sends no one to login (a redirect would tell a signed-in person their session
 * ended), reads no session and writes no line. The proxy answers `503` first; this is the check behind it.
 */
const ORGANIZATIONS: readonly OrganizationId[] = [ACME.id, SUSPENDED.id];
const CLIENT_ADDRESS = "client-of-the-suspended-shop@example.test";

let world: OrganizationAwareAccountWorld;
let captured: ReturnType<typeof captureConsole>;

beforeEach(() => {
  world = freshOrganizationAwareAccountWorld(ORGANIZATIONS);
  browser.cookie = undefined;
  captured = captureConsole();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const gate = () =>
  readSignedInPage({ locale: "ro", capability: "account.manage.own" });

describe("readSignedInPage on a host whose organization is suspended", () => {
  it("has a session that is live in the suspended organization's own store, so the refusal below is not an unreadable cookie", async () => {
    const session = await seedSignedInAccountOf(SUSPENDED.id, CLIENT_ADDRESS);

    const lookup = await world.storesOf(SUSPENDED.id).sessions.findLive({
      tokenHash: session.tokenHash,
      idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
    });

    expect(lookup.kind).toBe("live");
  });

  it("throws OrganizationSuspendedError, with no unavailable screen and no redirect to login", async () => {
    const session = await seedSignedInAccountOf(SUSPENDED.id, CLIENT_ADDRESS);
    browser.cookie = session.cookie;
    serveRequestsFrom(SUSPENDED_HOST);

    const outcome: unknown = await gate().catch((thrown: unknown) => thrown);

    expect(outcome).toBeInstanceOf(OrganizationSuspendedError);
    expect(outcome).not.toHaveProperty("digest");
  });

  it("reads no session and writes no line, because nothing failed", async () => {
    const session = await seedSignedInAccountOf(SUSPENDED.id, CLIENT_ADDRESS);
    browser.cookie = session.cookie;
    world.asked.sessions.length = 0;
    serveRequestsFrom(SUSPENDED_HOST);

    await gate().catch(() => undefined);

    expect(world.asked.sessions).toEqual([]);
    expect(captured.accountLines()).toEqual([]);
  });

  it("opens the same page for the same kind of session on an active host (the control)", async () => {
    const session = await seedSignedInAccountOf(ACME.id, CLIENT_ADDRESS);
    browser.cookie = session.cookie;
    serveRequestsFrom(ACME_HOST);

    const read = await gate();

    expect(read).toMatchObject({ kind: "signed-in", organization: ACME.id });
  });
});
