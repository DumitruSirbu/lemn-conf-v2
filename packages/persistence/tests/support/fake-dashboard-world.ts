import { randomBytes } from "node:crypto";

import type { ItemRef } from "@lemnaria/configurator-domain";
import { nanoid } from "nanoid";

import {
  FakeCatalogueAvailabilityStore,
  FakeCatalogueAvailabilityTables,
} from "../../src/fake-catalogue-availability-store.js";
import { FakeDashboardAuditLedger } from "../../src/fake-dashboard-support.js";
import type { LiveSessionLookup } from "../../src/fake-dashboard-support.js";
import {
  FakeHeldDesignTables,
  FakeHeldDesigns,
} from "../../src/fake-held-designs.js";
import { FakeKitchenChangeStore } from "../../src/fake-kitchen-change-store.js";
import {
  FakeKitchenDefaultsStore,
  FakeKitchenDefaultsTables,
} from "../../src/fake-kitchen-defaults-store.js";
import {
  FakePriceBookStore,
  FakePriceBookTables,
} from "../../src/fake-price-book-store.js";
import {
  FakePriceNoticeStore,
  FakePriceNoticeTables,
} from "../../src/fake-price-notice-store.js";
import {
  FakeSessionStore,
  FakeSessionTables,
} from "../../src/fake-session-store.js";
import type { ItemUsageProbe } from "../../src/m10-ports.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import type {
  SessionLookup,
  SessionLookupRequest,
} from "../../src/session-store.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./fake-organizations.js";
import type {
  DashboardStaffMember,
  DashboardStaffWorld,
  SavedDesignsWorld,
} from "./dashboard-contract-support.js";

const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const IDLE_LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const SESSIONS_NOW_MS = Date.parse("2026-10-21T09:00:00.000Z");
const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const STORE_CLOCK_START_MS = Date.parse("2026-10-21T10:00:00.000Z");
const STORE_CLOCK_STEP_MS = 1000;
const WIDEST_BIGINT = 9223372036854775807n;

export { FAKE_ORGANIZATION_A, FAKE_ORGANIZATION_B };

type DashboardRole = "administrator" | "operator" | "client";

/** The tables the M10 fakes of every organization share, as one database holds them: the audit log, the sessions, the
 * rows. */
export interface FakeDashboardDatabase {
  readonly now: () => Date;
  readonly roleByAccountId: Map<string, DashboardRole>;
  /** The organization each account was signed in under, which the ledger's actor test reads. */
  readonly organizationByAccountId: Map<string, OrganizationId>;
  /** The `account_sessions` rows of every organization, which each organization's session store reads its own of. */
  readonly sessionTables: FakeSessionTables;
  /** The session store of an organization over `sessionTables`, made on first ask and the same one after. */
  sessionStoreOf(organization: OrganizationId): FakeSessionStore;
  readonly ledger: FakeDashboardAuditLedger;
  readonly availability: FakeCatalogueAvailabilityTables;
  readonly priceBook: FakePriceBookTables;
  readonly defaults: FakeKitchenDefaultsTables;
  readonly notices: FakePriceNoticeTables;
  readonly designs: FakeHeldDesignTables;
}

/**
 * Every M10 fake, built as the tables they stand for are shared: one audit log, one availability head, one price book.
 * Each fake's test hands the contract its own port from here, and what the contract reads around the store, from the
 * fakes' own held rows. The stores' clock moves one second each time it is read, so the order of two writes is visible.
 */
