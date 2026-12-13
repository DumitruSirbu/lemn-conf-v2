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
import { serveRequestsFrom } from "../../../support/request-world";
import {
  freshStaffActionsWorld,
  freshStaffActionsWorldOfOrganization,
  plantActionKitchenIn,
  signedInStaffNamed,
  type StaffActionsWorld,
} from "../../../support/staff-actions-world";
import {
  freshStaffWorld,
  freshStaffWorldOfOrganization,
  staffWorldOf,
} from "../../../support/staff-world";
import {
  NOTES_ROUTE,
  STATUS_ROUTE,
  UNHIDE_ROUTE,
  type WriteRoute,
} from "../../../support/staff-write-routes";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-actions-store-instance", () =>
  import("../../../support/staff-actions-world").then((world) =>
    world.staffKitchenActionsStoreModule(),
  ),
);

/**
 * M18 W5 S8 (plan F-2, F-5.1): a staff note, status or unhide on the host of an organization is written through that
 * organization's store and recorded in its audit log, and nothing of another organization's is read or written.
 * Lemnaria and Acme are two worlds over one database, so a write that asked the wrong organization's store would find
 * the other's kitchen, and one that was refused for the right reason answers the same not found as a kitchen that does
 * not exist.
 */

const LEMNARIA_HOST_ARRANGEMENT = "the host of Lemnaria, the fallback";
const ROUTES: readonly WriteRoute[] = [NOTES_ROUTE, STATUS_ROUTE, UNHIDE_ROUTE];

let lemnaria: StaffActionsWorld;
let acme: StaffActionsWorld;

beforeEach(() => {
  freshAccountWorld();
  freshStaffWorld();
  freshStaffWorldOfOrganization(ACME.id);
  lemnaria = freshStaffActionsWorld();
  acme = freshStaffActionsWorldOfOrganization(ACME.id);
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A kitchen the route's valid request succeeds on, planted in the world's own organization. */
function plantReadyKitchenIn(
  world: StaffActionsWorld,
  route: WriteRoute,
): string {
  return plantActionKitchenIn(world, {
    isHidden: route.name === "unhide",
  }).id;
}

function actionCalledOn(route: WriteRoute): string {
  const methodOf = { notes: "addNote", status: "setStatus", unhide: "unhide" };
  return `actions.${methodOf[route.name]}`;
}

function auditRowsOf(world: StaffActionsWorld) {
  return staffWorldOf(world.organization).audit.heldEvents();
}

describe.each(ROUTES.map((route) => [route.name, route] as const))(
  "the %s route on another organization's host",
  (_name, route) => {
    it("writes through that organization's store and records the audit row in that organization's log", async () => {
      serveRequestsFrom(ACME_HOST);
      const { session } = await signedInStaffNamed(
        { role: "administrator" },
        "admin@example.test",
      );
      const id = plantReadyKitchenIn(acme, route);

      const answer = await route.ask(id, { cookie: session.cookie });

      expect(answer.status).toBe(route.success);
      expect(acme.calls).toEqual([actionCalledOn(route)]);
      expect(lemnaria.calls).toEqual([]);
      expect(auditRowsOf(acme)).toHaveLength(1);
      expect(auditRowsOf(lemnaria)).toHaveLength(0);
    });

    it("answers not found for a kitchen of Lemnaria's, leaving Lemnaria's kitchen and log as they were", async () => {
      serveRequestsFrom(ACME_HOST);
      const { session } = await signedInStaffNamed(
        { role: "administrator" },
        "admin@example.test",
      );
      const id = plantReadyKitchenIn(lemnaria, route);
      const before = lemnaria.store.heldKitchen(id);

      const answer = await route.ask(id, { cookie: session.cookie });

      expect(answer.status).toBe(404);
      expect(acme.calls).toEqual([actionCalledOn(route)]);
      expect(lemnaria.calls).toEqual([]);
      expect(lemnaria.store.heldKitchen(id)).toEqual(before);
      expect(lemnaria.store.heldNotes(id)).toEqual([]);
      expect(auditRowsOf(acme)).toHaveLength(0);
      expect(auditRowsOf(lemnaria)).toHaveLength(0);
    });

    it(`answers not found for a kitchen of Acme's on ${LEMNARIA_HOST_ARRANGEMENT}, and never reaches Acme's store`, async () => {
      const { session } = await signedInStaffNamed(
        { role: "administrator" },
        "admin@example.test",
      );
      const id = plantReadyKitchenIn(acme, route);
      const before = acme.store.heldKitchen(id);

      const answer = await route.ask(id, { cookie: session.cookie });

      expect(answer.status).toBe(404);
      expect(lemnaria.calls).toEqual([actionCalledOn(route)]);
      expect(acme.calls).toEqual([]);
      expect(acme.store.heldKitchen(id)).toEqual(before);
      expect(acme.store.heldNotes(id)).toEqual([]);
      expect(auditRowsOf(acme)).toHaveLength(0);
      expect(auditRowsOf(lemnaria)).toHaveLength(0);
    });
  },
);
