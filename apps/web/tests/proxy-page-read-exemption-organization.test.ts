import type { OrganizationId } from "@lemnaria/persistence";
import { describe, expect, it, vi } from "vitest";

import { READS_PER_BLOCK_FIGURE } from "@/lib/server/rate-limit/limit-policy";

import { ACME, ACME_HOST } from "./lib/server/organization/directory-for-tests";
import { currentAccountWorld } from "./support/account-world";
import { seedConfirmedSession } from "./support/exemption-sessions";
import {
  A_DESIGN_PAGE,
  freshInterceptor,
  installInterceptorWorld,
  requestTo,
} from "./support/page-interceptor-world";

/**
 * M18 W4b-13 on the page interceptor: the exemption it asks for a refused page read looks the session up under the
 * organization of the host that received the read, the one whose counter refused it, and under no other.
 */
installInterceptorWorld();

describe("the page interceptor's exemption lookup", () => {
  it("asks the session store of the organization whose counter refused the read", async () => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
    const { cookie } = await seedConfirmedSession("operator");
    const { proxy } = await freshInterceptor();
    const { getRateLimitStore } = await import(
      "@/lib/server/rate-limit/rate-limit-store-instance"
    );
    vi.spyOn(getRateLimitStore(ACME.id), "recordHits").mockResolvedValue([
      READS_PER_BLOCK_FIGURE + 1,
    ]);
    const asked: OrganizationId[] = [];
    vi.doMock("@/lib/server/account/session-store-instance", () => ({
      getSessionStore: (organization: OrganizationId) => {
        asked.push(organization);
        return currentAccountWorld().tracedSessions;
      },
    }));

    const answer = await proxy(
      requestTo(A_DESIGN_PAGE, { cookie, headers: { host: ACME_HOST } }),
    );

    expect(asked).toEqual([ACME.id]);
    expect(answer.status).toBe(200);
  });
});