export interface FakeDashboardWorld
  extends DashboardStaffWorld,
    SavedDesignsWorld {
  /** The organization every fake of this world is bound to. */
  readonly organizationId: OrganizationId;
  /** The tables this world's fakes share with the other organization's world: one set of rows for every organization,
   * as one Postgres table holds them (ADR 0197 decision 1). A fake reads and writes the rows of its own organization;
   * the audit log's session lookup (`sessionsOfEveryOrganization`) is the one read across them, as its actor test
   * is. */
  readonly database: FakeDashboardDatabase;
  /** The session table every fake's actor is read from, for a fake (M14's) that keeps its own audit log. */
  readonly sessions: FakeSessionStore;
  readonly ledger: FakeDashboardAuditLedger;
  readonly priceBook: FakePriceBookStore;
  readonly availability: FakeCatalogueAvailabilityStore;
  readonly defaults: FakeKitchenDefaultsStore;
  readonly changes: FakeKitchenChangeStore;
  readonly notice: FakePriceNoticeStore;
  /** A world of the other organization over the same database (F-1's organization B, or A for a world that is B's). */
  secondOrganization(): FakeDashboardWorld;
}

/** A world of organization A, or of `organizationId` over the `database` another world of it shares. */
export function newFakeDashboardWorld(
  organizationId: OrganizationId = FAKE_ORGANIZATION_A,
  database: FakeDashboardDatabase = newFakeDashboardDatabase(),
): FakeDashboardWorld {
  const { now, roleByAccountId, organizationByAccountId, ledger } = database;
  const sessions = database.sessionStoreOf(organizationId);
  const availability = new FakeCatalogueAvailabilityStore(organizationId, {
    ledger,
    tables: database.availability,
  });
  const designs = new FakeHeldDesigns(organizationId, database.designs);
  const priceBook = new FakePriceBookStore(organizationId, {
    now,
    ledger,
    availability,
    designs,
    tables: database.priceBook,
  });
  const defaults = new FakeKitchenDefaultsStore(organizationId, {
    now,
    ledger,
    availability,
    designs,
    tables: database.defaults,
  });
  const changes = new FakeKitchenChangeStore(organizationId, { now, ledger });
  const notice = new FakePriceNoticeStore(organizationId, {
    priceBook,
    availability,
    tables: database.notices,
  });

  async function signedIn(
    role: DashboardRole = "administrator",
  ): Promise<DashboardStaffMember> {
    const accountId = nanoid();
    roleByAccountId.set(accountId, role);
    organizationByAccountId.set(accountId, organizationId);
    const sessionTokenHash = randomBytes(32).toString("hex");
    await sessions.create({
      tokenHash: sessionTokenHash,
      accountId,
      expectedPasswordHash: PASSWORD_HASH,
      absoluteExpiresAt: new Date(SESSIONS_NOW_MS + SESSION_LIFETIME_MS),
    });
    return {
      accountId,
      session: { sessionTokenHash, idleLifetimeSeconds: IDLE_LIFETIMES },
    };
  }

  return {
    organizationId,
    database,
    secondOrganization: () =>
      newFakeDashboardWorld(
        organizationId === FAKE_ORGANIZATION_A
          ? FAKE_ORGANIZATION_B
          : FAKE_ORGANIZATION_A,
        database,
      ),
    sessions,
    ledger,
    priceBook,
    availability,
    defaults,
    changes,
    notice,
    aDesignNaming(item, { isDeletedByClient = false } = {}) {
      designs.plant({ designId: nanoid(), uses: [item], isDeletedByClient });
      return Promise.resolve();
    },
    countDesignsUsing: async (item) =>
      (await defaults.countEach([probeTheFakeAccepts(item)])).counts[0]
        ?.designCount ?? NaN,
    aStaffMember: () => signedIn(),
    aStaffMemberWhoIsNotAnAdministrator: () => signedIn("operator"),
    aClientWithALiveSession: () => signedIn("client"),
    async aStaffMemberDemotedAfterSigningIn() {
      const member = await signedIn();
      roleByAccountId.set(member.accountId, "operator");
      return member;
    },
    async aStaffMemberWhoseSessionIsRevoked() {
      const member = await signedIn();
      await sessions.revoke(member.session.sessionTokenHash);
      return member;
    },
    aRevisionAfter: (revision, steps) =>
      Promise.resolve().then(() => revisionAfter(revision, steps)),
    auditEventsOf: (accountId) =>
      Promise.resolve(
        ledger
          .heldEvents()
          .filter((event) => event.actorAccountId === accountId)
          .map(({ action, designId, detail }) => ({
            action,
            designId,
            detail,
          })),
      ),
  };
}

