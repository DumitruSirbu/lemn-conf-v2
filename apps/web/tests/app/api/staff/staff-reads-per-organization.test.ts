import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
  BETA,
} from "../../../lib/server/organization/directory-for-tests";
import {
  aDesign,
  aDesignId,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  freshOrganizationAwareAccountWorld,
  jsonOf,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import { serveRequestsFrom } from "../../../support/request-world";
import {
  SENT_AT,
  UPDATED_AT,
  freshStaffWorld,
  freshStaffWorldOfOrganization,
  signedInAs,
  type StaffWorld,
} from "../../../support/staff-world";

const held = vi.hoisted(() => ({ isSessionStoreOrganizationAware: false }));

// One store for every host, except in the tests that ask which organization a session was read under.
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) => ({
    getSessionStore: (
      organization: Parameters<
        ReturnType<
          typeof world.organizationAwareSessionStoreModule
        >["getSessionStore"]
      >[0],
    ) =>
      held.isSessionStoreOrganizationAware
        ? world
            .organizationAwareSessionStoreModule()
            .getSessionStore(organization)
        : world.sessionStoreModule().getSessionStore(),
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
const { GET: COUNT } = await import(
  "@/app/api/staff/kitchens/changed-count/route"
);
const { GET: AUDIT } = await import("@/app/api/staff/audit/route");

/**
 * M18 W5 S7 (plan F-2, F-5.1, M-6): a staff read of the organization of the host is answered from that organization's
 * reader and written to its audit log, and nothing of another organization's is read, counted or written. Lemnaria and
 * Acme are two worlds over one database, so a read that asked the wrong organization's store would find the other's
 * rows.
 */

const NETWORK_HEADERS = { "x-forwarded-for": "192.0.2.10" };

let lemnaria: StaffWorld;
let acme: StaffWorld;

beforeEach(() => {
  freshAccountWorld();
  lemnaria = freshStaffWorld();
  acme = freshStaffWorldOfOrganization(ACME.id);
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  serveRequestsFrom(ACME_HOST);
});

afterEach(() => {
  held.isSessionStoreOrganizationAware = false;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function asRequest(path: string, cookie: string) {
  return accountRequest(path, {
    cookie,
    headers: NETWORK_HEADERS,
  });
}

async function signedInAdministrator() {
  return signedInAs({ role: "administrator" });
}

/** A kitchen its client sent, planted in the world's own organization. */
function plantSentKitchenIn(world: StaffWorld): string {
  const id = aDesignId();
  world.reader.plantKitchen({
    id,
    name: null,
    design: aDesign(id.slice(0, 4)),
    accountId: null,
    sentAt: SENT_AT,
    updatedAt: UPDATED_AT,
    isHidden: false,
    isDeletedByClient: false,
  });
  return id;
}

/** A row of the log, planted in the world's own organization. */
function plantAuditRowIn(world: StaffWorld, actorAccountId: string): string {
  const id = aDesignId();
  world.audit.plant({
    id,
    occurredAt: new Date("2026-10-19T09:00:00.000Z"),
    action: "kitchen-opened",
    actorAccountId,
    designId: null,
    subjectAccountId: null,
    detail: null,
  });
  return id;
}

describe("a list read on another organization's host", () => {
  it("lists that organization's kitchens only, and writes its audit row in that organization's log", async () => {
    const { session } = await signedInAdministrator();
    const cookie = session.cookie;
    const lemnariaKitchenId = plantSentKitchenIn(lemnaria);
    const acmeKitchenId = plantSentKitchenIn(acme);

    const answer = await LIST(asRequest("/api/staff/kitchens", cookie));

    expect(answer.status).toBe(200);
    const body = JSON.stringify(await jsonOf(answer));
    expect(body).toContain(acmeKitchenId);
    expect(body).not.toContain(lemnariaKitchenId);
    expect(acme.calls).toEqual(["reader.listPage", "audit.record"]);
    expect(lemnaria.calls).toEqual([]);
    expect(acme.audit.heldEvents()).toHaveLength(1);
    expect(lemnaria.audit.heldEvents()).toHaveLength(0);
  });
});

describe("a kitchen read on another organization's host", () => {
  it("opens that organization's kitchen and records it in that organization's log", async () => {
    const { session } = await signedInAdministrator();
    const cookie = session.cookie;
    const id = plantSentKitchenIn(acme);

    const answer = await ONE(asRequest(`/api/staff/kitchens/${id}`, cookie), {
      params: Promise.resolve({ id }),
    });

    expect(answer.status).toBe(200);
    expect(acme.calls).toEqual(["reader.readOne", "audit.record"]);
    expect(acme.audit.heldEvents()).toHaveLength(1);
    expect(lemnaria.audit.heldEvents()).toHaveLength(0);
  });

  it("answers not found for a kitchen of Lemnaria's, and records nothing", async () => {
    const { session } = await signedInAdministrator();
    const cookie = session.cookie;
    const id = plantSentKitchenIn(lemnaria);

    const answer = await ONE(asRequest(`/api/staff/kitchens/${id}`, cookie), {
      params: Promise.resolve({ id }),
    });

    expect(answer.status).toBe(404);
    expect(acme.calls).toEqual(["reader.readOne"]);
    expect(lemnaria.calls).toEqual([]);
    expect(acme.audit.heldEvents()).toHaveLength(0);
  });
});

describe("the audit log on another organization's host", () => {
  it("shows that organization's log only, and records its own reading there", async () => {
    const { account, session } = await signedInAdministrator();
    const lemnariaRowId = plantAuditRowIn(lemnaria, account.id);
    const acmeRowId = plantAuditRowIn(acme, account.id);

    const answer = await AUDIT(asRequest("/api/staff/audit", session.cookie));

    expect(answer.status).toBe(200);
    const body = JSON.stringify(await jsonOf(answer));
    expect(body).toContain(acmeRowId);
    expect(body).not.toContain(lemnariaRowId);
    expect(acme.audit.heldEvents()).toHaveLength(2);
    expect(lemnaria.audit.heldEvents()).toEqual([
      expect.objectContaining({ id: lemnariaRowId }),
    ]);
    expect(lemnaria.calls).toEqual([]);
  });
});

describe("the changed-count poll on another organization's host", () => {
  it("counts that organization's reader and never asks Lemnaria's", async () => {
    const { session } = await signedInAs({ role: "operator" });
    plantSentKitchenIn(acme);

    const answer = await COUNT(
      asRequest("/api/staff/kitchens/changed-count", session.cookie),
    );

    expect(answer.status).toBe(200);
    expect(acme.calls).toEqual(["reader.countChanged"]);
    expect(lemnaria.calls).toEqual([]);
  });
});

describe("the changed-count poll with a staff session another organization issued", () => {
  const POLL = "/api/staff/kitchens/changed-count";
  let sessions: OrganizationAwareAccountWorld;

  beforeEach(() => {
    sessions = freshOrganizationAwareAccountWorld([ACME.id, BETA.id]);
    held.isSessionStoreOrganizationAware = true;
  });

  async function operatorOf(
    organization: typeof ACME.id,
    email: string,
  ): Promise<string> {
    const signedIn = await seedSignedInAccountOf(organization, email);
    sessions
      .storesOf(organization)
      .accounts.setRoleOf(signedIn.accountId, "operator");
    return signedIn.cookie;
  }

  it("answers it as it answers no session at all, reads it under the host's organization, and counts nothing", async () => {
    const cookieIssuedByBeta = await operatorOf(
      BETA.id,
      "operator-of-b@example.test",
    );
    plantSentKitchenIn(acme);
    const asVisitor = await COUNT(
      accountRequest(POLL, { headers: NETWORK_HEADERS }),
    );
    sessions.asked.sessions.length = 0;

    const answer = await COUNT(asRequest(POLL, cookieIssuedByBeta));

    expect(asVisitor.status).toBe(401);
    expect(answer.status).toBe(401);
    expect(await jsonOf(answer)).toEqual(await jsonOf(asVisitor));
    expect(new Set(sessions.asked.sessions)).toEqual(new Set([ACME.id]));
    expect(acme.calls).toEqual([]);
    expect(lemnaria.calls).toEqual([]);
  });

  it("admits a session the host's own organization issued, so the refusal above is the organization's", async () => {
    const cookieIssuedByAcme = await operatorOf(
      ACME.id,
      "operator-of-a@example.test",
    );
    plantSentKitchenIn(acme);

    const answer = await COUNT(asRequest(POLL, cookieIssuedByAcme));

    expect(answer.status).toBe(200);
    expect(sessions.asked.sessions).toContain(ACME.id);
    expect(acme.calls).toEqual(["reader.countChanged"]);
  });
});
