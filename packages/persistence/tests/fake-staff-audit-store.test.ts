import { randomBytes } from "node:crypto";

import { nanoid } from "nanoid";
import { describe, expect, it } from "vitest";

import { FakeSessionStore } from "../src/fake-session-store.js";
import {
  FakeStaffAuditStore,
  FakeStaffAuditTables,
} from "../src/fake-staff-audit-store.js";
import type {
  StaffAuditDirectory,
  StaffAuditDirectoryPreset,
} from "../src/fake-staff-audit-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { StaffAuditStoreError } from "../src/staff-audit-store.js";
import type { StaffAuditRecord } from "../src/staff-audit-store.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import {
  describeStaffAuditStoreContract,
  describeStaffAuditStoreTwoOrganizationContract,
} from "./support/staff-audit-store-contract.js";
import type {
  ClientAccount,
  Kitchen,
  OrganizationAuditWorld,
  StaffMember,
} from "./support/staff-audit-store-contract.js";

const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const IDLE_LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

interface HeldAccount {
  readonly email: string;
  readonly name: string | null;
  readonly role: "client" | "operator";
}

interface HeldDesign {
  readonly name: string | null;
  readonly ownerAccountId: string | null;
  readonly isDeletedByClient: boolean;
  readonly isSent: boolean;
}

/**
 * The fake store of one organization with that organization's fake session store and small tables behind it, as the
 * contract's world. Worlds given the same `tables` are two organizations of one database.
 */
function newFakeWorld(
  organizationId: OrganizationId = FAKE_ORGANIZATION_A,
  tables: FakeStaffAuditTables = new FakeStaffAuditTables(),
): OrganizationAuditWorld & {
  readonly fake: FakeStaffAuditStore;
  readonly sessions: FakeSessionStore;
  readonly presets: Map<string, StaffAuditDirectoryPreset>;
} {
  const now = () => new Date("2026-10-21T09:00:00.000Z");
  const accounts = new Map<string, HeldAccount>();
  const designs = new Map<string, HeldDesign>();
  const presets = new Map<string, StaffAuditDirectoryPreset>();
  const sessions = new FakeSessionStore(organizationId, {
    now,
    accountOf: (accountId) => {
      const held = accounts.get(accountId);
      return held === undefined
        ? undefined
        : {
            id: accountId,
            email: held.email,
            role: held.role,
            isEmailVerified: true,
          };
    },
    passwordHashOf: (accountId) =>
      accounts.has(accountId) ? PASSWORD_HASH : undefined,
    passwordChangedAtOf: (accountId) =>
      accounts.has(accountId)
        ? new Date("2026-01-01T00:00:00.000Z")
        : undefined,
  });
  const directory: StaffAuditDirectory = {
    accountOf: (accountId) => accounts.get(accountId),
    designOf: (designId) => designs.get(designId),
    presetOf: (presetId) => presets.get(presetId),
  };
  const fake = new FakeStaffAuditStore(
    organizationId,
    { now, sessions, directory },
    tables,
  );

  async function signedIn(): Promise<StaffMember> {
    const accountId = nanoid();
    const email = `staff-${accountId}@example.invalid`;
    accounts.set(accountId, { email, name: "Staff Name", role: "operator" });
    const sessionTokenHash = randomBytes(32).toString("hex");
    await sessions.create({
      tokenHash: sessionTokenHash,
      accountId,
      expectedPasswordHash: PASSWORD_HASH,
      absoluteExpiresAt: new Date(now().getTime() + SESSION_LIFETIME_MS),
    });
    return {
      accountId,
      email,
      name: "Staff Name",
      sessionTokenHash,
      idleLifetimeSeconds: IDLE_LIFETIMES,
    };
  }

  return {
    fake,
    sessions,
    presets,
    store: fake,
    aStaffMember: signedIn,
    async aStaffMemberWhoseSessionIsRevoked() {
      const member = await signedIn();
      await sessions.revoke(member.sessionTokenHash);
      return member;
    },
    aClient(): Promise<ClientAccount> {
      const accountId = nanoid();
      const email = `client-${accountId}@example.invalid`;
      accounts.set(accountId, { email, name: null, role: "client" });
      return Promise.resolve({ accountId, email });
    },
    aKitchen({
      client,
      name,
      isDeletedByClient = false,
      isSent = false,
    }): Promise<Kitchen> {
      const designId = nanoid();
      designs.set(designId, {
        name,
        ownerAccountId: client?.accountId ?? null,
        isDeletedByClient,
        isSent,
      });
      return Promise.resolve({ designId, name, client });
    },
    plantEvent(event) {
      const id = event.id ?? nanoid();
      fake.plant({
        id,
        occurredAt: event.occurredAt,
        actorAccountId: event.actorAccountId,
        action: event.action,
        designId: event.designId ?? null,
        subjectAccountId: event.subjectAccountId ?? null,
        detail: event.detail ?? null,
      });
      return Promise.resolve(id);
    },
    storedEventsOf(actorAccountId) {
      return Promise.resolve(
        fake
          .heldEvents()
          .filter((event) => event.actorAccountId === actorAccountId)
          .map((event) => ({
            id: event.id,
            actorAccountId: event.actorAccountId,
            action: event.action,
            designId: event.designId,
            subjectAccountId: event.subjectAccountId,
            isDetailSqlNull: event.detail === null,
            detail: event.detail,
          })),
      );
    },
    removeAccount(accountId) {
      accounts.delete(accountId);
      return Promise.resolve();
    },
    aPreset(typedName) {
      const presetId = nanoid();
      presets.set(presetId, {
        typedName,
        shape: "linear",
        wallsMm: [3000],
        finish: null,
      });
      return Promise.resolve(presetId);
    },
    everyStoredEvent() {
      return Promise.resolve(fake.heldEvents());
    },
  };
}

