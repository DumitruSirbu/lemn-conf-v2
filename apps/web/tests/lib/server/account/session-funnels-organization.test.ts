import {
  SESSION_TOUCH_INTERVAL_SECONDS,
  type OrganizationId,
} from "@lemnaria/persistence";
import type { Role } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
  directoryWithoutFallback,
} from "../organization/directory-for-tests";
import {
  accountRequest,
  captureConsole,
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

// The page jar is the test's own: what `cookies()` answers is the cookie a person's browser sent.
const browser = vi.hoisted(() => ({ cookie: undefined as string | undefined }));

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
const { readProfilePage } = await import("@/lib/server/account/profile-page");
const { admitStaff, admitStaffWithoutKeepAlive } = await import(
  "@/lib/server/staff/staff-admission"
);
const { mayAuthorPresets, readSessionFailingClosed } = await import(
  "@/lib/server/preset/preset-authoring-policy"
);
const { readingAccountOf, editingAccountIdOf, readRequestDesignAccess } =
  await import("@/lib/server/account/design-reader");
const { accountIdToOwnNewDesign } = await import(
  "@/lib/server/account/design-owner"
);

/**
 * M18 W4b-12 (F-4), the session funnels (PD-2): a session cookie issued on A's host is anonymous on B's host, at the
 * signed-in page gate, at staff admission, at the preset policy's session read and at the design readers. The funnels
 * resolve the organization themselves (ADR 0197 decision 6), so no test hands one in: it comes from the request's host
 * through the fakes, with `TRUSTED_HOST_SOURCE=host`. The world holds A and B on one fake database and no other
 * organization, so a funnel that fell back to the fallback organization would throw at the getter instead of passing.
 * Each arm has its positive control on A's host.
 */
const ORGANIZATIONS: readonly OrganizationId[] = [ACME.id, BETA.id];
const UNMAPPED_HOST = "unmapped.example";
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const MILLISECONDS_PER_SECOND = 1_000;
const BEYOND_THE_TOUCH_INTERVAL_MS =
  (SESSION_TOUCH_INTERVAL_SECONDS + 1) * MILLISECONDS_PER_SECOND;
const CLIENT_ADDRESS = "client-of-a@example.test";
const STAFF_ADDRESS = "staff-of-a@example.test";
const STAFF_PATH = "/api/staff/kitchens";

let world: OrganizationAwareAccountWorld;

beforeEach(() => {
  world = freshOrganizationAwareAccountWorld(ORGANIZATIONS);
  browser.cookie = undefined;
  captureConsole();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** The app's clock and the world's database clock are one (`Date.now()`), so the touch interval passes for both. */
function passTheTouchInterval(): void {
  vi.setSystemTime(Date.now() + BEYOND_THE_TOUCH_INTERVAL_MS);
}

/** A verified account of A holding `role`, with a live session, and the world's record of who was asked cleared. */
async function sessionOfAWithRole(
  role: Role,
  email: string,
): Promise<OrganizationSignedInAccount> {
  const session = await seedSignedInAccountOf(ACME.id, email);
  world.storesOf(ACME.id).accounts.setRoleOf(session.accountId, role);
  world.asked.sessions.length = 0;
  world.asked.accounts.length = 0;
  return session;
}

function askedSessionOrganizations(): Set<OrganizationId> {
  return new Set(world.asked.sessions);
}

function hostOfUnmappedWithNoFallback(): void {
  useOrganizationDirectory(directoryWithoutFallback());
  serveRequestsFrom(UNMAPPED_HOST);
}

function hostWithMisconfiguredSource(): void {
  serveRequestsFrom(ACME_HOST);
  vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "");
}

function hostWhoseDirectoryRejects(): void {
  serveRequestsFrom(ACME_HOST);
  useOrganizationDirectory({
    resolveHost: () => Promise.reject(new Error("directory down")),
    listOrganizations: () => Promise.reject(new Error("directory down")),
  });
}

/** The arms where the organization cannot be told for a reason other than an unmapped host (which is a 404). */
const UNAVAILABLE_HOSTS = [
  ["a host source that names no source", hostWithMisconfiguredSource],
  ["a directory that rejects", hostWhoseDirectoryRejects],
] as const;

/** What a gate came to, told by the framework's digest when it threw: a redirect's address, or `404`. */
async function digestOrKind(
  gate: () => Promise<{ readonly kind: string }>,
): Promise<string> {
  try {
    return (await gate()).kind;
  } catch (thrown) {
    const digest = (thrown as { digest?: unknown } | null)?.digest;
    if (typeof digest !== "string") throw thrown;
    return digest;
  }
}

describe("readSignedInPage, the page gate", () => {
  const gate = () =>
    readSignedInPage({ locale: "ro", capability: "account.manage.own" });

  it("opens for the cookie on A's host, under the organization it resolved", async () => {
    const session = await sessionOfAWithRole("client", CLIENT_ADDRESS);
    browser.cookie = session.cookie;
    serveRequestsFrom(ACME_HOST);

    const read = await gate();

    expect(read).toMatchObject({
      kind: "signed-in",
      organization: ACME.id,
      session: { accountId: session.accountId, email: CLIENT_ADDRESS },
    });
    expect(askedSessionOrganizations()).toEqual(new Set([ACME.id]));
  });

  it("sends A's cookie on B's host to the login page as a session that is no longer live", async () => {
    const session = await sessionOfAWithRole("client", CLIENT_ADDRESS);
    browser.cookie = session.cookie;
    serveRequestsFrom(BETA_HOST);

    const outcome = await digestOrKind(gate);

    expect(outcome).toContain("/ro/account/login?reason=session-expired");
    expect(askedSessionOrganizations()).toEqual(new Set([BETA.id]));
  });

  it("sends a visitor with no cookie on B's host to the plain login page", async () => {
    serveRequestsFrom(BETA_HOST);

    const outcome = await digestOrKind(gate);

    expect(outcome).toContain("/ro/account/login;");
    expect(outcome).not.toContain("reason=");
  });

  it("answers 404 for a host that maps to nothing, with a cookie, and asks no store", async () => {
    const session = await sessionOfAWithRole("client", CLIENT_ADDRESS);
    browser.cookie = session.cookie;
    hostOfUnmappedWithNoFallback();

    expect(await digestOrKind(gate)).toBe(NOT_FOUND_DIGEST);
    expect(world.asked.sessions).toEqual([]);
  });

  it.each(UNAVAILABLE_HOSTS)(
    "draws the notice and sends no one to sign in for %s, asking no store",
    async (_name, arrange) => {
      const session = await sessionOfAWithRole("client", CLIENT_ADDRESS);
      browser.cookie = session.cookie;
      arrange();

      expect(await gate()).toEqual({ kind: "unavailable" });
      expect(world.asked.sessions).toEqual([]);
    },
  );
});

describe("readProfilePage, the profile read under the gate's organization", () => {
  it("reads A's account in A's partition and nowhere else", async () => {
    const session = await sessionOfAWithRole("client", CLIENT_ADDRESS);
    browser.cookie = session.cookie;
    serveRequestsFrom(ACME_HOST);

    const read = await readProfilePage("ro");

    expect(read).toMatchObject({ kind: "signed-in", email: CLIENT_ADDRESS });
    expect(new Set(world.asked.accounts)).toEqual(new Set([ACME.id]));
  });

  it("sends A's cookie on B's host to the login page, and reads no profile", async () => {
    const session = await sessionOfAWithRole("client", CLIENT_ADDRESS);
    browser.cookie = session.cookie;
    serveRequestsFrom(BETA_HOST);

    const outcome = await digestOrKind(() => readProfilePage("ro"));

    expect(outcome).toContain("/ro/account/login?reason=session-expired");
    expect(world.asked.accounts).toEqual([]);
  });
});

describe("staff admission", () => {
  const admissions = [
    ["admitStaff", admitStaff],
    ["admitStaffWithoutKeepAlive", admitStaffWithoutKeepAlive],
  ] as const;

  function admit(
    admission: typeof admitStaff,
    host: string,
    cookie: string | undefined,
  ) {
    serveRequestsFrom(host);
    const { cookies } = accountRequest(STAFF_PATH, {
      ...(cookie === undefined ? {} : { cookie }),
    });
    return admission({
      cookies,
      event: "staff-kitchens",
      capability: "design.read.any",
    });
  }

  async function lastSeenInA(session: OrganizationSignedInAccount) {
    const found = await world.storesOf(ACME.id).sessions.findLive({
      tokenHash: session.tokenHash,
      idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
    });
    if (found.kind !== "live") throw new Error("The session is not live");
    return found.lastSeenAt.getTime();
  }

  describe.each(admissions)("%s", (_name, admission) => {
    it("admits A's staff session on A's host, under A", async () => {
      const session = await sessionOfAWithRole("operator", STAFF_ADDRESS);

      const answer = await admit(admission, ACME_HOST, session.cookie);

      expect(answer.kind).toBe("admitted");
      expect(askedSessionOrganizations()).toEqual(new Set([ACME.id]));
    });

    it("refuses A's staff session on B's host with 401, not 403: it is no live session there", async () => {
      const session = await sessionOfAWithRole("operator", STAFF_ADDRESS);

      const answer = await admit(admission, BETA_HOST, session.cookie);

      expect(answer.kind).toBe("refused");
      if (answer.kind !== "refused") return;
      expect(answer.response.status).toBe(401);
      expect(askedSessionOrganizations()).toEqual(new Set([BETA.id]));
    });

    it("answers A's staff cookie on B's host as it answers no cookie there", async () => {
      const session = await sessionOfAWithRole("operator", STAFF_ADDRESS);

      const foreign = await admit(admission, BETA_HOST, session.cookie);
      const none = await admit(admission, BETA_HOST, undefined);

      expect([foreign.kind, statusOf(foreign)]).toEqual([
        none.kind,
        statusOf(none),
      ]);
    });

    it("lets the framework's 404 through for a host that maps to nothing, asking no store", async () => {
      const session = await sessionOfAWithRole("operator", STAFF_ADDRESS);
      hostOfUnmappedWithNoFallback();

      const thrown = await admit(admission, UNMAPPED_HOST, session.cookie).then(
        () => undefined,
        (failure: unknown) => failure,
      );

      expect((thrown as { digest?: unknown }).digest).toBe(NOT_FOUND_DIGEST);
      expect(world.asked.sessions).toEqual([]);
    });

    it.each(UNAVAILABLE_HOSTS)(
      "refuses with the route's 503 for %s, asking no store",
      async (_arm, arrange) => {
        const session = await sessionOfAWithRole("operator", STAFF_ADDRESS);
        arrange();
        const { cookies } = accountRequest(STAFF_PATH, {
          cookie: session.cookie,
        });

        const answer = await admission({
          cookies,
          event: "staff-kitchens",
          capability: "design.read.any",
        });

        expect(statusOf(answer)).toBe(503);
        expect(world.asked.sessions).toEqual([]);
      },
    );
  });

  it("marks A's session seen on A's host and not from B's host", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const session = await sessionOfAWithRole("operator", STAFF_ADDRESS);
    const issuedAt = await lastSeenInA(session);
    passTheTouchInterval();

    await admit(admitStaff, BETA_HOST, session.cookie);
    const afterBeta = await lastSeenInA(session);
    await admit(admitStaff, ACME_HOST, session.cookie);
    const afterAcme = await lastSeenInA(session);

    expect(afterBeta).toBe(issuedAt);
    expect(afterAcme).toBeGreaterThan(issuedAt);
  });

  it("never marks the session seen when the admission is without keep-alive", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const session = await sessionOfAWithRole("operator", STAFF_ADDRESS);
    const issuedAt = await lastSeenInA(session);
    passTheTouchInterval();

    await admit(admitStaffWithoutKeepAlive, ACME_HOST, session.cookie);

    expect(await lastSeenInA(session)).toBe(issuedAt);
  });

  function statusOf(answer: Awaited<ReturnType<typeof admitStaff>>) {
    return answer.kind === "refused" ? answer.response.status : undefined;
  }
});

