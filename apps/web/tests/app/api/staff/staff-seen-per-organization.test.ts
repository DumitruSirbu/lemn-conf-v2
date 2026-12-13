import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  captureConsole,
  freshAccountWorld,
} from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  freshSeenWorld,
  freshSeenWorldOfOrganization,
  plantSeenKitchenIn,
  seenRequest,
  type SeenWorld,
} from "../../../support/staff-seen-world";
import { signedInAs } from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/kitchen-change-store-instance", () =>
  import("../../../support/staff-seen-world").then((world) =>
    world.kitchenChangeStoreModule(),
  ),
);

const { POST } = await import("@/app/api/staff/kitchens/[id]/seen/route");

/**
 * M18 W5 S9 (plan F-2, F-5.1): a seen mark on the host of an organization is written through that organization's store
 * and recorded in its own audit ledger, and nothing of another organization's is read or written. Lemnaria and Acme are
 * two worlds over one database, so a mark that asked the wrong organization's store would find the other's kitchen.
 */

let lemnaria: SeenWorld;
let acme: SeenWorld;

beforeEach(() => {
  freshAccountWorld();
  lemnaria = freshSeenWorld();
  acme = freshSeenWorldOfOrganization(ACME.id);
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function markAsOperator(id: string) {
  const { session } = await signedInAs(
    { role: "operator" },
    "operator@example.test",
  );
  return POST(
    seenRequest(id, {
      json: { displayedRevision: "5" },
      cookie: session.cookie,
    }),
    { params: Promise.resolve({ id }) },
  );
}

describe("the seen route on another organization's host", () => {
  it("marks through that organization's store and records the audit row in that organization's ledger", async () => {
    serveRequestsFrom(ACME_HOST);
    const { designId } = plantSeenKitchenIn(acme);

    const answer = await markAsOperator(designId);

    expect(answer.status).toBe(200);
    expect(acme.calls).toEqual(["changes.markSeen"]);
    expect(lemnaria.calls).toEqual([]);
    expect(acme.store.heldSeenRevision(designId)).toBe("5");
    expect(acme.ledger.heldEvents()).toHaveLength(1);
    expect(lemnaria.ledger.heldEvents()).toHaveLength(0);
  });

  it("answers not found for a kitchen of Lemnaria's, leaving Lemnaria's mark and ledger as they were", async () => {
    serveRequestsFrom(ACME_HOST);
    const { designId } = plantSeenKitchenIn(lemnaria);

    const answer = await markAsOperator(designId);

    expect(answer.status).toBe(404);
    expect(acme.calls).toEqual(["changes.markSeen"]);
    expect(lemnaria.calls).toEqual([]);
    expect(lemnaria.store.heldSeenRevision(designId)).toBeUndefined();
    expect(acme.store.heldSeenRevision(designId)).toBeUndefined();
    expect(lemnaria.ledger.heldEvents()).toHaveLength(0);
    expect(acme.ledger.heldEvents()).toHaveLength(0);
  });
});

describe("the seen route on the host of Lemnaria, the fallback", () => {
  it("answers not found for a kitchen of Acme's and never reaches Acme's store", async () => {
    const { designId } = plantSeenKitchenIn(acme);

    const answer = await markAsOperator(designId);

    expect(answer.status).toBe(404);
    expect(lemnaria.calls).toEqual(["changes.markSeen"]);
    expect(acme.calls).toEqual([]);
    expect(acme.store.heldSeenRevision(designId)).toBeUndefined();
    expect(acme.ledger.heldEvents()).toHaveLength(0);
  });
});

describe("a host that cannot be resolved to an organization", () => {
  it("answers 503 and reads and writes nothing in any organization", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("the directory is down")),
      listOrganizations: () => Promise.resolve([]),
    });
    const { designId } = plantSeenKitchenIn(lemnaria);

    const answer = await markAsOperator(designId);

    expect(answer.status).toBe(503);
    expect(lemnaria.calls).toEqual([]);
    expect(acme.calls).toEqual([]);
    expect(lemnaria.ledger.heldEvents()).toHaveLength(0);
  });
});
