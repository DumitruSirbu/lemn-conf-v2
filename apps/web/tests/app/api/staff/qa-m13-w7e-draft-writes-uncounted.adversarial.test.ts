import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_LIMIT_POLICIES } from "@/lib/server/rate-limit/limit-policy";

import { limiterLedger } from "../../../support/account-world";
import {
  FIXED_DEFAULTS,
  putDefaults,
  saveBody,
} from "../../../support/kitchen-defaults-route-world";
import { failTheExemptionLookup } from "../../../support/preset-exemption-world";
import { DASHBOARD_ROUTES } from "../../../support/price-dashboard-requests";
import {
  forgetWhatWasDone,
  startStaffReadWorld,
} from "../../../support/staff-read-routes";
import { signedInAs } from "../../../support/staff-world";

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
 * The price dashboard's draft writes that delete no row the book states count no bucket, under any limiter behaviour
 * and any exemption behaviour. A change or a publish that does delete one is charged to the usage bucket, which
 * `price-dashboard-deletion-usage-charge` covers.
 */

interface DraftWrite {
  readonly name: string;
  readonly admittedStatus: number;
  readonly ask: (cookie?: string) => Promise<Response>;
}

const DEFAULTS_SAVE: DraftWrite = {
  name: "PUT /api/staff/prices/defaults",
  admittedStatus: 200,
  ask: async (cookie) =>
    putDefaults({
      ...(cookie === undefined ? {} : { cookie }),
      json: await saveBody(FIXED_DEFAULTS),
    }),
};

const DRAFT_WRITES: readonly DraftWrite[] = [
  ...DASHBOARD_ROUTES.filter(({ event }) => event === "staff-price-draft"),
  DEFAULTS_SAVE,
];

type LimiterBehaviour = readonly [label: string, apply: () => void];

const LIMITER_BEHAVIOURS: readonly LimiterBehaviour[] = [
  ["a limiter that counts normally", () => undefined],
  [
    "every bucket refusing",
    () => {
      for (const { name } of ALL_LIMIT_POLICIES) {
        limiterLedger.refusing.set(name, 1);
      }
    },
  ],
  [
    "every bucket unable to count",
    () => {
      for (const { name } of ALL_LIMIT_POLICIES) {
        limiterLedger.unavailable.add(name);
      }
    },
  ],
  [
    "every bucket already past its figure",
    () => {
      for (const { name, figure } of ALL_LIMIT_POLICIES) {
        limiterLedger.preload(name, figure * 10);
      }
    },
  ],
];

type ExemptionState = readonly [label: string, prepare: () => void];

const EXEMPTION_STATES: readonly ExemptionState[] = [
  ["an exemption that answers", () => undefined],
  ["an exemption lookup that fails", failTheExemptionLookup],
];

beforeEach(async () => {
  await startStaffReadWorld();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("lists the ten draft writes that delete nothing", () => {
  expect(DRAFT_WRITES.map(({ name }) => name).sort()).toEqual(
    [
      "PUT /api/staff/prices/draft",
      "DELETE /api/staff/prices/draft",
      "DELETE /api/staff/prices/draft (discard all)",
      "POST /api/staff/prices/publish",
      "POST /api/staff/prices/versions/{id}/restore",
      "POST /api/staff/prices/availability",
      "POST /api/staff/prices/draft/hardware-class",
      "POST /api/staff/prices/draft/accessory",
      "POST /api/staff/prices/bulk",
      "PUT /api/staff/prices/defaults",
    ].sort(),
  );
});

describe.each(DRAFT_WRITES)("$name", (write) => {
  describe.each(LIMITER_BEHAVIOURS)("with %s", (_label, applyLimiter) => {
    it.each(EXEMPTION_STATES)(
      "reaches its own answer for an administrator, with %s, and counts nothing",
      async (_exemption, prepareExemption) => {
        const client = (await signedInAs({ role: "client" })).session.cookie;
        const operator = (
          await signedInAs({ role: "operator" }, "operator@example.test")
        ).session.cookie;
        const administrator = (await signedInAs({ role: "administrator" }))
          .session.cookie;
        applyLimiter();
        prepareExemption();
        forgetWhatWasDone();

        const statuses = [
          (await write.ask()).status,
          (await write.ask(client)).status,
          (await write.ask(operator)).status,
          (await write.ask(administrator)).status,
        ];

        expect(statuses).toEqual([401, 403, 403, write.admittedStatus]);
        expect(limiterLedger.counted).toEqual([]);
      },
    );
  });
});