describe("the preset policy's session read", () => {
  function presetRequest(cookie: string | undefined) {
    return accountRequest("/api/designs/x/preset", {
      method: "POST",
      ...(cookie === undefined ? {} : { cookie }),
    });
  }

  it("reads A's administrator as signed in on A's host and lets it author presets", async () => {
    const session = await sessionOfAWithRole("administrator", STAFF_ADDRESS);
    serveRequestsFrom(ACME_HOST);

    const read = await readSessionFailingClosed(presetRequest(session.cookie));

    expect(read.kind).toBe("signed-in");
    expect(await mayAuthorPresets(presetRequest(session.cookie))).toBe(true);
    expect(askedSessionOrganizations()).toEqual(new Set([ACME.id]));
  });

  it("reads A's administrator as anonymous on B's host, which may not author presets", async () => {
    const session = await sessionOfAWithRole("administrator", STAFF_ADDRESS);
    serveRequestsFrom(BETA_HOST);

    const read = await readSessionFailingClosed(presetRequest(session.cookie));

    expect(read).toEqual({ kind: "anonymous" });
    expect(await mayAuthorPresets(presetRequest(session.cookie))).toBe(false);
    expect(askedSessionOrganizations()).toEqual(new Set([BETA.id]));
  });

  it("lets the framework's 404 through for a host that maps to nothing", async () => {
    const session = await sessionOfAWithRole("administrator", STAFF_ADDRESS);
    hostOfUnmappedWithNoFallback();

    const thrown = await readSessionFailingClosed(
      presetRequest(session.cookie),
    ).then(
      () => undefined,
      (failure: unknown) => failure,
    );

    expect((thrown as { digest?: unknown }).digest).toBe(NOT_FOUND_DIGEST);
    expect(world.asked.sessions).toEqual([]);
  });

  it.each(UNAVAILABLE_HOSTS)(
    "fails closed to anonymous for %s, asking no store",
    async (_arm, arrange) => {
      const session = await sessionOfAWithRole("administrator", STAFF_ADDRESS);
      arrange();

      const read = await readSessionFailingClosed(
        presetRequest(session.cookie),
      );

      expect(read).toEqual({ kind: "anonymous" });
      expect(world.asked.sessions).toEqual([]);
    },
  );
});

