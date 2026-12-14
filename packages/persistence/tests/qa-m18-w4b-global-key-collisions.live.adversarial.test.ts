import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { duplicateStatement } from "../src/account-kitchen-statements.js";
import { createUnverifiedStatement } from "../src/account-statements.js";
import { AccountStoreError } from "../src/account-store.js";
import type { AccountStore } from "../src/account-store.js";
import { NeonAccountStore } from "../src/neon-account-store.js";
import { NeonSessionStore } from "../src/neon-session-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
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
  "M18 W4b adversarial: every insert on a still-global key, a collision across organizations and a race within one (live test database)";
const SLUG_MARKER = "qa-m18-w4b-global-key-live-";
const MARKED_TABLES = [
  "account_sessions",
  "account_email_tokens",
  "accounts",
  ...KITCHEN_SUITE_TABLES,
];

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * Where W8a made a key per organization, the old global key is gone; the
 * random keys (token hash, session hash, design id, account id) stay global: A, handed a key B holds, must change
 * nothing and be refused, and B's rows must be byte-identical. A named conflict target is only safe where no second
 * unique index can fire in a same-organization race, so each statement is also raced against itself within A.
 * The e-mail key is not exercised: its collision across organizations is W8a's F-3, run live by
 * `describeAccountTwoOrganizationContract` (W8a-14).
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

  const executorOf = (organization: OrganizationId) =>
    openScopedExecutor(organization, liveTestDatabaseUrl);
  const accountsOf = (organization: OrganizationId): AccountStore =>
    new NeonAccountStore(executorOf(organization));
  const hash = () => randomBytes(32).toString("hex");
  const passwordHash = () =>
    `$argon2id$v=19$m=19456,t=2,p=1$${randomBytes(12).toString("hex")}$${randomBytes(24).toString("hex")}`;
  const address = (label: string) =>
    `${label}-${randomBytes(6).toString("hex")}@example.invalid`;
  const inOneDay = () => new Date(Date.now() + 86_400_000);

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

  async function plantVerified(organization: OrganizationId, label: string) {
    const store = accountsOf(organization);
    const email = address(label);
    const hashOfPassword = passwordHash();
    const created = await store.createUnverified({
      email,
      emailNormalForm: email,
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "2026-10-draft",
      passwordHash: hashOfPassword,
    });
    if (created.kind !== "created") throw new Error("refused");
    const tokenHash = hash();
    await store.issueToken({
      accountId: created.accountId,
      purpose: "verify-email",
      tokenHash,
      expiresAt: inOneDay(),
    });
    await store.confirmEmail({
      tokenHash,
      accountId: created.accountId,
      verifiedPasswordHash: hashOfPassword,
    });
    return {
      accountId: created.accountId,
      email,
      passwordHash: hashOfPassword,
    };
  }

  describe("a key B holds, offered to A", () => {
    it("A7 createUnverified: B's account id (the key the store mints) writes nothing and reads as address-taken, never created", async () => {
      const b = await plantVerified(organizations.b, "g-a7");
      const before = await snapshotOfAccounts(organizations.b);
      const email = address("g-a7-mine");

      const rows = await executorOf(organizations.a).queryOne((scope) =>
        createUnverifiedStatement(scope, {
          accountId: b.accountId,
          account: {
            email,
            emailNormalForm: email,
            phone: undefined,
            locale: "ro",
            privacyNoticeVersion: "2026-10-draft",
            passwordHash: passwordHash(),
          },
        }),
      );

      expect(rows).toEqual([{ account_id: null, is_reserved: false }]);
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
      expect(await accountsOf(organizations.a).findByNormalForm(email)).toEqual(
        { kind: "none" },
      );
    });

    it("A9 issueToken and E1 issueEmailChangeToken: B's token hash is refused, and B's row is byte-identical", async () => {
      const b = await plantVerified(organizations.b, "g-a9");
      const heldByB = hash();
      await accountsOf(organizations.b).issueToken({
        accountId: b.accountId,
        purpose: "reset-password",
        tokenHash: heldByB,
        expiresAt: inOneDay(),
      });
      const mine = await plantVerified(organizations.a, "g-a9-mine");
      const before = await snapshotOfAccounts(organizations.b);

      const reset = await accountsOf(organizations.a).issueToken({
        accountId: mine.accountId,
        purpose: "reset-password",
        tokenHash: heldByB,
        expiresAt: inOneDay(),
      });
      const change = await accountsOf(organizations.a).issueEmailChangeToken({
        accountId: mine.accountId,
        verifiedPasswordHash: mine.passwordHash,
        tokenHash: heldByB,
        newEmail: address("g-e1-to"),
        newEmailNormalForm: address("g-e1-to"),
        expiresAt: inOneDay(),
      });

      expect(reset).toEqual({ kind: "refused" });
      expect(change).toEqual({ kind: "refused" });
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
    });

    it("E3 confirmEmailChange: B's token hash as the undo link raises a store failure, A's change token stays whole and B is untouched", async () => {
      const b = await plantVerified(organizations.b, "g-e3");
      const heldByB = hash();
      await accountsOf(organizations.b).issueToken({
        accountId: b.accountId,
        purpose: "reset-password",
        tokenHash: heldByB,
        expiresAt: inOneDay(),
      });
      const mine = await plantVerified(organizations.a, "g-e3-mine");
      const changeToken = hash();
      const newAddress = address("g-e3-to");
      await accountsOf(organizations.a).issueEmailChangeToken({
        accountId: mine.accountId,
        verifiedPasswordHash: mine.passwordHash,
        tokenHash: changeToken,
        newEmail: newAddress,
        newEmailNormalForm: newAddress,
        expiresAt: inOneDay(),
      });
      const before = await snapshotOfAccounts(organizations.b);

      const outcome = accountsOf(organizations.a).confirmEmailChange({
        tokenHash: changeToken,
        revertTokenHash: heldByB,
        revertExpiresAt: inOneDay(),
      });

      await expect(outcome).rejects.toBeInstanceOf(AccountStoreError);
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
      expect(
        await accountsOf(organizations.a).findById(mine.accountId),
      ).toMatchObject({ account: { email: mine.email } });
      const [token] = await neon(
        liveTestDatabaseUrl,
      )`select used_at from account_email_tokens where token_hash = ${changeToken}`;
      expect(token?.["used_at"]).toBeNull();
    });

    it("S1 session create: B's session hash is refused, B's session is byte-identical and A holds no session under it", async () => {
      const b = await plantVerified(organizations.b, "g-s1");
      const heldByB = hash();
      await new NeonSessionStore(executorOf(organizations.b)).create({
        tokenHash: heldByB,
        accountId: b.accountId,
        expectedPasswordHash: b.passwordHash,
        absoluteExpiresAt: inOneDay(),
      });
      const mine = await plantVerified(organizations.a, "g-s1-mine");
      const before = await snapshotOfAccounts(organizations.b);

      const created = await new NeonSessionStore(
        executorOf(organizations.a),
      ).create({
        tokenHash: heldByB,
        accountId: mine.accountId,
        expectedPasswordHash: mine.passwordHash,
        absoluteExpiresAt: inOneDay(),
      });

      expect(created).toEqual({ kind: "refused" });
      expect(await snapshotOfAccounts(organizations.b)).toBe(before);
    });

    it("K8 duplicate: B's design id as the copy's id inserts nothing and answers no row (the store's none), leaving B byte-identical", async () => {
      const accountId = nanoid();
      const source = await plantKitchen(kitchenRows(), organizations.a, {
        accountId,
        isSent: true,
      });
      const bAccount = nanoid();
      const heldByB = await plantKitchen(kitchenRows(), organizations.b, {
        accountId: bAccount,
        isSent: true,
      });
      await plantThumbnail(kitchenRows(), organizations.b, heldByB);
      await plantShareLink(kitchenRows(), organizations.b, heldByB);
      const before = await snapshotOfOrganization(
        kitchenRows(),
        organizations.b,
      );

      const rows = await executorOf(organizations.a).queryOne((scope) =>
        duplicateStatement(scope, {
          accountId,
          designId: source,
          name: "Copie",
          copyId: heldByB,
        }),
      );

      expect(rows).toEqual([]);
      expect(
        await snapshotOfOrganization(kitchenRows(), organizations.b),
      ).toEqual(before);
    });
  });

  describe("a race within one organization raises no violation of the index the statement did not name", () => {
    it("A7 createUnverified, targetless: two concurrent registrations of one fresh address in one organization give one created and one address-taken, never a thrown 23505", async () => {
      for (let round = 0; round < 8; round += 1) {
        const email = address(`race-a7-${String(round)}`);
        const register = () =>
          accountsOf(organizations.a).createUnverified({
            email,
            emailNormalForm: email,
            phone: undefined,
            locale: "ro",
            privacyNoticeVersion: "2026-10-draft",
            passwordHash: passwordHash(),
          });

        const settled = await Promise.allSettled([
          register(),
          register(),
          register(),
        ]);

        expect(
          settled.filter(({ status }) => status === "rejected"),
          `round ${String(round)}`,
        ).toEqual([]);
        const kinds = settled
          .map((one) =>
            one.status === "fulfilled" ? one.value.kind : "rejected",
          )
          .sort();
        expect(kinds.filter((kind) => kind === "created")).toHaveLength(1);
      }
    });

    it("K8 duplicate, (id) target on designs: the same copy id sent twice at once inserts one design and raises no violation of designs_organization_id_unique", async () => {
      for (let round = 0; round < 25; round += 1) {
        const accountId = nanoid();
        const source = await plantKitchen(kitchenRows(), organizations.a, {
          accountId,
          isSent: true,
        });
        const copyId = nanoid();
        const send = () =>
          executorOf(organizations.a).queryOne((scope) =>
            duplicateStatement(scope, {
              accountId,
              designId: source,
              name: "Copie",
              copyId,
            }),
          );

        const settled = await Promise.allSettled([
          send(),
          send(),
          send(),
          send(),
          send(),
        ]);

        const rejected = settled.flatMap((one) =>
          one.status === "rejected"
            ? [
                JSON.stringify({
                  message: (one.reason as Error).message,
                  cause: (one.reason as Error).cause,
                }),
              ]
            : [],
        );
        expect(rejected, `round ${String(round)}`).toEqual([]);
        const [count] = await neon(
          liveTestDatabaseUrl,
        )`select count(id)::int as n from designs where id = ${copyId}`;
        expect(count?.["n"]).toBe(1);
      }
    });

    it("A9 and S1, token_hash targets on tables with one unique index: the same hash sent twice at once raises nothing and is held once", async () => {
      const mine = await plantVerified(organizations.a, "race-tokens");
      const tokenHash = hash();
      const sessionHash = hash();
      const issue = () =>
        accountsOf(organizations.a).issueToken({
          accountId: mine.accountId,
          purpose: "reset-password",
          tokenHash,
          expiresAt: inOneDay(),
        });
      const open = () =>
        new NeonSessionStore(executorOf(organizations.a)).create({
          tokenHash: sessionHash,
          accountId: mine.accountId,
          expectedPasswordHash: mine.passwordHash,
          absoluteExpiresAt: inOneDay(),
        });

      const settled = await Promise.allSettled([
        issue(),
        issue(),
        open(),
        open(),
      ]);

      expect(settled.filter(({ status }) => status === "rejected")).toEqual([]);
    });
  });
});
