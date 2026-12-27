import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
  BETA,
  directoryWithoutFallback,
  LEMNARIA,
  SUSPENDED_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
} from "../../../support/account-world";
import {
  rateLimitStoreOf,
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
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountKitchenStoreModule(),
  ),
);

const { GET: listOwnKitchens } = await import(
  "@/app/api/account/kitchens/route"
);
const { POST: confirmEmail } = await import(
  "@/app/api/account/verify-email/route"
);

/**
 * M18 W1b, the account routes: the network's bucket is counted in the organization of the host that received the
 * request, in that organization's store alone, and a host that resolves to nothing is the framework's `404` with
 * nothing counted. The staff routes' twin is `../staff/route-organization.test.ts`.
 */
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const ORGANIZATIONS = [LEMNARIA, ACME, BETA];

const NETWORK_HEADERS = { "x-forwarded-for": "192.0.2.10" };

const ROUTES: readonly [string, () => Promise<Response>][] = [
  [
    "GET /api/account/kitchens (the read limit)",
    () =>
      listOwnKitchens(
        accountRequest("/api/account/kitchens", { headers: NETWORK_HEADERS }),
      ),
  ],
  [
    "POST /api/account/verify-email (the token block)",
    () =>
      confirmEmail(
        accountRequest("/api/account/verify-email", {
          method: "POST",
          json: {},
          headers: NETWORK_HEADERS,
        }),
      ),
  ],
];

function countersOfEveryOrganization() {
  return new Map(
    ORGANIZATIONS.map(({ id }) => [
      id,
      vi.spyOn(rateLimitStoreOf(id), "recordHits"),
    ]),
  );
}

function hasDigest(failure: unknown, digest: string): boolean {
  return (
    typeof failure === "object" &&
    failure !== null &&
    "digest" in failure &&
    failure.digest === digest
  );
}

beforeEach(() => {
  freshAccountWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(ROUTES)("%s", (_label, callRoute) => {
  it("counts the network's hit in the store of the organization whose host received it, and in no other", async () => {
    serveRequestsFrom(ACME_HOST);
    const counted = countersOfEveryOrganization();

    await callRoute();

    expect(counted.get(ACME.id)).toHaveBeenCalledTimes(1);
    expect(counted.get(BETA.id)).not.toHaveBeenCalled();
    expect(counted.get(LEMNARIA.id)).not.toHaveBeenCalled();
  });

  it("counts in the fallback organization's store when the request names no host the directory maps", async () => {
    serveRequestsFrom("unmapped.example");
    const counted = countersOfEveryOrganization();

    await callRoute();

    expect(counted.get(LEMNARIA.id)).toHaveBeenCalledTimes(1);
    expect(counted.get(ACME.id)).not.toHaveBeenCalled();
  });

  it("is the framework's 404 for an unmapped host with no fallback, with nothing counted", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("other.example");
    const counted = countersOfEveryOrganization();

    const failure: unknown = await callRoute().catch(
      (thrown: unknown) => thrown,
    );

    expect(hasDigest(failure, NOT_FOUND_DIGEST)).toBe(true);
    for (const spy of counted.values()) expect(spy).not.toHaveBeenCalled();
  });

  it("is the route's own 503 for a host whose organization is suspended, with nothing counted (M23 W1 D9)", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom(SUSPENDED_HOST);
    const counted = countersOfEveryOrganization();

    const response = await callRoute();

    expect(response.status).toBe(503);
    for (const spy of counted.values()) expect(spy).not.toHaveBeenCalled();
  });

  it.each([
    [
      "a directory that cannot be asked",
      () => {
        serveRequestsFrom(ACME_HOST);
        useOrganizationDirectory({
          resolveHost: () => Promise.reject(new Error("the directory is down")),
          listOrganizations: () => Promise.reject(new Error("not asked")),
        });
      },
    ],
    [
      "a host source that names no source",
      () => {
        serveRequestsFrom(ACME_HOST);
        vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-host-source");
      },
    ],
  ])(
    "is a 503 for %s, answered by the route, with nothing counted",
    async (_case, arrange) => {
      arrange();
      const counted = countersOfEveryOrganization();

      const response = await callRoute();

      expect(response.status).toBe(503);
      for (const spy of counted.values()) expect(spy).not.toHaveBeenCalled();
    },
  );
});
