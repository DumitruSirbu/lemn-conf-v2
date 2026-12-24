import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  captureConsole,
  currentAccountWorld,
  freshAccountWorld,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
} from "../../../support/account-world";
import { serveRequestsFrom } from "../../../support/request-world";
import { requestWorldApi } from "../../../support/request-world-state";

/**
 * M18 W4a, A-18 for the claim family (S4b): every route that counts or takes a browser's designs asks the claim port of
 * the organization its own resolver returned. Each route is served on two hosts, so a port made for one fixed
 * organization (or the fallback's) would be seen on the other host. The sign-in and confirm-email counts are the
 * cross-family call sites: they pass the organization their route resolved.
 */
const claimPort = vi.hoisted(() => ({
  organizationsAsked: [] as unknown[],
}));

vi.mock("@/lib/server/account/design-claim-instance", () => ({
  getDesignClaimRepository: (organization: unknown) => {
    claimPort.organizationsAsked.push(organization);
    return {
      countClaimable: () => Promise.resolve(0),
      claimVisitorDesigns: () => Promise.resolve([]),
    };
  },
}));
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

const { GET: countClaimable, POST: claim } = await import(
  "@/app/api/account/claim/route"
);
const { POST: signIn } = await import("@/app/api/account/login/route");
const { POST: confirmEmail } = await import(
  "@/app/api/account/verify-email/route"
);
const { mintEmailToken } = await import("@/lib/server/account/email-token");

const VISITOR_COOKIE = `__Host-lemnaria_visitor=${"a".repeat(43)}`;
const NETWORK = { "x-forwarded-for": "192.0.2.10" };
const ADDRESS = "ana@example.test";
const HOSTS = [
  [ACME_HOST, ACME.id],
  [BETA_HOST, BETA.id],
] as const;

type Send = () => Promise<Response>;

const ROUTES: readonly [string, Send][] = [
  [
    "GET the claimable count",
    async () => {
      const session = await signedInSession();
      return countClaimable(
        accountRequest("/api/account/claim", {
          cookie: `${session}; ${VISITOR_COOKIE}`,
          headers: NETWORK,
        }),
      );
    },
  ],
  [
    "POST the claim",
    async () => {
      const session = await signedInSession();
      return claim(
        accountRequest("/api/account/claim", {
          method: "POST",
          cookie: `${session}; ${VISITOR_COOKIE}`,
          headers: NETWORK,
        }),
      );
    },
  ],
  [
    "POST the sign-in",
    async () => {
      await seedVerifiedAccount({ email: ADDRESS });
      return signIn(
        accountRequest("/api/account/login", {
          method: "POST",
          json: { email: ADDRESS, password: "correct horse battery staple" },
          cookie: VISITOR_COOKIE,
          headers: NETWORK,
        }),
      );
    },
  ],
  [
    "POST the email confirmation",
    async () => {
      const account = await seedUnverifiedAccount(ADDRESS);
      const token = mintEmailToken();
      await currentAccountWorld().accounts.issueToken({
        accountId: account.id,
        purpose: "verify-email",
        tokenHash: token.hash,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      });
      return confirmEmail(
        accountRequest("/api/account/verify-email", {
          method: "POST",
          json: { token: token.value, password: account.password },
          cookie: VISITOR_COOKIE,
          headers: NETWORK,
        }),
      );
    },
  ],
];

async function signedInSession(): Promise<string> {
  const account = await seedVerifiedAccount({ email: ADDRESS });
  return (await seedSession(account)).cookie;
}

beforeEach(() => {
  freshAccountWorld();
  captureConsole();
  claimPort.organizationsAsked.length = 0;
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(HOSTS)("served on %s", (host, organization) => {
  it.each(ROUTES)(
    "%s: asks the claim port of the host's organization, and resolves the request once",
    async (_label, send) => {
      serveRequestsFrom(host);
      const resolutions = vi.spyOn(requestWorldApi(), "currentRequestHeaders");

      const answer = await send();

      expect(answer.status).toBe(200);
      expect(claimPort.organizationsAsked).toEqual([organization]);
      expect(resolutions).toHaveBeenCalledTimes(1);
    },
  );
});