describeStaffAuditStoreContract("FakeStaffAuditStore", () =>
  Promise.resolve(newFakeWorld()),
);

describeStaffAuditStoreTwoOrganizationContract("FakeStaffAuditStore", () => {
  const tables = new FakeStaffAuditTables();
  return Promise.resolve({
    a: newFakeWorld(FAKE_ORGANIZATION_A, tables),
    b: newFakeWorld(FAKE_ORGANIZATION_B, tables),
  });
});

describe("FakeStaffAuditStore.stage, the seam for a store that commits its audit row with its own write", () => {
  function recordOf(member: StaffMember): StaffAuditRecord {
    return {
      sessionTokenHash: member.sessionTokenHash,
      idleLifetimeSeconds: member.idleLifetimeSeconds,
      entry: { action: "note-added", detail: null },
      designId: nanoid(),
      subjectAccountId: null,
    };
  }

  it("writes nothing until the staged row is committed", async () => {
    const world = newFakeWorld();
    const member = await world.aStaffMember();

    const staged = await world.fake.stage(recordOf(member));

    expect(world.fake.heldEvents()).toHaveLength(0);
    staged.commit();
    expect(world.fake.heldEvents()).toHaveLength(1);
  });

  it("writes a staged row once, however often it is committed", async () => {
    const world = newFakeWorld();
    const member = await world.aStaffMember();
    const staged = await world.fake.stage(recordOf(member));

    staged.commit();
    staged.commit();

    expect(world.fake.heldEvents()).toHaveLength(1);
  });

  it("refuses at staging, before the caller's own write, when the session is not live", async () => {
    const world = newFakeWorld();
    const member = await world.aStaffMemberWhoseSessionIsRevoked();

    const failure = await rejectionOf(world.fake.stage(recordOf(member)));

    expect(failure).toBeInstanceOf(StaffAuditStoreError);
    expect((failure as StaffAuditStoreError).failure).toBe("not-recorded");
  });
});