describe("the design readers, which take the organization their caller resolved", () => {
  async function clientOfA() {
    const session = await sessionOfAWithRole("client", CLIENT_ADDRESS);
    const { cookies } = accountRequest("/api/designs/x", {
      cookie: session.cookie,
    });
    return { session, cookies };
  }

  it("read A's client as an account that may edit, under A", async () => {
    const { session, cookies } = await clientOfA();

    expect(await readingAccountOf(ACME.id, cookies)).toEqual({
      accountId: session.accountId,
      mayEdit: true,
    });
    expect(await editingAccountIdOf(ACME.id, cookies)).toBe(session.accountId);
    expect(await accountIdToOwnNewDesign(ACME.id, cookies)).toBe(
      session.accountId,
    );
    expect((await readRequestDesignAccess(ACME.id, cookies)).accessor).toEqual({
      accountId: session.accountId,
    });
    expect(askedSessionOrganizations()).toEqual(new Set([ACME.id]));
  });

  it("read A's client as nobody under B", async () => {
    const { cookies } = await clientOfA();

    expect(await readingAccountOf(BETA.id, cookies)).toBeUndefined();
    expect(await editingAccountIdOf(BETA.id, cookies)).toBeUndefined();
    expect(await accountIdToOwnNewDesign(BETA.id, cookies)).toBeUndefined();
    expect(await readRequestDesignAccess(BETA.id, cookies)).toEqual({
      accessor: undefined,
      accountMayEdit: false,
    });
    expect(askedSessionOrganizations()).toEqual(new Set([BETA.id]));
  });
});
