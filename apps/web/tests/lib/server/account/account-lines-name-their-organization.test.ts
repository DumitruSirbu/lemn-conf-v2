import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  answerUnavailableOnFailure,
  answerUnavailableOnFailureOfRequest,
} from "@/lib/server/account/account-request";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
import { readSignedInPage } from "@/lib/server/account/signed-in-page";

import { ACME_ORGANIZATION } from "../../../support/test-organizations";

// M18 W7 D3 for the account helpers that write a line on behalf of every route or page: the `503` after a thrown failure
// names the organization the route holds, and the `503` of a host that tells no organization names "unresolved". A page
// read that fails names the organization when the host resolved it and "unresolved" when the host did not.

const resolveRequestOrganization = vi.hoisted(() => vi.fn());
const readCurrentSessionOrThrow = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock("@/lib/server/account/current-session", () => ({
  readCurrentSessionOrThrow,
}));

vi.mock("@/lib/server/organization/request-organization", async (original) => ({
  ...(await original<object>()),
  resolveRequestOrganization,
}));

let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  resolveRequestOrganization.mockReset();
  readCurrentSessionOrThrow.mockReset();
});

describe("the `503` of an account route", () => {
  it("writes the organization the route holds when its work throws", async () => {
    const response = await answerUnavailableOnFailure(
      { organization: ACME_ORGANIZATION, event: "profile" },
      () => Promise.reject(new Error("someone@example.test lost")),
    );

    expect(response.status).toBe(503);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("[account]", {
      organizationId: ACME_ORGANIZATION,
      event: "profile",
      outcome: "unavailable",
    });
    expect(JSON.stringify(error.mock.calls)).not.toContain("someone");
  });

  it("writes 'unresolved' when the resolver itself failed, and nothing else of the failure", async () => {
    resolveRequestOrganization.mockRejectedValue(
      new Error("directory at db.internal refused"),
    );

    const requested = await readRouteOrganization("login");

    expect(requested.kind).toBe("refused");
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith("[account]", {
      organizationId: "unresolved",
      event: "login",
      outcome: "unavailable",
    });
    expect(JSON.stringify(error.mock.calls)).not.toContain("db.internal");
  });
});

describe("the page gate's unavailable line", () => {
  const PAGE = { locale: "ro", capability: "design.edit.own" } as const;

  it("names the organization when the host resolved it and the session read failed", async () => {
    resolveRequestOrganization.mockResolvedValue({ id: ACME_ORGANIZATION });
    readCurrentSessionOrThrow.mockRejectedValue(new Error("db.internal down"));

    await expect(readSignedInPage(PAGE)).resolves.toEqual({
      kind: "unavailable",
    });

    expect(error).toHaveBeenCalledWith("[account]", {
      organizationId: ACME_ORGANIZATION,
      event: "session-read",
      outcome: "unavailable",
    });
  });

  it("names 'unresolved' when the host could not be resolved at all", async () => {
    resolveRequestOrganization.mockRejectedValue(new Error("db.internal down"));

    await expect(readSignedInPage(PAGE)).resolves.toEqual({
      kind: "unavailable",
    });

    expect(error).toHaveBeenCalledWith("[account]", {
      organizationId: "unresolved",
      event: "session-read",
      outcome: "unavailable",
    });
    expect(readCurrentSessionOrThrow).not.toHaveBeenCalled();
  });
});

describe("the `503` of a route that holds no organization (answerUnavailableOnFailureOfRequest)", () => {
  const FAILING_WORK = () =>
    Promise.reject(new Error("someone@example.test lost"));

  it("writes the organization the request's host names when its work throws", async () => {
    resolveRequestOrganization.mockResolvedValue({ id: ACME_ORGANIZATION });

    const response = await answerUnavailableOnFailureOfRequest(
      "staff-prices",
      FAILING_WORK,
    );

    expect(response.status).toBe(503);
    expect(error).toHaveBeenCalledExactlyOnceWith("[account]", {
      organizationId: ACME_ORGANIZATION,
      event: "staff-prices",
      outcome: "unavailable",
    });
    expect(JSON.stringify(error.mock.calls)).not.toContain("someone");
  });

  it("writes 'unresolved' when the resolution on the failure path itself throws, and still answers 503", async () => {
    resolveRequestOrganization.mockRejectedValue(new Error("db.internal down"));

    const response = await answerUnavailableOnFailureOfRequest(
      "staff-translations",
      FAILING_WORK,
    );

    expect(response.status).toBe(503);
    expect(error).toHaveBeenCalledExactlyOnceWith("[account]", {
      organizationId: "unresolved",
      event: "staff-translations",
      outcome: "unavailable",
    });
    expect(JSON.stringify(error.mock.calls)).not.toContain("db.internal");
  });

  it("resolves nothing when the work succeeds, so the route's own order of steps is unchanged", async () => {
    const answered = new Response(null, { status: 204 }) as never;

    await expect(
      answerUnavailableOnFailureOfRequest("staff-prices", () =>
        Promise.resolve(answered),
      ),
    ).resolves.toBe(answered);

    expect(resolveRequestOrganization).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("lets a framework control-flow throw through, as the other wrapper does, resolving and writing nothing", async () => {
    const redirectSignal = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/x;307;",
    });

    await expect(
      answerUnavailableOnFailureOfRequest("staff-prices", () =>
        Promise.reject(redirectSignal),
      ),
    ).rejects.toBe(redirectSignal);

    expect(resolveRequestOrganization).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
