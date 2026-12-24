import { readFileSync } from "node:fs";

import {
  changeStaffDesignForTests,
  countStaffFixturesForTests,
  newStaffFixtureMarker,
  plantStaffAccountForTests,
  plantStaffAuditEventForTests,
  plantStaffDesignForTests,
  plantStaffNoteForTests,
  plantStaffRequestForTests,
  plantStaffRequestStateForTests,
  removeStaffFixturesForTests,
  type StaffFixtureCounts,
} from "@lemnaria/persistence";
import type {
  Design,
  RequestStatus,
  StaffAuditAction,
} from "@lemnaria/configurator-domain";
import { expect, type BrowserContext } from "@playwright/test";
import { createTranslator, type Messages } from "next-intl";

import { ACCOUNT_KIND } from "../../../src/lib/server/rate-limit/bucket-subject";
import {
  STAFF_AUDIT_PAGE_BY_ACCOUNT_POLICY,
  STAFF_KITCHEN_OPEN_BY_ACCOUNT_POLICY,
  STAFF_KITCHENS_LIST_BY_ACCOUNT_POLICY,
} from "../../../src/lib/server/rate-limit/limit-policy";
import { bucketKeyOfBlock, secretOfThisRun } from "./e2e-rate-limit-run";
import {
  mintSessionValue,
  sessionCookieOf,
  sessionTokenHashOf,
} from "./staff-session";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";

// A staff scenario on the test database for a spec to sign in to: accounts of each role holding a live session, and the
// kitchens, requests, statuses, notes and audit rows the staff screens read. Every row is planted and removed by
// `@lemnaria/persistence`'s staff fixtures under one marker; a spec plants its world in `beforeAll` and removes it in
// `afterAll`, which also proves nothing is left (`removeStaffWorld`).

/** The words of the Romanian screens, resolved from the same file the app reads, so a reworded label is not a typo here. */
const messages = JSON.parse(
  readFileSync(
    new URL("../../../src/messages/ro.json", import.meta.url),
    "utf8",
  ),
) as Messages;
const translator = createTranslator({ locale: "ro", messages });

export function romanian(
  key: string,
  values?: Readonly<Record<string, string | number>>,
): string {
  const translate = translator as unknown as (
    key: string,
    values?: Readonly<Record<string, string | number>>,
  ) => string;
  return translate(key, values);
}

/** `localhost` is the suite's own origin whatever its port; a cookie is host-only and carries no port. */
const SUITE_HOST_ORIGIN = "http://localhost";

export type StaffCookie = ReturnType<typeof sessionCookieOf>;

export interface WorldMember {
  readonly accountId: string;
  readonly email: string;
  readonly cookieValue: string;
  readonly cookie: StaffCookie;
}

/** What the shop was sent: the kitchen as it was then, and the total it was priced at. */
export interface SentCopySpec {
  readonly document: Design;
  readonly pricedTotalMinor?: number;
  /** The revision the request was sent at; the design's own when left out, which is the first. */
  readonly designRevision?: string;
}

export interface SentKitchenSpec {
  readonly name: string;
  readonly status?: RequestStatus;
  readonly notes?: readonly string[];
  readonly hasRequest?: boolean;
  /** Left out, the request holds no copy as sent and no total. */
  readonly sentCopy?: SentCopySpec;
  /** The kitchen is saved with this document before the request is made, so the request is sent at revision 2: the
   *  kitchen then reads as changed only once it is saved again. */
  readonly savedBeforeSending?: Design;
}

export interface StaffWorld {
  readonly marker: string;
  readonly operator: WorldMember;
  readonly administrator: WorldMember;
  readonly client: WorldMember;
  /** The counters the staff accounts' own requests fill; removed with the world. */
  readonly rateLimitKeys: readonly string[];
}

export async function plantStaffWorld(): Promise<StaffWorld> {
  const marker = newStaffFixtureMarker();
  const [operator, administrator, client] = await Promise.all([
    plantMember(marker, "operator"),
    plantMember(marker, "administrator"),
    plantMember(marker, "client"),
  ]);
  return {
    marker,
    operator,
    administrator,
    client,
    rateLimitKeys: [operator, administrator].flatMap(({ accountId }) =>
      STAFF_POLICIES.map((policy) =>
        bucketKeyOfBlock(secretOfThisRun(), policy.name, {
          kind: ACCOUNT_KIND,
          subject: accountId,
        }),
      ),
    ),
  };
}

