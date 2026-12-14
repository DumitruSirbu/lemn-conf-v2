import { randomBytes } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import { SESSION_TOUCH_INTERVAL_SECONDS } from "../../src/session-store.js";
import type {
  SessionStore,
  SessionLookupRequest,
} from "../../src/session-store.js";
import { expectPlantRefusedBy } from "./refused-plant.js";
import type { ForbiddenState } from "./refused-plant.js";

/**
 * The session store's two-organization contract (M18 W4b plan, W4b-6), run by the fake and by Neon over the same
 * cases. Organization B's accounts and sessions are planted as the owner would write them; organization A's store is
 * then handed B's real identifiers (a session hash, an account id), which are global keys, so a case never plants a
 * value of a global key that A also uses. Each case asserts A's ordinary answer and
 * that B's rows are byte-identical afterwards.
 */
export const IDLE_LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};

/** Old enough that a touch would write, young enough that the session is still within every role's idle lifetime. */
const DUE_FOR_TOUCH_SECONDS = SESSION_TOUCH_INTERVAL_SECONDS + 600;
const ONE_DAY_SECONDS = 86_400;
const SESSION_ACCOUNT_KEY = "account_sessions_organization_account_fkey";

export interface PlantedAccount {
  readonly accountId: string;
  readonly passwordHash: string;
}

export interface SessionPlan {
  readonly lastSeenSecondsAgo?: number;
  readonly isRevoked?: boolean;
}

/** A session row as the owner reads it: the organization it carries and every column, as one text. */
export interface RawSession {
  readonly organizationId: number;
  readonly snapshot: string;
}

/** One organization of the world: its store, and the owner's hand for planting and reading back its rows. */
export interface SessionOrganizationWorld {
  readonly organizationId: OrganizationId;
  readonly sessions: SessionStore;
  plantAccount(): Promise<PlantedAccount>;
  /**
   * A session row of **this** organization, naming `accountId`, which may belong to the other one: a row the executor
   * must reach from neither organization.
   */
  plantSession(accountId: string, plan?: SessionPlan): Promise<string>;
  rawSession(tokenHash: string): Promise<RawSession | undefined>;
}

export interface TwoOrganizationSessionWorld {
  readonly a: SessionOrganizationWorld;
  readonly b: SessionOrganizationWorld;
}

export function newSessionTokenHash(): string {
  return randomBytes(32).toString("hex");
}

function lookupOf(tokenHash: string): SessionLookupRequest {
  return { tokenHash, idleLifetimeSeconds: IDLE_LIFETIMES };
}

async function requireRaw(
  world: SessionOrganizationWorld,
  tokenHash: string,
): Promise<RawSession> {
  const raw = await world.rawSession(tokenHash);
  // A read-back of nothing proves nothing: the row must be there to be found identical.
  if (raw === undefined) throw new Error("the planted session is not there");
  return raw;
}

/**
 * `crossedSession` is whether the arm can hold a session of one organization that names an account of the other. The
 * database refuses it since `0051` (`account_sessions_organization_account_fkey`); the fake keeps it, to pin the join
 * (plan D12). Absent means the fake's.
 */
