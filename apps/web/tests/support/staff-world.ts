import {
  FakeStaffAuditStore,
  FakeStaffAuditTables,
  FakeStaffKitchenReader,
  FakeStaffKitchenReaderTables,
  type OrganizationId,
  type PlantedStaffAccount,
  type PlantedStaffKitchen,
  type StaffAuditStore,
  type StaffKitchenReader,
} from "@lemnaria/persistence";

import {
  DRIVER_FAILURE_MARKER,
  aDesign,
  aDesignId,
  currentAccountWorld,
  seedSession,
  seedUnverifiedAccount,
  seedVerifiedAccount,
  type SeededAccount,
  type SeededSession,
} from "./account-world";
import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";

// The staff read routes' world for a test: the persistence package's staff reader and audit store fakes, joined to the
// account world's sessions the way the database joins them (the audit row's actor is the account of the live session
// the cookie names). A test mocks the two instance modules with the `...Module()` factories below and calls
// `freshStaffWorld()` after `freshAccountWorld()`. Every port call is recorded, and the audit store can be told to
// fail or to lose its session, so a test can tell an audit failure from a success.

export type AuditBehaviour =
  | "commit"
  /** The write fails with a driver-shaped error carrying `DRIVER_FAILURE_MARKER`. */
  | "reject"
  /** The sessions of `signedOutAccountId` end after the route read them and before the row is written. */
  | "lose-session";

export interface StaffWorld {
  /** The organization this world's ports answer for; the getters are asked for it. */
  readonly organization: OrganizationId;
  readonly reader: FakeStaffKitchenReader;
  readonly audit: FakeStaffAuditStore;
  readonly readerPort: StaffKitchenReader;
  readonly auditPort: StaffAuditStore;
  /** Every port method the route called, in order, as `reader.listPage`, `reader.countChanged`, `reader.readOne` or `audit.record`. */
  readonly calls: string[];
  auditBehaviour: AuditBehaviour;
  /** Makes the reader's three methods reject with `DRIVER_FAILURE_MARKER`. */
  failReader: boolean;
  /** The account whose sessions `lose-session` ends. */
  signedOutAccountId: string | undefined;
}

let current: StaffWorld | undefined;

export function currentStaffWorld(): StaffWorld {
  if (current === undefined) {
    throw new Error("No staff world: call freshStaffWorld() in beforeEach");
  }
  return current;
}

/** Lemnaria's world over a database of its own; a world of another organization shares that database. */
export function freshStaffWorld(): StaffWorld {
  database = {
    readerTables: new FakeStaffKitchenReaderTables(),
    auditTables: new FakeStaffAuditTables(),
  };
  worldsByOrganization.clear();
  current = buildStaffWorld(LEMNARIA_ORGANIZATION_ID);
  return current;
}

function buildStaffWorld(organization: OrganizationId): StaffWorld {
  const { sessions, now } = currentAccountWorld();
  const { readerTables, auditTables } = currentStaffDatabase();
  const reader = new FakeStaffKitchenReader(organization, {}, readerTables);
  const audit = new FakeStaffAuditStore(
    organization,
    {
      sessions,
      now,
      directory: {
        accountOf: () => undefined,
        presetOf: () => undefined,
        // Only what the page needs to tell a sent kitchen from an unsent one; a client is never resolved.
        designOf: (designId) => {
          const row = readerTables.kitchens.get(designId);
          if (row === undefined || row.organizationId !== organization) {
            return undefined;
          }
          return {
            name: row.held.name,
            ownerAccountId: null,
            isDeletedByClient: row.held.isDeletedByClient,
            isSent: row.held.sentAt !== null,
          };
        },
      },
    },
    auditTables,
  );
  const calls: string[] = [];
  const world: StaffWorld = {
    organization,
    reader,
    audit,
    calls,
    auditBehaviour: "commit",
    failReader: false,
    signedOutAccountId: undefined,
    readerPort: {
      listPage: (query, visibility) => {
        calls.push("reader.listPage");
        return world.failReader
          ? failure()
          : reader.listPage(query, visibility);
      },
      countChanged: () => {
        calls.push("reader.countChanged");
        return world.failReader ? failure() : reader.countChanged();
      },
      readOne: (designId, visibility) => {
        calls.push("reader.readOne");
        return world.failReader
          ? failure()
          : reader.readOne(designId, visibility);
      },
    },
    auditPort: {
      record: (record) => {
        calls.push("audit.record");
        return recordWith(world, record);
      },
      page: (request, visibility) => audit.page(request, visibility),
    },
  };
  worldsByOrganization.set(organization, world);
  return world;
}

export function staffKitchenReaderModule() {
  return {
    getStaffKitchenReader: (organization: OrganizationId) =>
      staffWorldOf(organization).readerPort,
  };
}

export function staffAuditStoreModule() {
  return {
    getStaffAuditStore: (organization: OrganizationId) =>
      staffWorldOf(organization).auditPort,
  };
}