/** The tables of one fake database: a world per organization is built over them. */
export function newFakeDashboardDatabase(): FakeDashboardDatabase {
  let tick = 0;
  const now = () =>
    new Date(STORE_CLOCK_START_MS + STORE_CLOCK_STEP_MS * tick++);
  const roleByAccountId = new Map<string, DashboardRole>();
  const organizationByAccountId = new Map<string, OrganizationId>();
  const sessionTables = new FakeSessionTables();
  const sessionStores = new Map<OrganizationId, FakeSessionStore>();
  const sessionStoreOf = (organization: OrganizationId): FakeSessionStore => {
    const existing = sessionStores.get(organization);
    if (existing !== undefined) return existing;
    const created = new FakeSessionStore(organization, {
      tables: sessionTables,
      now: () => new Date(SESSIONS_NOW_MS),
      accountOf: (accountId) =>
        roleByAccountId.has(accountId)
          ? {
              id: accountId,
              email: `staff-${accountId}@example.invalid`,
              role: roleByAccountId.get(accountId) ?? "administrator",
              isEmailVerified: true,
            }
          : undefined,
      passwordHashOf: (accountId) =>
        roleByAccountId.has(accountId) ? PASSWORD_HASH : undefined,
      passwordChangedAtOf: (accountId) =>
        roleByAccountId.has(accountId)
          ? new Date("2026-01-01T00:00:00.000Z")
          : undefined,
    });
    sessionStores.set(organization, created);
    return created;
  };
  return {
    now,
    roleByAccountId,
    organizationByAccountId,
    sessionTables,
    sessionStoreOf,
    ledger: new FakeDashboardAuditLedger({
      now,
      sessions: sessionsOfEveryOrganization(sessionStores),
      organizationOfAccount: (accountId) =>
        organizationByAccountId.get(accountId),
    }),
    availability: new FakeCatalogueAvailabilityTables(),
    priceBook: new FakePriceBookTables(),
    defaults: new FakeKitchenDefaultsTables(),
    notices: new FakePriceNoticeTables(),
    designs: new FakeHeldDesignTables(),
  };
}

/**
 * The one audit log's view of the sessions: the live session of a token hash in whichever organization holds it, as the
 * actor test's join reads `account_sessions` across the table. Which organization the actor belongs to is then judged
 * by the ledger's `organizationOfAccount`, so a session of the other organization is found here and refused there. It
 * asks `findLive` and nothing else, as the ledger does.
 */
function sessionsOfEveryOrganization(
  stores: ReadonlyMap<OrganizationId, FakeSessionStore>,
): LiveSessionLookup {
  return {
    findLive: async (request: SessionLookupRequest): Promise<SessionLookup> => {
      for (const store of stores.values()) {
        const found = await store.findLive(request);
        if (found.kind !== "none") return found;
      }
      return { kind: "none" };
    },
  };
}

/**
 * The stand-in for the Neon world's `($1::bigint + $2)::text`, which raises "bigint out of range" past the widest
 * revision; a contract never does this arithmetic itself.
 */
function revisionAfter(revision: string, steps: number): string {
  const after = BigInt(revision) + BigInt(steps);
  if (after > WIDEST_BIGINT) throw new Error("bigint out of range");
  return String(after);
}

/**
 * A probe the fake accepts for an item. The fake counts the items its designs were planted as using and reads no fact a
 * probe carries, so the facts here are placeholders of the right shape: a fallback of false, no build ids, and a
 * predicate that is never asked.
 */
export function probeTheFakeAccepts(item: ItemRef): ItemUsageProbe {
  switch (item.kind) {
    case "material":
    case "hardware":
      return { via: "settings-tier", item, isFallback: false };
    case "accessory":
      return { via: "placed-bodies", item, buildIds: [] };
    case "finish":
    case "handle":
      return { via: "migrated-design", item, isUsedBy: () => false };
  }
}
