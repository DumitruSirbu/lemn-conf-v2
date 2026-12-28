import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  CONSUMER,
  CONSUMER_HOST,
  directoryWithConsumer,
} from "../../../lib/server/organization/directory-for-tests";
import {
  aDesign,
  aDesignId,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  jsonOf,
} from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  SENT_AT,
  UPDATED_AT,
  freshStaffWorld,
  freshStaffWorldOfOrganization,
  signedInAs,
  type StaffWorld,
} from "../../../support/staff-world";

const held = vi.hoisted(() => ({ sessionStoreAsked: 0 }));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) => ({
    getSessionStore: () => {
      held.sessionStoreAsked += 1;
      return world.sessionStoreModule().getSessionStore();
    },
  })),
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

const { GET: LIST } = await import("@/app/api/staff/kitchens/route");
const { GET: ONE } = await import("@/app/api/staff/kitchens/[id]/route");
const { GET: ONE_IN_3D } = await import(
  "@/app/api/staff/kitchens/[id]/3d/route"
);
const { GET: PRICES } = await import("@/app/api/staff/prices/route");
const { GET: VERSIONS } = await import("@/app/api/staff/prices/versions/route");
const { PUT: DRAFT } = await import("@/app/api/staff/prices/draft/route");

/**
 * M20 Q5, W1: the consumer organization's staff see only the kitchens that were sent, and none of the price dashboard.
 * An unsent kitchen answers exactly as an unknown id does; a price route answers the empty `404` before the session is
 * read.
 */

const NETWORK_HEADERS = { "x-forwarded-for": "192.0.2.10" };

let consumer: StaffWorld;

beforeEach(() => {
  freshAccountWorld();
  freshStaffWorld();
  consumer = freshStaffWorldOfOrganization(CONSUMER.id);
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  useOrganizationDirectory(directoryWithConsumer());
  serveRequestsFrom(CONSUMER_HOST);
  held.sessionStoreAsked = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function asRequest(path: string, cookie: string) {
  return accountRequest(path, { cookie, headers: NETWORK_HEADERS });
}

function plantKitchenOfTheConsumer(isSent: boolean): string {
  const id = aDesignId();
  const clientId = aDesignId();
  consumer.reader.plantAccount({
    id: clientId,
    email: `client-${clientId.slice(0, 6).toLowerCase()}@example.test`,
    name: "Ana Client",
    phone: null,
    address: null,
  });
  consumer.reader.plantKitchen({
    id,
    name: null,
    design: aDesign(id.slice(0, 4)),
    accountId: clientId,
    sentAt: isSent ? SENT_AT : null,
    updatedAt: UPDATED_AT,
    isHidden: false,
    isDeletedByClient: false,
  });
  return id;
}

describe("the consumer organization's kitchens", () => {
  it("lists the sent kitchen and not the unsent one, in every segment", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    const sentId = plantKitchenOfTheConsumer(true);
    const unsentId = plantKitchenOfTheConsumer(false);

    for (const segment of ["sent", "drafts", "all"]) {
      const answer = await LIST(
        asRequest(`/api/staff/kitchens?segment=${segment}`, session.cookie),
      );

      expect(answer.status).toBe(200);
      const body = JSON.stringify(await jsonOf(answer));
      expect(body).not.toContain(unsentId);
      expect(body.includes(sentId)).toBe(segment !== "drafts");
    }
  });

  it("answers an unsent kitchen as it answers an unknown id, in the list's detail and in the 3D view", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    const unsentId = plantKitchenOfTheConsumer(false);
    const unknownId = aDesignId();

    for (const route of [ONE, ONE_IN_3D]) {
      const [unsent, unknown] = await Promise.all(
        [unsentId, unknownId].map((id) =>
          route(asRequest(`/api/staff/kitchens/${id}`, session.cookie), {
            params: Promise.resolve({ id }),
          }),
        ),
      );

      expect(unsent?.status).toBe(404);
      expect(unknown?.status).toBe(404);
    }
    expect(consumer.audit.heldEvents()).toHaveLength(0);
  });

  it("opens a sent kitchen", async () => {
    const { session } = await signedInAs({ role: "administrator" });
    const sentId = plantKitchenOfTheConsumer(true);

    const answer = await ONE(
      asRequest(`/api/staff/kitchens/${sentId}`, session.cookie),
      { params: Promise.resolve({ id: sentId }) },
    );

    expect(answer.status).toBe(200);
  });
});

describe("the consumer organization's price dashboard", () => {
  it.each([
    ["the dashboard read", () => PRICES(asRequest("/api/staff/prices", "x=y"))],
    [
      "the version list",
      () => VERSIONS(asRequest("/api/staff/prices/versions", "x=y")),
    ],
    [
      "a draft write",
      () =>
        DRAFT(
          accountRequest("/api/staff/prices/draft", {
            method: "PUT",
            json: { changes: [] },
            headers: NETWORK_HEADERS,
          }),
        ),
    ],
  ])(
    "answers %s with the empty 404, before the session is read",
    async (_name, ask) => {
      const answer = await ask();

      expect(answer.status).toBe(404);
      expect(await answer.text()).toBe("");
      expect(held.sessionStoreAsked).toBe(0);
    },
  );
});
