import {
  FakeStaffKitchenActionsStore,
  FakeStaffKitchenActionsTables,
  type ActionAccountDirectory,
  type HeldActionKitchen,
  type OrganizationId,
  type StaffKitchenActionsStore,
} from "@lemnaria/persistence";

import {
  DRIVER_FAILURE_MARKER,
  accountRequest,
  aDesignId,
  currentAccountWorld,
  type AccountRequestInit,
} from "./account-world";
import { LEMNARIA_ORGANIZATION_ID } from "./lemnaria-organization";
import {
  SENT_AT,
  signedInAs,
  staffWorldOf,
  type SignedInStaff,
  type StaffCaller,
} from "./staff-world";

// The staff write routes' world for a test: the persistence package's staff actions store fake, joined
// to the account world's sessions and to the staff world's audit store the way the database joins them (the actor is the
// account of the live session the cookie names, and the audit row commits with the change or not at all). A test mocks
// the instance module with `staffKitchenActionsStoreModule()` and calls `freshStaffActionsWorld()` after
// `freshAccountWorld()` and `freshStaffWorld()`. Every store method a route calls is recorded. That world is
// Lemnaria's; `freshStaffActionsWorldOfOrganization` makes another organization's over the same database (after
// `freshStaffWorldOfOrganization` has made its audit store), so a test can tell a store that saw only its own rows from
// one that saw both.

export interface StaffActionsWorld {
  /** The organization this world's port answers for; the getter is asked for it. */
  readonly organization: OrganizationId;
  readonly store: FakeStaffKitchenActionsStore;
  readonly port: StaffKitchenActionsStore;
  /** Every store method the route called, in order, as `actions.addNote`, `actions.setStatus` or `actions.unhide`. */
  readonly calls: string[];
  /** Makes the three methods reject with `DRIVER_FAILURE_MARKER`. */
  failStore: boolean;
  /** Each staff member the test signed in, by account id, as the author and changer of a row resolves. */
  readonly directory: Map<string, { email: string; name: string | null }>;
}

let current: StaffActionsWorld | undefined;
let tables: FakeStaffKitchenActionsTables | undefined;
const worldsByOrganization = new Map<OrganizationId, StaffActionsWorld>();

export function currentStaffActionsWorld(): StaffActionsWorld {
  if (current === undefined) {
    throw new Error(
      "No staff actions world: call freshStaffActionsWorld() in beforeEach",
    );
  }
  return current;
}

/** Lemnaria's world over a database of its own; a world of another organization shares that database. */
export function freshStaffActionsWorld(): StaffActionsWorld {
  tables = new FakeStaffKitchenActionsTables();
  worldsByOrganization.clear();
  current = buildActionsWorld(LEMNARIA_ORGANIZATION_ID);
  return current;
}

/** Another organization's world over the same database as Lemnaria's: its port sees only its own rows. */
export function freshStaffActionsWorldOfOrganization(
  organization: OrganizationId,
): StaffActionsWorld {
  currentStaffActionsWorld();
  return buildActionsWorld(organization);
}

/** The world a getter's organization stands for. An organization with none is a getter asked for the wrong tenant. */
export function staffActionsWorldOf(
  organization: OrganizationId,
): StaffActionsWorld {
  const world = worldsByOrganization.get(organization);
  if (world === undefined) {
    throw new Error(
      `No staff actions world for organization ${String(organization)}: call freshStaffActionsWorldOfOrganization for it first`,
    );
  }
  return world;
}

function buildActionsWorld(organization: OrganizationId): StaffActionsWorld {
  const { sessions, now } = currentAccountWorld();
  const directory: StaffActionsWorld["directory"] = new Map();
  const accounts: ActionAccountDirectory = {
    accountOf: (accountId) => directory.get(accountId),
  };
  const store = new FakeStaffKitchenActionsStore(
    organization,
    {
      now,
      sessions,
      audit: staffWorldOf(organization).audit,
      directory: accounts,
    },
    tables,
  );
  const calls: string[] = [];
  const world: StaffActionsWorld = {
    organization,
    store,
    calls,
    failStore: false,
    directory,
    port: {
      addNote: (request) => {
        calls.push("actions.addNote");
        return world.failStore ? failure() : store.addNote(request);
      },
      setStatus: (request) => {
        calls.push("actions.setStatus");
        return world.failStore ? failure() : store.setStatus(request);
      },
      unhide: (request) => {
        calls.push("actions.unhide");
        return world.failStore ? failure() : store.unhide(request);
      },
    },
  };
  worldsByOrganization.set(organization, world);
  return world;
}

export function staffKitchenActionsStoreModule() {
  return {
    getStaffKitchenActionsStore: (organization: OrganizationId) =>
      staffActionsWorldOf(organization).port,
  };
}

function failure(): Promise<never> {
  return Promise.reject(new Error(DRIVER_FAILURE_MARKER));
}

/** A signed-in account of the role whose address and name the store resolves for the rows it writes. */
export async function signedInStaffNamed(
  caller: StaffCaller,
  email: string,
  name: string | null = "Staff Name",
): Promise<SignedInStaff> {
  const staff = await signedInAs(caller, email);
  for (const world of worldsByOrganization.values()) {
    world.directory.set(staff.account.id, { email, name });
  }
  return staff;
}

export interface ActionKitchenFixture extends Partial<HeldActionKitchen> {
  /** The sent mark set, unless the caller says otherwise. */
  readonly isSent?: boolean;
}

/** A kitchen the store can write on: sent, visible and owned by an account unless the caller says otherwise. */
export function plantActionKitchen(
  fixture: ActionKitchenFixture = {},
): HeldActionKitchen {
  return plantActionKitchenIn(currentStaffActionsWorld(), fixture);
}

/** The same kitchen, planted in the organization of the world it is given. */
export function plantActionKitchenIn(
  world: StaffActionsWorld,
  fixture: ActionKitchenFixture = {},
): HeldActionKitchen {
  const { isSent = true, ...fields } = fixture;
  const kitchen: HeldActionKitchen = {
    id: aDesignId(),
    accountId: aDesignId(),
    sentAt: isSent ? SENT_AT : null,
    isHidden: false,
    isDeletedByClient: false,
    ...fields,
  };
  world.store.plantKitchen(kitchen);
  return kitchen;
}

// ---------------------------------------------------------------------------------------------------------------------
// Requests

type WriteRequestInit = Omit<AccountRequestInit, "method">;

const SOME_NETWORK = { "x-forwarded-for": "192.0.2.10" };

function writeRequest(
  path: string,
  method: string,
  init: WriteRequestInit,
): ReturnType<typeof accountRequest> {
  return accountRequest(path, {
    ...init,
    method,
    headers: { ...SOME_NETWORK, ...init.headers },
  });
}

export function noteRequest(id: string, init: WriteRequestInit = {}) {
  return writeRequest(`/api/staff/kitchens/${id}/notes`, "POST", init);
}

export function statusRequest(id: string, init: WriteRequestInit = {}) {
  return writeRequest(`/api/staff/kitchens/${id}/status`, "PUT", init);
}

/** The browser's unhide: a POST with an empty JSON object, since the route asks for a JSON media type. */
export function unhideRequest(id: string, init: WriteRequestInit = {}) {
  return writeRequest(`/api/staff/kitchens/${id}/unhide`, "POST", {
    ...init,
    json: init.json ?? {},
  });
}