const STAFF_POLICIES = [
  STAFF_KITCHENS_LIST_BY_ACCOUNT_POLICY,
  STAFF_KITCHEN_OPEN_BY_ACCOUNT_POLICY,
  STAFF_AUDIT_PAGE_BY_ACCOUNT_POLICY,
] as const;

async function plantMember(
  marker: string,
  role: "operator" | "administrator" | "client",
): Promise<WorldMember> {
  const cookieValue = mintSessionValue();
  const { accountId, email } = await plantStaffAccountForTests(marker, {
    organizationId: LEMNARIA_ORGANIZATION_ID,
    role,
    sessionTokenHash: sessionTokenHashOf(cookieValue),
  });
  return {
    accountId,
    email,
    cookieValue,
    cookie: sessionCookieOf(cookieValue, SUITE_HOST_ORIGIN),
  };
}

/** An administrator with a live session and nothing else, for a spec that needs a signed-in person and no staff screens. */
export interface SignedInAdministrator {
  readonly marker: string;
  readonly administrator: WorldMember;
}

/** The preset save is the administrator's alone (ADR 0172 decision 7), so a spec that saves a preset signs one in. */
export async function plantSignedInAdministrator(): Promise<SignedInAdministrator> {
  const marker = newStaffFixtureMarker();
  return { marker, administrator: await plantMember(marker, "administrator") };
}

/** Removes the administrator's rows and answers what is left, which a spec asserts is nothing. A design the person's
 *  browser minted holds no marker: the spec deletes those first, or the account row has them to wait for. */
export async function removeSignedInAdministrator(
  signedIn: SignedInAdministrator,
): Promise<StaffFixtureCounts> {
  await removeStaffFixturesForTests(signedIn.marker);
  return countStaffFixturesForTests(signedIn.marker);
}

/** Signs a browser context in as this person, as the server's own cookie would: it holds the cookie and nothing else. */
export async function signIn(
  context: BrowserContext,
  member: WorldMember,
): Promise<void> {
  await context.addCookies([member.cookie]);
}

/** Removes the world and says what it found: every figure must then be zero, or a row was left behind. */
export async function removeStaffWorld(world: StaffWorld): Promise<{
  readonly removed: StaffFixtureCounts;
  readonly left: StaffFixtureCounts;
}> {
  const scope = {
    rateLimitKeys: world.rateLimitKeys,
    organizationId: LEMNARIA_ORGANIZATION_ID,
  };
  const removed = await removeStaffFixturesForTests(world.marker, scope);
  const left = await countStaffFixturesForTests(world.marker, scope);
  console.log(
    `staff world ${world.marker}: removed ${JSON.stringify(removed)}; left ${JSON.stringify(left)}`,
  );
  // Removing and then counting with the same keys cannot show the keys are the server's: a wrong key removes nothing and
  // counts nothing. Every world's staff asked the server for a page, so the server's counters for them must have been found.
  expect(
    removed.rateLimitCounters,
    "the staff accounts' counters were found under the keys computed here, so they are the server's",
  ).toBeGreaterThan(0);
  return { removed, left };
}

export const NOTHING_LEFT: StaffFixtureCounts = Object.freeze({
  designNotes: 0,
  designRequestStates: 0,
  staffAuditEvents: 0,
  contactSubmissions: 0,
  designShareLinks: 0,
  designStaffSeen: 0,
  designs: 0,
  accountSessions: 0,
  accountEmailTokens: 0,
  accounts: 0,
  rateLimitCounters: 0,
});

