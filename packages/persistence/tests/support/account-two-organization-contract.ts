import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import type { AccountStore } from "../../src/account-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";

/**
 * What the account store does with two organizations in one database, stated once for the fake and for Neon (M18 F-1,
 * W4b-6). Organization B plants its rows through its own store; organization A is then handed B's real identifiers (B's
 * e-mail, account id and token hash) and must answer as it does for an unknown one, leave B's rows byte-identical, and
 * write every row of its own with its own id. A never registers B's e-mail and never plants a still-global key of its
 * own that B also holds: in the expand window such a case fails on the old key and proves nothing (M18 §7).
 */
export interface AccountTwoOrganizationWorld {
  readonly a: AccountStore;
  readonly b: AccountStore;
  readonly organizationA: OrganizationId;
  readonly organizationB: OrganizationId;
  /** Every row B holds in `accounts` and `account_email_tokens`, as one text, read as the database's owner. */
  snapshotOfB(): Promise<string>;
  organizationOfAccount(accountId: string): Promise<OrganizationId | undefined>;
  organizationOfToken(tokenHash: string): Promise<OrganizationId | undefined>;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SALT_BYTES = 12;
const HASH_BYTES = 24;
const DIGEST_BYTES = 32;
const NOBODY = "Z".repeat(21);

function aPasswordHash(): string {
  const part = (bytes: number) => randomBytes(bytes).toString("hex");
  return `$argon2id$v=19$m=19456,t=2,p=1$${part(SALT_BYTES)}$${part(HASH_BYTES)}`;
}

function aTokenHash(): string {
  return randomBytes(DIGEST_BYTES).toString("hex");
}

/** An address of its own: the same address in two organizations is W8a's, so no case here reuses one. */
function anAddress(label: string): string {
  return `${label}-${randomBytes(6).toString("hex")}@example.invalid`;
}

function inOneDay(): Date {
  return new Date(Date.now() + ONE_DAY_MS);
}

interface Planted {
  readonly accountId: string;
  readonly email: string;
  readonly passwordHash: string;
}

async function plantUnverified(
  store: AccountStore,
  label: string,
): Promise<Planted> {
  const email = anAddress(label);
  const passwordHash = aPasswordHash();
  const created = await store.createUnverified({
    email,
    emailNormalForm: email,
    phone: { entered: "069 000 111", normalForm: "+37369000111" },
    locale: "ro",
    privacyNoticeVersion: "2026-10-draft",
    passwordHash,
  });
  if (created.kind !== "created") throw new Error("the address was refused");
  return { accountId: created.accountId, email, passwordHash };
}

async function plantToken(
  store: AccountStore,
  account: Planted,
  purpose: "verify-email" | "reset-password",
): Promise<string> {
  const tokenHash = aTokenHash();
  const issued = await store.issueToken({
    accountId: account.accountId,
    purpose,
    tokenHash,
    expiresAt: inOneDay(),
  });
  if (issued.kind !== "issued") throw new Error("the token was refused");
  return tokenHash;
}

async function plantVerified(
  store: AccountStore,
  label: string,
): Promise<Planted> {
  const account = await plantUnverified(store, label);
  const tokenHash = await plantToken(store, account, "verify-email");
  const confirmed = await store.confirmEmail({
    tokenHash,
    accountId: account.accountId,
    verifiedPasswordHash: account.passwordHash,
  });
  if (confirmed.kind !== "confirmed") throw new Error("not confirmed");
  return account;
}

export function describeAccountTwoOrganizationContract(
  suiteName: string,
  makeWorld: () => Promise<AccountTwoOrganizationWorld>,
): void {
  describe(suiteName, () => {
    it("A's lookups, handed B's e-mail and account id, answer none; B's own answer found", async () => {
      const world = await makeWorld();
      const planted = await plantVerified(world.b, "lookup");
      const before = await world.snapshotOfB();

      expect(await world.a.findByNormalForm(planted.email)).toEqual({
        kind: "none",
      });
      expect(await world.a.findById(planted.accountId)).toEqual({
        kind: "none",
      });
      expect(await world.a.findProfile(planted.accountId)).toEqual({
        kind: "none",
      });
      expect((await world.b.findById(planted.accountId)).kind).toBe("found");
      expect((await world.b.findByNormalForm(planted.email)).kind).toBe(
        "found",
      );
      expect(await world.snapshotOfB()).toBe(before);
    });

    it("A's profile writes on B's account id write nothing, and B's profile is byte-identical", async () => {
      const world = await makeWorld();
      const planted = await plantVerified(world.b, "profile");
      const before = await world.snapshotOfB();

      const update = await world.a.updateProfile({
        accountId: planted.accountId,
        changes: { name: "Written From A" },
      });
      const fill = await world.a.fillProfileBlanks({
        accountId: planted.accountId,
        fill: {
          name: "Filled From A",
          address: "Filled From A",
          phone: { entered: "069 999 999", normalForm: "+37369999999" },
        },
      });

      expect(update).toEqual({ kind: "none" });
      expect(fill).toEqual({ kind: "nothing-to-fill" });
      expect(await world.snapshotOfB()).toBe(before);
      expect(await world.b.findProfile(planted.accountId)).toEqual({
        kind: "found",
        profile: { name: null, address: null, phone: "069 000 111" },
      });
    });

    it("A's token lookup, handed B's live token, answers none; B's own answers found", async () => {
      const world = await makeWorld();
      const planted = await plantVerified(world.b, "live-token");
      const tokenHash = await plantToken(world.b, planted, "reset-password");
      const before = await world.snapshotOfB();

      expect(
        await world.a.findByLiveToken({ tokenHash, purpose: "reset-password" }),
      ).toEqual({ kind: "none" });
      expect(
        (
          await world.b.findByLiveToken({
            tokenHash,
            purpose: "reset-password",
          })
        ).kind,
      ).toBe("found");
      expect(await world.snapshotOfB()).toBe(before);
    });

    it("A registers an address of its own, and the row it writes carries A's organization", async () => {
      const world = await makeWorld();
      await plantVerified(world.b, "register-neighbour");
      const before = await world.snapshotOfB();

      const planted = await plantUnverified(world.a, "register");

      expect(await world.organizationOfAccount(planted.accountId)).toBe(
        world.organizationA,
      );
      expect(await world.snapshotOfB()).toBe(before);
    });

    it("B's live undo link reserving an address no account holds does not reserve it for A (a registration reads only A's links)", async () => {
      const world = await makeWorld();
      const leaving = await plantVerified(world.b, "reserved");
      const newAddress = anAddress("moved-to");
      const changeToken = aTokenHash();
      await world.b.issueEmailChangeToken({
        accountId: leaving.accountId,
        verifiedPasswordHash: leaving.passwordHash,
        newEmail: newAddress,
        newEmailNormalForm: newAddress,
        tokenHash: changeToken,
        expiresAt: inOneDay(),
      });
      const changed = await world.b.confirmEmailChange({
        tokenHash: changeToken,
        revertTokenHash: aTokenHash(),
        revertExpiresAt: inOneDay(),
      });
      expect(changed.kind).toBe("changed");
      const before = await world.snapshotOfB();
      const reserved = {
        emailNormalForm: leaving.email,
        exceptAccountId: NOBODY,
      };

      const created = await world.a.createUnverified({
        email: leaving.email,
        emailNormalForm: leaving.email,
        phone: undefined,
        locale: "ro",
        privacyNoticeVersion: "2026-10-draft",
        passwordHash: aPasswordHash(),
      });

      expect(await world.b.isAddressReserved(reserved)).toBe(true);
      expect(await world.a.isAddressReserved(reserved)).toBe(false);
      expect(created.kind).toBe("created");
      expect(await world.snapshotOfB()).toBe(before);
    });

    it("A's registration replacement, handed the address of B's unverified account, replaces nothing and leaves B's hash as it was", async () => {
      const world = await makeWorld();
      const unverified = await plantUnverified(world.b, "replace");
      const before = await world.snapshotOfB();

      const outcome = await world.a.replaceUnverifiedRegistration({
        emailNormalForm: unverified.email,
        phone: undefined,
        locale: "en",
        privacyNoticeVersion: "2026-10-draft",
        passwordHash: aPasswordHash(),
      });

      expect(outcome).toEqual({ kind: "not-replaceable" });
      expect(await world.snapshotOfB()).toBe(before);
      expect(await world.b.findById(unverified.accountId)).toMatchObject({
        account: { passwordHash: unverified.passwordHash },
      });
    });

    it("A issues no token for B's account id, and its own row carries A's organization", async () => {
      const world = await makeWorld();
      const planted = await plantVerified(world.b, "issue");
      const mine = await plantUnverified(world.a, "issue-mine");
      const before = await world.snapshotOfB();

      const refused = await world.a.issueToken({
        accountId: planted.accountId,
        purpose: "reset-password",
        tokenHash: aTokenHash(),
        expiresAt: inOneDay(),
      });
      const myToken = await plantToken(world.a, mine, "reset-password");

      expect(refused).toEqual({ kind: "refused" });
      expect(await world.organizationOfToken(myToken)).toBe(
        world.organizationA,
      );
      expect(await world.snapshotOfB()).toBe(before);
    });

    it("A, handed a token hash B holds, is refused and B's row is byte-identical (a global key, M18 W4b-5)", async () => {
      const world = await makeWorld();
      const planted = await plantVerified(world.b, "held-hash");
      const heldByB = await plantToken(world.b, planted, "reset-password");
      const mine = await plantVerified(world.a, "held-hash-mine");
      const before = await world.snapshotOfB();

      const outcome = await world.a.issueToken({
        accountId: mine.accountId,
        purpose: "reset-password",
        tokenHash: heldByB,
        expiresAt: inOneDay(),
      });

      expect(outcome).toEqual({ kind: "refused" });
      expect(await world.organizationOfToken(heldByB)).toBe(
        world.organizationB,
      );
      expect(await world.snapshotOfB()).toBe(before);
    });

    it("A's confirmations of B's account and of B's token are invalid, and B stays unverified", async () => {
      const world = await makeWorld();
      const unverified = await plantUnverified(world.b, "confirm");
      const tokenHash = await plantToken(world.b, unverified, "verify-email");
      const mine = await plantUnverified(world.a, "confirm-mine");
      const before = await world.snapshotOfB();

      const forB = await world.a.confirmEmail({
        tokenHash,
        accountId: unverified.accountId,
        verifiedPasswordHash: unverified.passwordHash,
      });
      const withMine = await world.a.confirmEmail({
        tokenHash,
        accountId: mine.accountId,
        verifiedPasswordHash: mine.passwordHash,
      });

      expect(forB).toEqual({ kind: "invalid" });
      expect(withMine).toEqual({ kind: "invalid" });
      expect(await world.snapshotOfB()).toBe(before);
      expect(await world.b.findById(unverified.accountId)).toMatchObject({
        account: { isEmailVerified: false },
      });
    });

    it("A's reset, handed B's live reset token, is invalid and B's password and tokens are unchanged", async () => {
      const world = await makeWorld();
      const planted = await plantVerified(world.b, "reset");
      const tokenHash = await plantToken(world.b, planted, "reset-password");
      const before = await world.snapshotOfB();

      const outcome = await world.a.completeReset({
        tokenHash,
        passwordHash: aPasswordHash(),
      });

      expect(outcome).toEqual({ kind: "invalid" });
      expect(await world.snapshotOfB()).toBe(before);
    });

    it("A's password writes, handed B's account id and hash, are stale and B's hash is unchanged", async () => {
      const world = await makeWorld();
      const planted = await plantVerified(world.b, "password");
      const before = await world.snapshotOfB();

      const rehash = await world.a.replacePasswordHash({
        accountId: planted.accountId,
        expectedPasswordHash: planted.passwordHash,
        passwordHash: aPasswordHash(),
      });
      const change = await world.a.changePassword({
        accountId: planted.accountId,
        expectedPasswordHash: planted.passwordHash,
        passwordHash: aPasswordHash(),
      });

      expect(rehash).toEqual({ kind: "stale" });
      expect(change).toEqual({ kind: "stale" });
      expect(await world.snapshotOfB()).toBe(before);
    });

    it("B's own write still lands after A has been refused, so the refusals above are not a store that writes nothing", async () => {
      const world = await makeWorld();
      const planted = await plantVerified(world.b, "control");

      const change = await world.b.changePassword({
        accountId: planted.accountId,
        expectedPasswordHash: planted.passwordHash,
        passwordHash: aPasswordHash(),
      });

      expect(change).toEqual({ kind: "changed" });
    });
  });
}