function failure(): Promise<never> {
  return Promise.reject(new Error(DRIVER_FAILURE_MARKER));
}

async function recordWith(
  world: StaffWorld,
  record: Parameters<StaffAuditStore["record"]>[0],
): Promise<void> {
  switch (world.auditBehaviour) {
    case "reject":
      return failure();
    case "lose-session":
      await endSessionsOf(world.signedOutAccountId);
      return world.audit.record(record);
    case "commit":
      return world.audit.record(record);
  }
}

async function endSessionsOf(accountId: string | undefined): Promise<void> {
  if (accountId === undefined) throw new Error("lose-session names no account");
  await currentAccountWorld().sessions.revokeAllForAccount(accountId);
}

// ---------------------------------------------------------------------------------------------------------------------
// Staff, clients and kitchens

export interface StaffCaller {
  readonly role: "client" | "operator" | "administrator";
  /** `false` for an account that has not confirmed its address. */
  readonly isVerified?: false;
}

export interface SignedInStaff {
  readonly account: SeededAccount;
  readonly session: SeededSession;
}

/** A signed-in account of the role, its address confirmed unless the caller says it is not. */
export async function signedInAs(
  caller: StaffCaller,
  email = `${caller.role}@example.test`,
): Promise<SignedInStaff> {
  const { accounts } = currentAccountWorld();
  const isUnverified = caller.isVerified === false;
  const account = isUnverified
    ? await seedUnverifiedAccount(email)
    : await seedVerifiedAccount({ email, role: caller.role });
  if (isUnverified) accounts.setRoleOf(account.id, caller.role);
  return { account, session: await seedSession(account) };
}

/** The session cookie of a signed-in administrator whose address is confirmed. */
export async function administratorCookie(
  email = "administrator@example.test",
): Promise<string> {
  const { session } = await signedInAs({ role: "administrator" }, email);
  return session.cookie;
}

export interface PlantedClient extends PlantedStaffAccount {
  readonly postalAddress: string;
}

/** A client the reader can join. Its id has the shape of a real account id, which the audit row's subject requires. */
export function plantClient(
  fields: Partial<Omit<PlantedStaffAccount, "id">> = {},
): PlantedClient {
  const id = aDesignId();
  const client = {
    id,
    email: `client-${id.slice(0, 6).toLowerCase()}@example.test`,
    name: "Ana Client",
    phone: "+37369000000",
    address: "Strada Secreta 7, Chisinau",
    ...fields,
  };
  currentStaffWorld().reader.plantAccount(client);
  return { ...client, postalAddress: "Strada Secreta 7, Chisinau" };
}

export const SENT_AT = new Date("2026-10-18T09:00:00.000Z");
export const UPDATED_AT = new Date("2026-10-19T12:00:00.000Z");

export interface KitchenFixture extends Partial<PlantedStaffKitchen> {
  /** A kitchen the sent mark was set on. */
  readonly isSent?: boolean;
}

/** A kitchen with its own id, a readable document, sent unless the caller says otherwise. */
export function plantKitchen(
  fixture: KitchenFixture = {},
): PlantedStaffKitchen {
  const { isSent = true, ...fields } = fixture;
  if (fixture.isSent !== undefined && fixture.sentAt !== undefined) {
    throw new Error("plantKitchen: name isSent or sentAt, not both");
  }
  const id = fields.id ?? aDesignId();
  const kitchen: PlantedStaffKitchen = {
    id,
    name: null,
    design: aDesign(id.slice(0, 4)),
    accountId: null,
    sentAt: isSent ? SENT_AT : null,
    updatedAt: UPDATED_AT,
    isHidden: false,
    isDeletedByClient: false,
    ...fields,
  };
  currentStaffWorld().reader.plantKitchen(kitchen);
  return kitchen;
}

// ---------------------------------------------------------------------------------------------------------------------
// One world per organization, over one database

interface StaffDatabase {
  readonly readerTables: FakeStaffKitchenReaderTables;
  readonly auditTables: FakeStaffAuditTables;
}

let database: StaffDatabase | undefined;
const worldsByOrganization = new Map<OrganizationId, StaffWorld>();

function currentStaffDatabase(): StaffDatabase {
  if (database === undefined) {
    throw new Error("No staff world: call freshStaffWorld() in beforeEach");
  }
  return database;
}

/** The world a getter's organization stands for. An organization with none is a getter asked for the wrong tenant. */
export function staffWorldOf(organization: OrganizationId): StaffWorld {
  const world = worldsByOrganization.get(organization);
  if (world === undefined) {
    throw new Error(
      `No staff world for organization ${String(organization)}: call freshStaffWorldOfOrganization for it first`,
    );
  }
  return world;
}

/** Another organization's world over the same database as Lemnaria's: its ports see only its own rows. */
export function freshStaffWorldOfOrganization(
  organization: OrganizationId,
): StaffWorld {
  currentStaffWorld();
  return buildStaffWorld(organization);
}
