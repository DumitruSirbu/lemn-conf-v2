import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  READ_POLICY,
  STAFF_CHANGED_COUNT_POLICY,
} from "@/lib/server/rate-limit/limit-policy";
import {
  refusalOfNetworkReadBlockUnlessExempt,
  refusalOfChangedCountLimitUnlessExempt,
} from "@/lib/server/rate-limit/limits-unless-exempt";

import { limiterLedger, wireOf } from "../../../support/account-world";
import {
  exemptAdministratorCookie,
  forgetWhatWasDone,
  sessionCallsMade,
  spendBothNetworkBlocks,
  staffGet,
  staffReadRoutes,
  startStaffReadWorld,
} from "../../../support/staff-read-routes";
import { signedInAs } from "../../../support/staff-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-reader-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffKitchenReaderModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-audit-store-instance", () =>
  import("../../../support/staff-world").then((world) =>
    world.staffAuditStoreModule(),
  ),
);
vi.mock("@/lib/server/price-stores", () =>
  import("../../../support/price-dashboard-world").then((world) =>
    world.priceStoresModule(),
  ),
);
vi.mock("@/lib/server/price-dashboard/bulk-planner", () =>
  import("../../../support/test-bulk-planner").then((world) =>
    world.bulkPlannerModule(),
  ),
);

/**
 * A cross-site request is never exempt from the network's block, whatever `Sec-Fetch-Site` or `Origin` says, and its
 * session is never read.
 */

const FOREIGN_ORIGINS = [
  "https://evil.example",
  "null",
  "http://lemnaria.test",
  "https://lemnaria.test:8443",
  "https://sub.lemnaria.test",
];

const crossSiteSecFetchSite = fc.oneof(
  fc.constantFrom(
    "cross-site",
    "same-site",
    "none",
    "",
    "Same-Origin",
    "SAME-ORIGIN",
  ),
  fc
    .stringMatching(/^[a-z][a-z-]{0,15}$/)
    .filter((value) => value !== "same-origin"),
);

let kitchenId: string;

beforeEach(async () => {
  ({ kitchenId } = await startStaffReadWorld());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a cross-site request to the two account-style read helpers", () => {
  it("is judged by the block for any Sec-Fetch-Site but same-origin, and no session is read", async () => {
    const cookie = await exemptAdministratorCookie();
    spendBothNetworkBlocks();

    await fc.assert(
      fc.asyncProperty(crossSiteSecFetchSite, async (secFetchSite) => {
        forgetWhatWasDone();
        const request = () =>
          staffGet("/api/staff/audit", { cookie, secFetchSite });

        const read = await refusalOfNetworkReadBlockUnlessExempt(
          LEMNARIA_ORGANIZATION_ID,
          request(),
        );
        const poll = await refusalOfChangedCountLimitUnlessExempt(
          LEMNARIA_ORGANIZATION_ID,
          request(),
        );

        expect([read?.status, poll?.status]).toEqual([429, 429]);
        expect(sessionCallsMade()).toEqual([]);
        expect(limiterLedger.counted.sort()).toEqual(
          [READ_POLICY.name, STAFF_CHANGED_COUNT_POLICY.name].sort(),
        );
      }),
      { numRuns: 40 },
    );
  });

  it.each(FOREIGN_ORIGINS)(
    "is judged by the block when it names no Sec-Fetch-Site and Origin is %s",
    async (origin) => {
      const cookie = await exemptAdministratorCookie();
      spendBothNetworkBlocks();
      const request = () =>
        staffGet("/api/staff/audit", {
          cookie,
          secFetchSite: null,
          headers: { origin },
        });

      const read = await refusalOfNetworkReadBlockUnlessExempt(
        LEMNARIA_ORGANIZATION_ID,
        request(),
      );
      const poll = await refusalOfChangedCountLimitUnlessExempt(
        LEMNARIA_ORGANIZATION_ID,
        request(),
      );

      expect([read?.status, poll?.status]).toEqual([429, 429]);
      expect(sessionCallsMade()).toEqual([]);
    },
  );

  it.each([
    ["no Sec-Fetch-Site and no Origin (a non-browser caller)", null, undefined],
    [
      "no Sec-Fetch-Site and this site's own Origin",
      null,
      "https://lemnaria.test",
    ],
    [
      "same-origin, whatever Origin says (the primary signal wins)",
      "same-origin",
      "https://evil.example",
    ],
  ] as const)("is exempt with %s", async (_label, secFetchSite, origin) => {
    const cookie = await exemptAdministratorCookie();
    spendBothNetworkBlocks();
    const request = () =>
      staffGet("/api/staff/audit", {
        cookie,
        secFetchSite,
        ...(origin === undefined ? {} : { headers: { origin } }),
      });

    const read = await refusalOfNetworkReadBlockUnlessExempt(
      LEMNARIA_ORGANIZATION_ID,
      request(),
    );
    const poll = await refusalOfChangedCountLimitUnlessExempt(
      LEMNARIA_ORGANIZATION_ID,
      request(),
    );

    expect([read, poll]).toEqual([undefined, undefined]);
  });
});

describe("a cross-site request to each staff read", () => {
  it("is refused 403 before any limiter or session is reached, the same for everyone", async () => {
    const exempt = await exemptAdministratorCookie();
    const client = (await signedInAs({ role: "client" })).session.cookie;
    spendBothNetworkBlocks();
    forgetWhatWasDone();

    await fc.assert(
      fc.asyncProperty(crossSiteSecFetchSite, async (secFetchSite) => {
        for (const { name, ask } of staffReadRoutes(kitchenId)) {
          const answers = [
            await ask({ cookie: exempt, secFetchSite }),
            await ask({ secFetchSite }),
            await ask({ cookie: client, secFetchSite }),
          ];
          const wires = await Promise.all(answers.map(wireOf));

          expect(
            answers.map(({ status }) => status),
            name,
          ).toEqual([403, 403, 403]);
          expect(new Set(wires).size, name).toBe(1);
        }
        expect(limiterLedger.counted).toEqual([]);
        expect(sessionCallsMade()).toEqual([]);
      }),
      { numRuns: 10 },
    );
  });
});
