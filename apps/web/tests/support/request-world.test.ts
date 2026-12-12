import { describe, expect, it } from "vitest";

import { getCspReportStore } from "@/lib/server/csp/csp-report-store-instance";
import { HOST_SOURCE_VARIABLE } from "./request-world-state";
import { getOrganizationDirectory } from "@/lib/server/organization/organization-directory-instance";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import {
  ACME,
  ACME_HOST,
  directoryWithoutFallback,
  LEMNARIA,
} from "../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";
import {
  cspReportTablesOfTest,
  serveRequestsFrom,
  useOrganizationDirectory,
} from "./request-world";

/**
 * The setup's shared world: what a route test relies on when it calls `resolveRequestOrganization()` or a store
 * instance with no mock of its own. Each case is also what the next case must not inherit.
 */
describe("the request world the setup provides", () => {
  it("resolves a request to Lemnaria, the fallback, when nothing is arranged", async () => {
    expect((await resolveRequestOrganization()).id).toBe(LEMNARIA.id);
    expect(process.env[HOST_SOURCE_VARIABLE]).toBeUndefined();
  });

  it("resolves the host the test serves its requests from, under the host source", async () => {
    serveRequestsFrom(ACME_HOST);

    expect((await resolveRequestOrganization()).id).toBe(ACME.id);
    expect(process.env[HOST_SOURCE_VARIABLE]).toBe("host");
  });

  it("has put the host source and the host back for the case after it", async () => {
    expect(process.env[HOST_SOURCE_VARIABLE]).toBeUndefined();
    expect((await resolveRequestOrganization()).id).toBe(LEMNARIA.id);
  });

  it("answers the directory the test names, so an unmapped host with no fallback is a 404", async () => {
    useOrganizationDirectory(directoryWithoutFallback());

    await expect(resolveRequestOrganization()).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });

  it("is the default directory again in the next case, with Lemnaria as the fallback", async () => {
    expect((await resolveRequestOrganization()).id).toBe(LEMNARIA.id);
    expect(
      (await getOrganizationDirectory().resolveHost("any.example")).kind,
    ).toBe("manufacturer");
  });
});

describe("the fake stores the setup provides", () => {
  it("is one store for each organization, and another store for another organization", () => {
    expect(getRateLimitStore(LEMNARIA_ORGANIZATION_ID)).toBe(
      getRateLimitStore(LEMNARIA_ORGANIZATION_ID),
    );
    expect(getRateLimitStore(ACME.id)).not.toBe(
      getRateLimitStore(LEMNARIA_ORGANIZATION_ID),
    );
    expect(getCspReportStore(ACME.id)).not.toBe(
      getCspReportStore(LEMNARIA_ORGANIZATION_ID),
    );
  });

  it("gives organization 2 the one CSP cursor, as the database before 0053 does, and any other organization none", () => {
    expect(cspReportTablesOfTest().lastNumberOf(LEMNARIA_ORGANIZATION_ID)).toBe(
      0,
    );
    expect(cspReportTablesOfTest().lastNumberOf(ACME.id)).toBeUndefined();
  });

  it("starts each case with no count: a hit counted in one case is not there in the next", async () => {
    const bucket = {
      key: "ab".repeat(32),
      window: {
        startsAt: new Date("2026-10-09T03:00:00Z"),
        endsAt: new Date("2026-10-09T04:00:00Z"),
      },
    };
    const store = getRateLimitStore(LEMNARIA_ORGANIZATION_ID);
    await store.recordHits([bucket]);

    expect(await store.recordHits([bucket])).toEqual([2]);
  });

  it("holds no count from the case before it", async () => {
    const bucket = {
      key: "ab".repeat(32),
      window: {
        startsAt: new Date("2026-10-09T03:00:00Z"),
        endsAt: new Date("2026-10-09T04:00:00Z"),
      },
    };

    expect(
      await getRateLimitStore(LEMNARIA_ORGANIZATION_ID).recordHits([bucket]),
    ).toEqual([1]);
  });
});
