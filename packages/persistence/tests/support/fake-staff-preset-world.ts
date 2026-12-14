import { randomBytes } from "node:crypto";

import { nanoid } from "nanoid";

import { FakeSessionStore } from "../../src/fake-session-store.js";
import { FakeStaffAuditStore } from "../../src/fake-staff-audit-store.js";
import {
  FakeStaffPresetStore,
  FakeStaffPresetTables,
} from "../../src/fake-staff-preset-store.js";
import type { HeldStaffPreset } from "../../src/fake-staff-preset-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import { wallsInColumnOrder } from "../../src/staff-audit-store.js";
import type { StoredPresetNameColumns } from "../../src/staff-audit-store.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./fake-organizations.js";
import { forcedEventId } from "./forced-event-id.js";
import type { DeadSessionKind } from "./qa-m13-w1b-attack-contract.js";
import {
  A_PNG,
  FAKE_CLOCK_MS,
  IDLE_LIFETIMES,
  IDLE_PAST_THE_OPERATOR_LIFETIME_MS,
  ONE_HOUR_MS,
  ONE_MINUTE_MS,
  PASSWORD_HASH,
  SESSION_LIFETIME_MS,
  WALLS_OF,
  createdAtOfRank,
} from "./staff-preset-fixtures.js";
import type { PresetSpec, StaffMember } from "./staff-preset-store-contract.js";
import type { CrossOrganizationWorld } from "./staff-preset-cross-organization-contract.js";

export interface FakeStaffPresetWorld extends CrossOrganizationWorld {
  readonly fake: FakeStaffPresetStore;
  /** The audit log the fake commits its rows to; it names a preset from the rows the fake holds. */
  readonly audit: FakeStaffAuditStore;
  readonly tables: FakeStaffPresetTables;
  rival(): FakeStaffPresetWorld;
}

const RIVAL_FIRST_AGE_RANK = 1_000;

export interface FakeWorldOptions {
  /** Organization A of the fakes unless a test binds the world to another. */
  readonly organizationId?: OrganizationId;
  /** Pass another world's tables to be a second organization of the same database. */
  readonly tables?: FakeStaffPresetTables;
}

function nameColumnsOf(held: HeldStaffPreset): StoredPresetNameColumns {
  const { aMm, bMm, cMm } = held.walls;
  return {
    typedName: held.typedName ?? null,
    shape: held.shape,
    wallsMm: wallsInColumnOrder([aMm, bMm, cMm]),
    finish: held.finish ?? null,
  };
}

function columnsButStatusAndPosition(held: HeldStaffPreset): string {
  return JSON.stringify({
    id: held.id,
    shape: held.shape,
    walls: held.walls,
    heightMm: held.heightMm,
    typedName: held.typedName ?? null,
    thumbnail: [...held.thumbnail],
    thumbnailType: held.thumbnailType,
    createdAt: held.createdAt.toISOString(),
  });
}

/**
 * The fake with the fake session store behind it, as the contracts' world, for one organization. Its sessions are its
 * own: a staff member of the rival organization holds a token this world's session store has never seen.
 */