describe("FakeStaffAuditStore.plant", () => {
  it("refuses a row the table would refuse, an action outside its shape included", async () => {
    const world = newFakeWorld();
    const member = await world.aStaffMember();

    expect(() => {
      world.fake.plant({
        id: nanoid(),
        occurredAt: new Date(),
        actorAccountId: member.accountId,
        action: "Not Shaped",
        designId: null,
        subjectAccountId: null,
        detail: null,
      });
    }).toThrow("planted audit row");
  });
});

describe("FakeStaffAuditStore: the preset a preset row names", () => {
  const PRESET_ID = "P".repeat(21);
  const A_LIVE_PRESET: StaffAuditDirectoryPreset = {
    typedName: null,
    shape: "linear",
    wallsMm: [3600],
    finish: { kind: "palette-entry", entryId: "pal.antracit" },
  };

  async function pageAfterPlanting(
    detail: Record<string, unknown>,
    held: StaffAuditDirectoryPreset | undefined,
  ) {
    const world = newFakeWorld();
    const member = await world.aStaffMember();
    if (held !== undefined) world.presets.set(PRESET_ID, held);
    await world.plantEvent({
      occurredAt: new Date("2026-11-15T09:00:00.000Z"),
      actorAccountId: member.accountId,
      action: "preset-hidden",
      detail,
    });
    return world.fake.page(
      {
        actorAccountId: member.accountId,
        action: null,
        occurredFrom: null,
        occurredBefore: null,
        page: 1,
      },
      "sent-or-owned",
    );
  }

  it("has a null name and no facts once the preset is deleted", async () => {
    const page = await pageAfterPlanting({ presetId: PRESET_ID }, undefined);

    expect(page.events[0]?.preset).toEqual({
      id: PRESET_ID,
      name: null,
      nameFacts: null,
    });
  });

  it("is the typed name while the preset exists and the name may be shown", async () => {
    const page = await pageAfterPlanting(
      { presetId: PRESET_ID },
      { ...A_LIVE_PRESET, typedName: "Typed name B" },
    );

    expect(page.events[0]?.preset).toEqual({
      id: PRESET_ID,
      name: "Typed name B",
      nameFacts: null,
    });
  });

  it("is the generated name's facts for a preset nobody named, or whose typed name may not be shown", async () => {
    for (const typedName of [null, " padded ", "a".repeat(81)]) {
      const page = await pageAfterPlanting(
        { presetId: PRESET_ID },
        { ...A_LIVE_PRESET, typedName },
      );

      expect(page.events[0]?.preset).toEqual({
        id: PRESET_ID,
        name: null,
        nameFacts: {
          shape: "linear",
          wallsMm: [3600],
          finish: { kind: "palette-entry", entryId: "pal.antracit" },
        },
      });
    }
  });

  it.each([
    ["a shape outside the three", { shape: "round" }],
    ["a wall that is not a whole number", { wallsMm: [3600.5] }],
    ["a wall that is text", { wallsMm: ["3600"] }],
  ])(
    "has a null name and no facts for a preset held with %s, typed name or not",
    async (_label, unusable) => {
      const page = await pageAfterPlanting(
        { presetId: PRESET_ID },
        { ...A_LIVE_PRESET, typedName: "Typed name B", ...unusable },
      );

      expect(page.events[0]?.preset).toEqual({
        id: PRESET_ID,
        name: null,
        nameFacts: null,
      });
    },
  );

  it("has a null name and no facts for a preset with no typed name and no wall at all", async () => {
    const page = await pageAfterPlanting(
      { presetId: PRESET_ID },
      { ...A_LIVE_PRESET, wallsMm: [] },
    );

    expect(page.events[0]?.preset).toEqual({
      id: PRESET_ID,
      name: null,
      nameFacts: null,
    });
  });

  it("names no preset for a row whose detail the domain refuses, even when that preset exists", async () => {
    const page = await pageAfterPlanting(
      { presetId: PRESET_ID, note: "x" },
      A_LIVE_PRESET,
    );

    expect(page.events[0]?.reading).toEqual({
      kind: "unrecognised",
      action: "preset-hidden",
    });
    expect(page.events[0]?.preset).toBeNull();
  });
});