/** A sent kitchen of the world's client, with the request, the status and the notes the spec names; answers its id. */
export async function plantSentKitchen(
  world: StaffWorld,
  spec: SentKitchenSpec,
): Promise<string> {
  const designId = await plantStaffDesignForTests(world.marker, {
    organizationId: LEMNARIA_ORGANIZATION_ID,
    kind: "visible",
    ownerAccountId: world.client.accountId,
    name: spec.name,
  });
  if (spec.savedBeforeSending !== undefined) {
    await saveKitchenAgain(world, designId, spec.savedBeforeSending);
  }
  if (spec.hasRequest ?? true) {
    await plantStaffRequestForTests(world.marker, {
      organizationId: LEMNARIA_ORGANIZATION_ID,
      designId,
      ...(spec.sentCopy === undefined
        ? {}
        : {
            sentDocument: spec.sentCopy.document,
            ...(spec.sentCopy.pricedTotalMinor === undefined
              ? {}
              : { pricedTotalMinor: spec.sentCopy.pricedTotalMinor }),
            ...(spec.sentCopy.designRevision === undefined
              ? {}
              : { designRevision: spec.sentCopy.designRevision }),
          }),
    });
  }
  if (spec.status !== undefined) {
    await plantStaffRequestStateForTests(world.marker, {
      organizationId: LEMNARIA_ORGANIZATION_ID,
      designId,
      status: spec.status,
      changedByAccountId: world.operator.accountId,
    });
  }
  for (const body of spec.notes ?? []) {
    await plantStaffNoteForTests(world.marker, {
      organizationId: LEMNARIA_ORGANIZATION_ID,
      designId,
      authorAccountId: world.operator.accountId,
      body,
    });
  }
  return designId;
}

/** The client saves the kitchen again: its revision moves past the request's, so staff read it as changed. */
export function saveKitchenAgain(
  world: StaffWorld,
  designId: string,
  document?: Design,
): Promise<void> {
  return changeStaffDesignForTests(world.marker, {
    designId,
    ...(document === undefined ? {} : { document }),
  });
}

/** A kitchen the client hid or deleted, or a draft no account holds. */
export function plantOtherKitchen(
  world: StaffWorld,
  kind: "hidden" | "client-deleted" | "visitor-draft",
  name: string,
): Promise<string> {
  return plantStaffDesignForTests(world.marker, {
    organizationId: LEMNARIA_ORGANIZATION_ID,
    kind,
    ...(kind === "visitor-draft"
      ? {}
      : { ownerAccountId: world.client.accountId }),
    name,
  });
}

/** An audit row of a staff member, for a kitchen when the action names one. */
export function plantAuditRow(
  world: StaffWorld,
  spec: {
    readonly actor: WorldMember;
    readonly action: StaffAuditAction;
    readonly designId?: string;
    /** The client whose kitchen it is, as the application records it for an action on a kitchen. */
    readonly subject?: WorldMember;
  },
): Promise<string> {
  return plantStaffAuditEventForTests(world.marker, {
    organizationId: LEMNARIA_ORGANIZATION_ID,
    actorAccountId: spec.actor.accountId,
    action: spec.action,
    ...(spec.designId === undefined ? {} : { designId: spec.designId }),
    ...(spec.subject === undefined
      ? {}
      : { subjectAccountId: spec.subject.accountId }),
  });
}

export function countOf(world: StaffWorld): Promise<StaffFixtureCounts> {
  return countStaffFixturesForTests(world.marker, {
    rateLimitKeys: world.rateLimitKeys,
    organizationId: LEMNARIA_ORGANIZATION_ID,
  });
}

export const OPERATOR_OPENED_ROWS = 24;
export const OPERATOR_LISTED_ROWS = 6;
export const ADMINISTRATOR_NOTE_ROWS = 2;

/**
 * The audit log of a scenario: the operator opened a kitchen 24 times and listed the kitchens 6 times, and the administrator
 * then added a note twice, each planted after the one before so the administrator's rows are the newest. Thirty rows are
 * the operator's, more than a page of either width.
 */
export async function plantAuditScenario(world: StaffWorld): Promise<void> {
  const designId = await plantSentKitchen(world, {
    name: `${world.marker} jurnal`,
    status: "new",
  });
  for (let row = 0; row < OPERATOR_OPENED_ROWS; row += 1) {
    await plantAuditRow(world, {
      actor: world.operator,
      action: "kitchen-opened",
      designId,
      subject: world.client,
    });
  }
  for (let row = 0; row < OPERATOR_LISTED_ROWS; row += 1) {
    await plantAuditRow(world, {
      actor: world.operator,
      action: "kitchens-listed",
    });
  }
  for (let row = 0; row < ADMINISTRATOR_NOTE_ROWS; row += 1) {
    await plantAuditRow(world, {
      actor: world.administrator,
      action: "note-added",
      designId,
      subject: world.client,
    });
  }
}
