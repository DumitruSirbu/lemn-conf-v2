import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  confirmEmailStatement,
  replacePasswordHashStatement,
} from "../src/account-statements.js";
import { hideKitchenStatement } from "../src/account-kitchen-statements.js";
import type { AccountStore } from "../src/account-store.js";
import { NeonAccountKitchenStore } from "../src/neon-account-kitchen-store.js";
import { NeonAccountStore } from "../src/neon-account-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import { builtOnAttempt } from "./support/built-statements.js";
import { loseTheFirstReply } from "./support/lose-the-first-reply.js";
import {
  KITCHEN_SUITE_TABLES,
  plantKitchen,
  plantShareLink,
  plantThumbnail,
  snapshotOfOrganization,
} from "./support/neon-account-kitchen-world.js";
import type { KitchenSuiteRows } from "./support/neon-account-kitchen-world.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

// Shared: every row is minted under a random id in an organization this file creates, and no assertion reads a
// whole-table figure.
holdSharedTestSchemaLock();

const SUITE_NAME =
  "M18 W4b adversarial: every isRetry arm, run for real against another organization's landed write (live test database)";
const SLUG_MARKER = "qa-m18-w4b-retry-live-";
const MARKED_TABLES = [
  "account_sessions",
  "account_email_tokens",
  "accounts",
  ...KITCHEN_SUITE_TABLES,
];

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * A retry arm is text a first attempt never sends, and an unscoped one would answer A's success from B's row: "a used
 * token whose account carries this hash is the first attempt's own write" is true of B's rows too. The statement tests
 * read the arms as text; this file runs them. The first reply of A's call is lost after the statement landed (the
 * driver's empty body, which ADR 0145 repeats), so the repeat is built with `isRetry` true and sent for real. Each case
 * plants B so that the arm, were it unscoped, would find exactly what it looks for, hands A B's own identifiers and
 * hashes, and asserts A's ordinary refusal, that the repeat really was sent, and that B is byte-identical. Each arm also
 * has a positive control: A's own landed write, whose reply is lost, is recognised by the same arm.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let organizations: TestOrganizationPair;
  const kitchenRows = (): KitchenSuiteRows => ({
    connectionUrl: liveTestDatabaseUrl,
    organizations,
  });

  beforeAll(async () => {
    organizations = await createTestOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
    );
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      SLUG_MARKER,
      MARKED_TABLES,
    );
  });

  const accountsOf = (organization: OrganizationId): AccountStore =>
    new NeonAccountStore(openScopedExecutor(organization, liveTestDatabaseUrl));
  const kitchensOf = (organization: OrganizationId) =>
    new NeonAccountKitchenStore(
      openScopedExecutor(organization, liveTestDatabaseUrl),
    );

  /** Runs `call` with its first reply lost after the write landed; says how many requests it took, repeat included. */
  async function underALostReply<Result>(
    call: () => Promise<Result>,
  ): Promise<{ result: Result; requests: number }> {
    const handle = loseTheFirstReply("empty-reply", "after-the-write-lands");
    try {
      const result = await call();
      return { result, requests: handle.requestsSent() };
    } finally {
      handle.restore();
    }
  }

  async function snapshotOfAccounts(
    organization: OrganizationId,
  ): Promise<string> {
    const sql = neon(liveTestDatabaseUrl);
    const held = await Promise.all([
      sql`select to_jsonb(a)::text as row from accounts a where a.organization_id = ${organization}::bigint order by a.id`,
      sql`select to_jsonb(t)::text as row from account_email_tokens t where t.organization_id = ${organization}::bigint order by t.token_hash`,
      sql`select to_jsonb(s)::text as row from account_sessions s where s.organization_id = ${organization}::bigint order by s.token_hash`,
    ]);
    return held
      .map((rows) => rows.map(({ row }) => String(row)).join("\n"))
      .join("\n--\n");
  }

  function aPasswordHash(): string {
    return `$argon2id$v=19$m=19456,t=2,p=1$${randomBytes(12).toString("hex")}$${randomBytes(24).toString("hex")}`;
  }

  function aTokenHash(): string {
    return randomBytes(32).toString("hex");
  }

  function anAddress(label: string): string {
    return `${label}-${randomBytes(6).toString("hex")}@example.invalid`;
  }

  const inOneDay = () => new Date(Date.now() + 24 * 60 * 60 * 1000);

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
      phone: undefined,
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

  /** B's account with its change of address confirmed: the used `email-change` token and B's undo link, both held by B. */
  async function plantChangedAddress(
    store: AccountStore,
    label: string,
  ): Promise<{
    account: Planted;
    changeToken: string;
    revertToken: string;
    newAddress: string;
  }> {
    const account = await plantVerified(store, label);
    const newAddress = anAddress(`${label}-to`);
    const changeToken = aTokenHash();
    const revertToken = aTokenHash();
    const issued = await store.issueEmailChangeToken({
      accountId: account.accountId,
      verifiedPasswordHash: account.passwordHash,
      newEmail: newAddress,
      newEmailNormalForm: newAddress,
      tokenHash: changeToken,
      expiresAt: inOneDay(),
    });
    if (issued.kind !== "issued") throw new Error("the change was refused");
    const changed = await store.confirmEmailChange({
      tokenHash: changeToken,
      revertTokenHash: revertToken,
      revertExpiresAt: inOneDay(),
    });
    if (changed.kind !== "changed") throw new Error("the change did not land");
    return { account, changeToken, revertToken, newAddress };
  }

  describe("the account store's arms", () => {
    it("confirmEmail: B's used verify-email token on B's verified account is not A's first attempt's own write", async () => {
      const b = await plantVerified(accountsOf(organizations.b), "arm-confirm");
      const usedToken = await plantToken(
        accountsOf(organizations.b),
        { ...b },
        "verify-email",
      );
      await accountsOf(organizations.b).confirmEmail({
        tokenHash: usedToken,
        accountId: b.accountId,
        verifiedPasswordHash: b.passwordHash,
      });
      const before = await snapshotOfAccounts(organizations.b);

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).confirmEmail({
          tokenHash: usedToken,
          accountId: b.accountId,
          verifiedPasswordHash: b.passwordHash,
        }),
      );

      expect(requests, "the repeat was sent").toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "invalid" });
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
    });

    it("confirmEmail, control: A's own landed confirmation, its reply lost, is recognised by the same arm", async () => {
      const a = await plantUnverified(
        accountsOf(organizations.a),
        "arm-confirm-a",
      );
      const tokenHash = await plantToken(
        accountsOf(organizations.a),
        a,
        "verify-email",
      );

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).confirmEmail({
          tokenHash,
          accountId: a.accountId,
          verifiedPasswordHash: a.passwordHash,
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "confirmed" });
    });

    it("completeReset: B's used reset token on an account that holds this call's new hash does not read as A's own write", async () => {
      const b = await plantVerified(accountsOf(organizations.b), "arm-reset");
      const resetToken = await plantToken(
        accountsOf(organizations.b),
        b,
        "reset-password",
      );
      const newHash = aPasswordHash();
      const done = await accountsOf(organizations.b).completeReset({
        tokenHash: resetToken,
        passwordHash: newHash,
      });
      expect(done).toEqual({ kind: "password-changed" });
      const before = await snapshotOfAccounts(organizations.b);

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).completeReset({
          tokenHash: resetToken,
          passwordHash: newHash,
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "invalid" });
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
    });

    it("completeReset, control: A's own landed reset, its reply lost, is recognised by the same arm", async () => {
      const a = await plantVerified(accountsOf(organizations.a), "arm-reset-a");
      const resetToken = await plantToken(
        accountsOf(organizations.a),
        a,
        "reset-password",
      );

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).completeReset({
          tokenHash: resetToken,
          passwordHash: aPasswordHash(),
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "password-changed" });
    });

    it("replacePasswordHash: B's account already holding the new hash is stale to A, not A's own rehash", async () => {
      const b = await plantVerified(accountsOf(organizations.b), "arm-rehash");
      const newHash = aPasswordHash();
      await accountsOf(organizations.b).replacePasswordHash({
        accountId: b.accountId,
        expectedPasswordHash: b.passwordHash,
        passwordHash: newHash,
      });
      const before = await snapshotOfAccounts(organizations.b);

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).replacePasswordHash({
          accountId: b.accountId,
          expectedPasswordHash: b.passwordHash,
          passwordHash: newHash,
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "stale" });
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
    });

    it("replacePasswordHash, control: A's own landed rehash, its reply lost, is recognised by the same arm", async () => {
      const a = await plantVerified(
        accountsOf(organizations.a),
        "arm-rehash-a",
      );

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).replacePasswordHash({
          accountId: a.accountId,
          expectedPasswordHash: a.passwordHash,
          passwordHash: aPasswordHash(),
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "replaced" });
    });

    it("changePassword: B's account already holding the new hash is stale to A, and no session or token of B is touched", async () => {
      const b = await plantVerified(accountsOf(organizations.b), "arm-change");
      const newHash = aPasswordHash();
      expect(
        await accountsOf(organizations.b).changePassword({
          accountId: b.accountId,
          expectedPasswordHash: b.passwordHash,
          passwordHash: newHash,
        }),
      ).toEqual({ kind: "changed" });
      const before = await snapshotOfAccounts(organizations.b);

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).changePassword({
          accountId: b.accountId,
          expectedPasswordHash: b.passwordHash,
          passwordHash: newHash,
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "stale" });
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
    });

    it("changePassword, control: A's own landed change, its reply lost, is recognised by the same arm", async () => {
      const a = await plantVerified(
        accountsOf(organizations.a),
        "arm-change-a",
      );

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).changePassword({
          accountId: a.accountId,
          expectedPasswordHash: a.passwordHash,
          passwordHash: aPasswordHash(),
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "changed" });
    });
  });

  describe("the e-mail change's arms", () => {
    it("confirmEmailChange: B's used change token, its moved account and its undo link answer A invalid, never changed and never a store failure", async () => {
      const b = await plantChangedAddress(
        accountsOf(organizations.b),
        "arm-cec",
      );
      const before = await snapshotOfAccounts(organizations.b);

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).confirmEmailChange({
          tokenHash: b.changeToken,
          revertTokenHash: b.revertToken,
          revertExpiresAt: inOneDay(),
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "invalid" });
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
    });

    it("confirmEmailChange, control: A's own landed change, its reply lost, answers changed with the old address from its own undo link", async () => {
      const store = accountsOf(organizations.a);
      const account = await plantVerified(store, "arm-cec-a");
      const newAddress = anAddress("arm-cec-a-to");
      const changeToken = aTokenHash();
      await store.issueEmailChangeToken({
        accountId: account.accountId,
        verifiedPasswordHash: account.passwordHash,
        newEmail: newAddress,
        newEmailNormalForm: newAddress,
        tokenHash: changeToken,
        expiresAt: inOneDay(),
      });

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).confirmEmailChange({
          tokenHash: changeToken,
          revertTokenHash: aTokenHash(),
          revertExpiresAt: inOneDay(),
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toMatchObject({
        kind: "changed",
        accountId: account.accountId,
        previous: { email: account.email },
      });
    });

    it("revertEmailChange: B's used undo link on B's restored account answers A invalid, and B is byte-identical", async () => {
      const b = await plantChangedAddress(
        accountsOf(organizations.b),
        "arm-rev",
      );
      const restoredHash = aPasswordHash();
      expect(
        (
          await accountsOf(organizations.b).revertEmailChange({
            tokenHash: b.revertToken,
            passwordHash: restoredHash,
          })
        ).kind,
      ).toBe("reverted");
      const before = await snapshotOfAccounts(organizations.b);

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).revertEmailChange({
          tokenHash: b.revertToken,
          passwordHash: restoredHash,
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "invalid" });
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
    });

    it("revertEmailChange, control: A's own landed revert, its reply lost, is recognised by the same arm", async () => {
      const a = await plantChangedAddress(
        accountsOf(organizations.a),
        "arm-rev-a",
      );

      const { result, requests } = await underALostReply(() =>
        accountsOf(organizations.a).revertEmailChange({
          tokenHash: a.revertToken,
          passwordHash: aPasswordHash(),
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toMatchObject({
        kind: "reverted",
        accountId: a.account.accountId,
        email: a.account.email,
      });
    });
  });

  describe("the kitchens' arms", () => {
    async function plantHiddenAndDeleted(organization: OrganizationId) {
      const accountId = nanoid();
      const hidden = await plantKitchen(kitchenRows(), organization, {
        accountId,
        isSent: true,
        isHidden: true,
      });
      const deleted = await plantKitchen(kitchenRows(), organization, {
        accountId,
        isDeleted: true,
      });
      await plantThumbnail(kitchenRows(), organization, hidden);
      await plantShareLink(kitchenRows(), organization, hidden);
      return { accountId, hidden, deleted };
    }

    it("hide: B's already hidden kitchen is none to A, not A's first attempt's own mark; B's links and pictures are byte-identical", async () => {
      const b = await plantHiddenAndDeleted(organizations.b);
      const before = await snapshotOfOrganization(
        kitchenRows(),
        organizations.b,
      );

      const { result, requests } = await underALostReply(() =>
        kitchensOf(organizations.a).hide({
          accountId: b.accountId,
          designId: b.hidden,
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "none" });
      expect(
        await snapshotOfOrganization(kitchenRows(), organizations.b),
      ).toEqual(before);
    });

    it("markDeleted: B's already deleted kitchen is none to A, and B's rows are byte-identical", async () => {
      const b = await plantHiddenAndDeleted(organizations.b);
      const before = await snapshotOfOrganization(
        kitchenRows(),
        organizations.b,
      );

      const { result, requests } = await underALostReply(() =>
        kitchensOf(organizations.a).markDeleted({
          accountId: b.accountId,
          designId: b.deleted,
        }),
      );

      expect(requests).toBeGreaterThanOrEqual(2);
      expect(result).toEqual({ kind: "none" });
      expect(
        await snapshotOfOrganization(kitchenRows(), organizations.b),
      ).toEqual(before);
    });

    it("hide and markDeleted, control: A's own landed marks, their replies lost, are recognised by the same arm", async () => {
      const accountId = nanoid();
      const sent = await plantKitchen(kitchenRows(), organizations.a, {
        accountId,
        isSent: true,
      });
      const draft = await plantKitchen(kitchenRows(), organizations.a, {
        accountId,
      });

      const hidden = await underALostReply(() =>
        kitchensOf(organizations.a).hide({ accountId, designId: sent }),
      );
      const deleted = await underALostReply(() =>
        kitchensOf(organizations.a).markDeleted({ accountId, designId: draft }),
      );

      expect(hidden.requests).toBeGreaterThanOrEqual(2);
      expect(hidden.result).toEqual({ kind: "hidden" });
      expect(deleted.requests).toBeGreaterThanOrEqual(2);
      expect(deleted.result).toEqual({ kind: "deleted" });
    });
  });

  describe("the arms are not vacuous: with the organization deleted from the arm alone, B's rows satisfy it", () => {
    /** The statement built for a repeat, its organization comparisons after the retry flag replaced by a no-op. */
    async function armUnscoped(
      build: Parameters<typeof builtOnAttempt>[1],
    ): Promise<{ text: string; values: readonly unknown[] }> {
      const { statements } = await builtOnAttempt(organizations.a, build, {
        isRetry: true,
      });
      const statement = statements.at(-1);
      if (statement === undefined) throw new Error("nothing was built");
      const flagAt = statement.numberedText.search(
        /\$\d+::boolean\s+and exists|where \$\d+\s+and d\.organization_id/i,
      );
      expect(flagAt, "the retry flag was found").toBeGreaterThan(0);
      const head = statement.numberedText.slice(0, flagAt);
      const arm = statement.numberedText
        .slice(flagAt)
        .replace(
          /(?:[a-z_]+\.)?organization_id\s*=\s*(\$\d+)::bigint/gi,
          "$1::bigint is not null",
        );
      return { text: head + arm, values: statement.values };
    }

    it("confirmEmail's arm answers is_done for B's used token and verified account", async () => {
      const b = await plantVerified(accountsOf(organizations.b), "mut-confirm");
      const used = await plantToken(
        accountsOf(organizations.b),
        b,
        "verify-email",
      );
      await accountsOf(organizations.b).confirmEmail({
        tokenHash: used,
        accountId: b.accountId,
        verifiedPasswordHash: b.passwordHash,
      });
      const unscoped = await armUnscoped((scope) => [
        confirmEmailStatement(scope, {
          tokenHash: used,
          accountId: b.accountId,
          verifiedPasswordHash: b.passwordHash,
        }),
      ]);

      const rows = await neon(liveTestDatabaseUrl).query(unscoped.text, [
        ...unscoped.values,
      ]);

      expect(rows).toEqual([{ is_done: true }]);
    });

    it("replacePasswordHash's arm answers is_done for B's account holding the hash", async () => {
      const b = await plantVerified(accountsOf(organizations.b), "mut-rehash");
      const unscoped = await armUnscoped((scope) => [
        replacePasswordHashStatement(scope, {
          accountId: b.accountId,
          expectedPasswordHash: aPasswordHash(),
          passwordHash: b.passwordHash,
        }),
      ]);

      const rows = await neon(liveTestDatabaseUrl).query(unscoped.text, [
        ...unscoped.values,
      ]);

      expect(rows).toEqual([{ is_done: true }]);
    });

    it("hide's arm answers is_already_marked for B's hidden kitchen", async () => {
      const accountId = nanoid();
      const hidden = await plantKitchen(kitchenRows(), organizations.b, {
        accountId,
        isSent: true,
        isHidden: true,
      });
      const unscoped = await armUnscoped((scope) => [
        hideKitchenStatement(scope, { accountId, designId: hidden }),
      ]);

      const rows = await neon(liveTestDatabaseUrl).query(unscoped.text, [
        ...unscoped.values,
      ]);

      expect(rows).toEqual([
        { is_marked: false, is_sent: null, is_already_marked: true },
      ]);
    });
  });
});
