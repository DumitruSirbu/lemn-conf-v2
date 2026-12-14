import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerUnavailableOnFailure } from "@/lib/server/account/account-request";
import { readRouteOrganization } from "@/lib/server/account/route-organization";

import { ACME_ORGANIZATION } from "../../../support/test-organizations";

// M18 W7 D3 for the two account helpers that write a line on behalf of every route: the `503` after a thrown failure
// names the organization the route holds, and the `503` of a host that tells no organization names "unresolved".

const resolveRequestOrganization = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server/organization/request-organization", () => ({
  resolveRequestOrganization,
}));

let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  resolveRequestOrganization.mockReset();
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
