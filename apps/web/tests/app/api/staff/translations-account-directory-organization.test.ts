import { FakeTranslationStore } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getVersions } from "@/app/api/staff/translations/versions/route";
import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { publishedAudit } from "@/lib/server/translations/translation-audit";
import type { PanelVersionsWire } from "@/translations/panel-wire";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  captureConsole,
  freshOrganizationAwareAccountWorld,
  jsonOf,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../../../support/account-world";
import { serveRequestsFrom } from "../../../support/request-world";

const held = vi.hoisted(() => ({ store: undefined as unknown }));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: () => held.store,
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows: () =>
    Promise.resolve({ bookVersionId: "test-book", rows: [] }),
}));

/**
 * M18 W4b-11 (h), the translation directory: the versions list names a publisher by the e-mail of the account the version
 * records, looked up in the organization of the request's host. A version published by B's administrator, read by A's
 * administrator on A's host, names nobody (`who` is `null`); read on B's host by B's administrator it names B's own.
 */
const NETWORK_HEADERS = { "x-forwarded-for": "192.0.2.10" };
const B_ADMINISTRATOR_ADDRESS = "administrator-of-b@example.test";

let world: OrganizationAwareAccountWorld;
let administratorOfA: OrganizationSignedInAccount;
let administratorOfB: OrganizationSignedInAccount;

beforeEach(async () => {
  world = freshOrganizationAwareAccountWorld([ACME.id, BETA.id]);
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  administratorOfA = await administratorOf(
    ACME.id,
    "administrator-of-a@example.test",
  );
  administratorOfB = await administratorOf(BETA.id, B_ADMINISTRATOR_ADDRESS);
  await publishAsAdministratorOfB();
  world.asked.accounts.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function administratorOf(
  organization: typeof ACME.id,
  email: string,
): Promise<OrganizationSignedInAccount> {
  const session = await seedSignedInAccountOf(organization, email);
  world
    .storesOf(organization)
    .accounts.setRoleOf(session.accountId, "administrator");
  return session;
}

/** B's translation store: a version whose publisher is B's administrator, written as the store writes it. */
async function publishAsAdministratorOfB(): Promise<void> {
  const store = new FakeTranslationStore(BETA.id, {
    sessions: world.storesOf(BETA.id).sessions,
    now: world.now,
  });
  store.seedLemnariaLikeOrganization();
  held.store = store;
  const draft = await store.readDraft();
  const newest = await store.readNewestVersionId();
  const published = await store.publish({
    expectedDraftRevision: draft.draftRevision,
    expectedSequenceNumber: newest.sequenceNumber,
    texts: { ro: {}, ru: {} },
    reviews: {},
    changeCount: 1,
    audit: publishedAudit(
      {
        sessionTokenHash: administratorOfB.tokenHash,
        idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
      },
      { sequenceNumber: newest.sequenceNumber + 1, changeCount: 1 },
    ),
  });
  expect(published.kind).toBe("ok");
}

async function versionsSeenBy(
  host: string,
  session: OrganizationSignedInAccount,
): Promise<PanelVersionsWire> {
  serveRequestsFrom(host);
  const answer = await getVersions(
    accountRequest("/api/staff/translations/versions", {
      cookie: session.cookie,
      headers: NETWORK_HEADERS,
    }),
  );
  expect(answer.status).toBe(200);
  return (await jsonOf(answer)) as PanelVersionsWire;
}

const SEQUENCE_OF_THE_PUBLISHED_VERSION = 2;

function publishedByB(list: PanelVersionsWire) {
  return list.versions.find(
    (version) => version.sequenceNumber === SEQUENCE_OF_THE_PUBLISHED_VERSION,
  );
}

describe("GET /api/staff/translations/versions, the publisher's name", () => {
  it("is the publisher's e-mail for the administrator of the organization that published", async () => {
    const list = await versionsSeenBy(BETA_HOST, administratorOfB);

    expect(publishedByB(list)?.who).toBe(B_ADMINISTRATOR_ADDRESS);
    expect(new Set(world.asked.accounts)).toEqual(new Set([BETA.id]));
  });

  it("is null for B's account id looked up from A's host, and names no address of B", async () => {
    const list = await versionsSeenBy(ACME_HOST, administratorOfA);

    expect(publishedByB(list)).toBeDefined();
    expect(publishedByB(list)?.who).toBeNull();
    expect(JSON.stringify(list)).not.toContain(B_ADMINISTRATOR_ADDRESS);
    expect(new Set(world.asked.accounts)).toEqual(new Set([ACME.id]));
  });
});
