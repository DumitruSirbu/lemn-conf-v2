import {
  FakeOrganizationDirectory,
  OrganizationDirectoryError,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TRUSTED_HOST_SOURCE_VARIABLE } from "@/lib/server/organization/host-source";

import {
  ACME,
  ACME_HOST,
  BETA_HOST,
  LEMNARIA,
  SUSPENDED_HOST,
  directoryWithFallback,
  directoryWithoutFallback,
} from "./directory-for-tests";

// The setup answers `resolveRequestOrganization` from its own world; this file is about the real one, over `headers()`.
vi.unmock("@/lib/server/organization/request-organization");

const request = vi.hoisted(() => ({
  headers: new Headers(),
  directory: undefined as unknown,
}));

vi.mock("next/headers", () => ({ headers: () => request.headers }));
vi.mock("@/lib/server/organization/organization-directory-instance", () => ({
  getOrganizationDirectory: () => request.directory,
}));

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";

/** A route handler as every route will write it: the resolver is its first call, and a `404` thrown by it is the
 *  framework's answer. */
async function statusOfRouteHandler(): Promise<number> {
  const { resolveRequestOrganization } = await import(
    "@/lib/server/organization/request-organization"
  );
  try {
    await resolveRequestOrganization();
    return 200;
  } catch (failure) {
    if (hasDigest(failure, NOT_FOUND_DIGEST)) return 404;
    throw failure;
  }
}

function hasDigest(failure: unknown, digest: string): boolean {
  return (
    typeof failure === "object" &&
    failure !== null &&
    "digest" in failure &&
    failure.digest === digest
  );
}

describe("a route handler that calls the resolver directly (W3-5)", () => {
  beforeEach(() => {
    request.headers = new Headers({ host: "unmapped.example" });
    request.directory = directoryWithoutFallback();
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "host");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("answers 404 for an unmapped host with no fallback, with no proxy in front of it", async () => {
    expect(await statusOfRouteHandler()).toBe(404);
  });

  it("answers 404 under an absent source when there is no fallback", async () => {
    vi.unstubAllEnvs();

    expect(await statusOfRouteHandler()).toBe(404);
  });

  it("serves a mapped host", async () => {
    request.headers = new Headers({ host: ACME_HOST });

    expect(await statusOfRouteHandler()).toBe(200);
  });

  it("throws OrganizationSuspendedError, and never answers the fallback, for a mapped host whose organization is suspended", async () => {
    request.directory = directoryWithFallback();
    request.headers = new Headers({ host: SUSPENDED_HOST });
    const { resolveRequestOrganization, OrganizationSuspendedError } =
      await import("@/lib/server/organization/request-organization");

    await expect(resolveRequestOrganization()).rejects.toBeInstanceOf(
      OrganizationSuspendedError,
    );
  });

  it("does not make the suspended error an OrganizationDirectoryError, so the messages' directory fallback cannot catch it", async () => {
    const { OrganizationSuspendedError } = await import(
      "@/lib/server/organization/request-organization"
    );

    expect(new OrganizationSuspendedError()).not.toBeInstanceOf(
      OrganizationDirectoryError,
    );
  });

  it("answers 404 for a mapped host whose status is neither active nor suspended", async () => {
    request.directory = new FakeOrganizationDirectory({
      organizations: [LEMNARIA, { ...ACME, status: "archived" }],
      domains: [{ host: ACME_HOST, organizationId: ACME.id }],
    });
    request.headers = new Headers({ host: ACME_HOST });

    expect(await statusOfRouteHandler()).toBe(404);
  });

  it("keeps the organization of the Host header whatever x-forwarded-host and x-lemnaria-organization say", async () => {
    request.directory = directoryWithFallback();
    request.headers = new Headers({
      host: ACME_HOST,
      "x-forwarded-host": BETA_HOST,
      "x-lemnaria-organization": "4",
    });
    const { resolveRequestOrganization } = await import(
      "@/lib/server/organization/request-organization"
    );

    const organization = await resolveRequestOrganization();

    expect(organization.id).toBe(ACME.id);
  });

  it("throws, and does not fall back, when the source is misconfigured", async () => {
    request.directory = directoryWithFallback();
    vi.stubEnv(TRUSTED_HOST_SOURCE_VARIABLE, "");
    const { resolveRequestOrganization, HostSourceMisconfiguredError } =
      await import("@/lib/server/organization/request-organization");

    await expect(resolveRequestOrganization()).rejects.toBeInstanceOf(
      HostSourceMisconfiguredError,
    );
  });
});