export function newFakeStaffPresetWorld({
  organizationId = FAKE_ORGANIZATION_A,
  tables = new FakeStaffPresetTables(),
}: FakeWorldOptions = {}): FakeStaffPresetWorld {
  const accounts = new Set<string>();
  const passwordChangedAt = new Map<string, Date>();
  let clockMs = FAKE_CLOCK_MS;
  const sessions = new FakeSessionStore(FAKE_ORGANIZATION_A, {
    now: () => new Date(clockMs),
    accountOf: (accountId) =>
      accounts.has(accountId)
        ? {
            id: accountId,
            email: `${accountId}@example.invalid`,
            role: "operator",
            isEmailVerified: true,
          }
        : undefined,
    passwordHashOf: (accountId) =>
      accounts.has(accountId) ? PASSWORD_HASH : undefined,
    passwordChangedAtOf: (accountId) =>
      accounts.has(accountId)
        ? (passwordChangedAt.get(accountId) ??
          new Date("2026-01-01T00:00:00.000Z"))
        : undefined,
  });
  const audit = new FakeStaffAuditStore(FAKE_ORGANIZATION_A, {
    now: () => new Date(FAKE_CLOCK_MS),
    sessions,
    directory: {
      accountOf: () => undefined,
      designOf: () => undefined,
      presetOf: (presetId) => {
        const held = fake.heldPresets().find(({ id }) => id === presetId);
        return held === undefined ? undefined : nameColumnsOf(held);
      },
    },
  });
  const fake: FakeStaffPresetStore = new FakeStaffPresetStore({
    organizationId,
    tables,
    now: () => new Date(FAKE_CLOCK_MS),
    sessions,
    audit,
  });
  // The rival's presets are newer than organization A's, so a read that leaked them would put them first.
  let nextAgeRank =
    organizationId === FAKE_ORGANIZATION_A ? 0 : RIVAL_FIRST_AGE_RANK;
  let rivalWorld: FakeStaffPresetWorld | undefined;

  async function signedIn(
    options: { createdAtMs?: number; expiresAtMs?: number } = {},
  ): Promise<StaffMember> {
    const accountId = nanoid();
    accounts.add(accountId);
    const sessionTokenHash = randomBytes(32).toString("hex");
    const restoredClock = clockMs;
    clockMs = options.createdAtMs ?? clockMs;
    await sessions.create({
      tokenHash: sessionTokenHash,
      accountId,
      expectedPasswordHash: PASSWORD_HASH,
      absoluteExpiresAt: new Date(
        options.expiresAtMs ?? FAKE_CLOCK_MS + SESSION_LIFETIME_MS,
      ),
    });
    clockMs = restoredClock;
    return {
      accountId,
      session: { sessionTokenHash, idleLifetimeSeconds: IDLE_LIFETIMES },
    };
  }

  async function aDeadMember(kind: DeadSessionKind): Promise<StaffMember> {
    if (kind === "expired") {
      return signedIn({
        createdAtMs: FAKE_CLOCK_MS - ONE_HOUR_MS,
        expiresAtMs: FAKE_CLOCK_MS - 1,
      });
    }
    if (kind === "idle") {
      return signedIn({
        createdAtMs: FAKE_CLOCK_MS - IDLE_PAST_THE_OPERATOR_LIFETIME_MS,
      });
    }
    const member = await signedIn();
    passwordChangedAt.set(
      member.accountId,
      new Date(FAKE_CLOCK_MS + ONE_MINUTE_MS),
    );
    return member;
  }

  return {
    organizationId,
    fake,
    audit,
    tables,
    rival() {
      const rivalId =
        organizationId === FAKE_ORGANIZATION_A
          ? FAKE_ORGANIZATION_B
          : FAKE_ORGANIZATION_A;
      rivalWorld ??= newFakeStaffPresetWorld({
        organizationId: rivalId,
        tables,
      });
      return rivalWorld;
    },
    store: fake,
    anotherStore: () => fake,
    aStaffMember: () => signedIn(),
    async aStaffMemberWhoseSessionIsRevoked() {
      const member = await signedIn();
      await sessions.revoke(member.session.sessionTokenHash);
      return member;
    },
    async revoke(member) {
      await sessions.revoke(member.session.sessionTokenHash);
    },
    aStaffMemberWhoseSessionIs: aDeadMember,
    aPreset(spec: PresetSpec = {}) {
      const id = nanoid();
      const shape = spec.shape ?? "L";
      nextAgeRank += 1;
      fake.plant({
        id,
        shape,
        walls: WALLS_OF[shape],
        heightMm: 2600,
        ...(spec.typedName === undefined ? {} : { typedName: spec.typedName }),
        thumbnail: A_PNG,
        thumbnailType: "image/png",
        status: spec.status ?? "published",
        sortPosition: spec.sortPosition ?? null,
        createdAt: createdAtOfRank(spec.ageRank ?? nextAgeRank),
      });
      return Promise.resolve(id);
    },
    storedPositions() {
      return Promise.resolve(
        new Map(
          fake.heldPresets().map(({ id, sortPosition }) => [id, sortPosition]),
        ),
      );
    },
    untouchedColumns() {
      return Promise.resolve(
        new Map(
          fake
            .heldPresets()
            .map((held) => [held.id, columnsButStatusAndPosition(held)]),
        ),
      );
    },
    statusOf(presetId) {
      return Promise.resolve(
        fake.heldPresets().find(({ id }) => id === presetId)?.status,
      );
    },
    contentOf(presetId) {
      const held = fake.heldPresets().find(({ id }) => id === presetId);
      if (held === undefined) return Promise.resolve(undefined);
      return Promise.resolve({
        revision: held.contentRevision,
        typedName: held.typedName ?? null,
        thumbnailHex: Buffer.from(held.thumbnail).toString("hex"),
        thumbnailType: held.thumbnailType,
        finish: held.finish ?? null,
        documentShape: held.design?.room.shape ?? null,
      });
    },
    roomAndIdentityOf(presetId) {
      const held = fake.heldPresets().find(({ id }) => id === presetId);
      return Promise.resolve(
        held === undefined
          ? undefined
          : JSON.stringify({
              id: held.id,
              shape: held.shape,
              walls: held.walls,
              heightMm: held.heightMm,
              createdAt: held.createdAt.toISOString(),
            }),
      );
    },
    aDesignId: () => nanoid(),
    bindingRowsOf(designId) {
      return Promise.resolve(
        fake
          .heldWorkingCopies()
          .filter((held) => held.designId === designId)
          .map(({ presetId, createdByAccountId }) => ({
            presetId,
            createdByAccountId,
          })),
      );
    },
    removePreset(presetId) {
      fake.unplant(presetId);
      return Promise.resolve();
    },
    auditEventsOf(actorAccountId) {
      return Promise.resolve(
        fake
          .heldAuditEvents()
          .filter((event) => event.actorAccountId === actorAccountId)
          .map(({ entry }) => ({
            action: entry.action,
            designId: null,
            detail: { ...entry.detail },
          })),
      );
    },
    kitchenAuditRowsOf(designId) {
      return Promise.resolve(
        audit
          .heldEvents()
          .filter((event) => event.designId === designId)
          .map(({ actorAccountId, action, subjectAccountId, detail }) => ({
            actorAccountId,
            action,
            subjectAccountId,
            detail,
          })),
      );
    },
    keepForCleanup: () => undefined,
    rawPresetRow: (presetId) =>
      Promise.resolve(tables.rawPreset(presetId) ?? undefined),
    organizationOfPreset: (presetId) =>
      Promise.resolve(tables.rawPreset(presetId)?.organizationId),
    rawBindingRow: (designId) =>
      Promise.resolve(tables.rawBinding(designId) ?? undefined),
    organizationOfBinding: (designId) =>
      Promise.resolve(tables.rawBinding(designId)?.organizationId),
    auditOrganizationsOf: (actorAccountId) =>
      Promise.resolve(
        tables.auditEvents
          .filter((event) => event.actorAccountId === actorAccountId)
          .map((event) => event.organizationId),
      ),
    liveCount: () => Promise.resolve(fake.heldPresets().length),
    plant(count, { hidden = 0 } = {}) {
      const ids = Array.from({ length: count }, () => nanoid());
      ids.forEach((id, index) => {
        nextAgeRank += 1;
        fake.plant({
          id,
          shape: "L",
          walls: WALLS_OF.L,
          heightMm: 2600,
          thumbnail: A_PNG,
          thumbnailType: "image/png",
          status: index < hidden ? "hidden" : "published",
          sortPosition: null,
          createdAt: createdAtOfRank(nextAgeRank),
        });
      });
      return Promise.resolve(ids);
    },
    forceNextId(id) {
      forcedEventId.next = id;
    },
    lemnariaPositionedLiveCount: () => Promise.resolve(0),
    dispose: () => Promise.resolve(),
  };
}