export function describeSessionTwoOrganizationContract(
  name: string,
  newWorld: () => Promise<TwoOrganizationSessionWorld>,
  crossedSession: ForbiddenState = "is-kept",
): void {
  describe(`${name}: two organizations`, () => {
    let world: TwoOrganizationSessionWorld;
    let bAccount: PlantedAccount;
    let bSessionHash: string;
    let bBefore: RawSession;

    beforeEach(async () => {
      world = await newWorld();
      bAccount = await world.b.plantAccount();
      bSessionHash = await world.b.plantSession(bAccount.accountId, {
        lastSeenSecondsAgo: DUE_FOR_TOUCH_SECONDS,
      });
      bBefore = await requireRaw(world.b, bSessionHash);
    });

    async function expectBUntouched(): Promise<void> {
      expect(await world.b.rawSession(bSessionHash)).toEqual(bBefore);
    }

    it("B's own store reads its session as live, so the cases below can fail", async () => {
      const lookup = await world.b.sessions.findLive(lookupOf(bSessionHash));

      expect(lookup.kind).toBe("live");
      expect(bBefore.organizationId).toBe(world.b.organizationId);
    });

    it("A's findLive, handed B's session hash, answers none", async () => {
      await expect(
        world.a.sessions.findLive(lookupOf(bSessionHash)),
      ).resolves.toEqual({ kind: "none" });
      await expectBUntouched();
    });

    it("A's findLiveWithoutRetry, handed B's session hash, answers none", async () => {
      await expect(
        world.a.sessions.findLiveWithoutRetry(
          lookupOf(bSessionHash),
          new AbortController().signal,
        ),
      ).resolves.toEqual({ kind: "none" });
      await expectBUntouched();
    });

    it("a session cookie of A presented to B is anonymous, and the reverse reads live (F-4)", async () => {
      const aAccount = await world.a.plantAccount();
      const aSessionHash = await world.a.plantSession(aAccount.accountId);

      await expect(
        world.b.sessions.findLive(lookupOf(aSessionHash)),
      ).resolves.toEqual({ kind: "none" });
      const own = await world.a.sessions.findLive(lookupOf(aSessionHash));
      expect(own.kind).toBe("live");
      if (own.kind === "live") expect(own.account.id).toBe(aAccount.accountId);
    });

    it("A's touch, handed B's session hash, leaves B's row byte-identical, while B's own touch writes", async () => {
      await world.a.sessions.touch(lookupOf(bSessionHash));
      await expectBUntouched();

      await world.b.sessions.touch(lookupOf(bSessionHash));
      expect(await world.b.rawSession(bSessionHash)).not.toEqual(bBefore);
    });

    it("A's revoke, handed B's session hash, leaves B's session live, while B's own revoke ends it", async () => {
      await world.a.sessions.revoke(bSessionHash);
      await expectBUntouched();
      expect(
        (await world.b.sessions.findLive(lookupOf(bSessionHash))).kind,
      ).toBe("live");

      await world.b.sessions.revoke(bSessionHash);
      expect(await world.b.sessions.findLive(lookupOf(bSessionHash))).toEqual({
        kind: "none",
      });
    });

    it("A's revokeAllForAccount, handed B's account id, leaves every B session of it live", async () => {
      const second = await world.b.plantSession(bAccount.accountId);
      const secondBefore = await requireRaw(world.b, second);

      await world.a.sessions.revokeAllForAccount(bAccount.accountId);

      await expectBUntouched();
      expect(await world.b.rawSession(second)).toEqual(secondBefore);
      await world.b.sessions.revokeAllForAccount(bAccount.accountId);
      expect(await world.b.sessions.findLive(lookupOf(second))).toEqual({
        kind: "none",
      });
    });

    it("A's create, handed B's account id and B's password hash, answers refused and writes no session", async () => {
      const tokenHash = newSessionTokenHash();

      const creation = await world.a.sessions.create({
        tokenHash,
        accountId: bAccount.accountId,
        expectedPasswordHash: bAccount.passwordHash,
        absoluteExpiresAt: new Date(Date.now() + ONE_DAY_SECONDS * 1000),
      });

      expect(creation).toEqual({ kind: "refused" });
      expect(await world.a.rawSession(tokenHash)).toBeUndefined();
      expect(await world.b.rawSession(tokenHash)).toBeUndefined();
      await expectBUntouched();
    });

    it("A's create, handed a token hash B already holds (a global key), answers refused and B's row is byte-identical", async () => {
      const aAccount = await world.a.plantAccount();

      const creation = await world.a.sessions.create({
        tokenHash: bSessionHash,
        accountId: aAccount.accountId,
        expectedPasswordHash: aAccount.passwordHash,
        absoluteExpiresAt: new Date(Date.now() + ONE_DAY_SECONDS * 1000),
      });

      expect(creation).toEqual({ kind: "refused" });
      await expectBUntouched();
      expect((await requireRaw(world.a, bSessionHash)).organizationId).toBe(
        world.b.organizationId,
      );
    });

    it("a session A writes carries A's id, is live in A, and is invisible to B", async () => {
      const aAccount = await world.a.plantAccount();
      const tokenHash = newSessionTokenHash();

      const creation = await world.a.sessions.create({
        tokenHash,
        accountId: aAccount.accountId,
        expectedPasswordHash: aAccount.passwordHash,
        absoluteExpiresAt: new Date(Date.now() + ONE_DAY_SECONDS * 1000),
      });

      expect(creation).toEqual({ kind: "created" });
      expect((await requireRaw(world.a, tokenHash)).organizationId).toBe(
        world.a.organizationId,
      );
      expect((await world.a.sessions.findLive(lookupOf(tokenHash))).kind).toBe(
        "live",
      );
      await expect(
        world.b.sessions.findLive(lookupOf(tokenHash)),
      ).resolves.toEqual({ kind: "none" });
      await expectBUntouched();
    });

    /** D12: the fake's arm keeps the plant and says why; the database's arm names the refusal it asserts. */
    const crossedSessionTitle = (sessionSide: string, accountSide: string) =>
      crossedSession === "is-refused"
        ? `refuses a session row of ${sessionSide} that names ${accountSide}'s account (23503 on ${SESSION_ACCOUNT_KEY})`
        : `a state the database refuses since 0051; the fake keeps it to pin the join: a session row of ${sessionSide} that names ${accountSide}'s account is live in neither organization`;

    it(crossedSessionTitle("A", "B"), async () => {
      if (crossedSession === "is-refused") {
        await expectPlantRefusedBy(
          world.a.plantSession(bAccount.accountId),
          SESSION_ACCOUNT_KEY,
        );
        return;
      }
      const crossed = await world.a.plantSession(bAccount.accountId);

      await expect(
        world.a.sessions.findLive(lookupOf(crossed)),
      ).resolves.toEqual({ kind: "none" });
      await expect(
        world.b.sessions.findLive(lookupOf(crossed)),
      ).resolves.toEqual({ kind: "none" });
    });

    it(crossedSessionTitle("B", "A"), async () => {
      const aAccount = await world.a.plantAccount();
      if (crossedSession === "is-refused") {
        await expectPlantRefusedBy(
          world.b.plantSession(aAccount.accountId),
          SESSION_ACCOUNT_KEY,
        );
        return;
      }
      const crossed = await world.b.plantSession(aAccount.accountId);

      await expect(
        world.a.sessions.findLive(lookupOf(crossed)),
      ).resolves.toEqual({ kind: "none" });
      await expect(
        world.b.sessions.findLive(lookupOf(crossed)),
      ).resolves.toEqual({ kind: "none" });
    });
  });
}
