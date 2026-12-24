import { describe, expect, it } from "vitest";

import {
  FakeAccountStore,
  FakeAccountTables,
} from "../src/fake-account-store.js";
import type { HeldAccount, HeldEmailToken } from "../src/fake-account-store.js";
import type { OrganizationId } from "../src/organization-directory.js";
import { describeAccountTwoOrganizationContract } from "./support/account-two-organization-contract.js";
import type { AccountTwoOrganizationWorld } from "./support/account-two-organization-contract.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";

/**
 * Two `FakeAccountStore`s over one `FakeAccountTables`, as two organizations share one database (W4b-8). The contract is
 * the one `NeonAccountStore` passes in `neon-account-store.two-organizations.live.test.ts`.
 */
function twoOrganizationsOfOneDatabase(): AccountTwoOrganizationWorld {
  const tables = new FakeAccountTables();
  const a = new FakeAccountStore(FAKE_ORGANIZATION_A, { tables });
  const b = new FakeAccountStore(FAKE_ORGANIZATION_B, { tables });
  const rowsOf = <Row extends HeldAccount | HeldEmailToken>(
    rows: Map<string, Row>,
    organizationId: OrganizationId,
  ): Row[] =>
    [...rows.values()].filter((row) => row.organizationId === organizationId);
  return {
    a,
    b,
    organizationA: FAKE_ORGANIZATION_A,
    organizationB: FAKE_ORGANIZATION_B,
    snapshotOfB: () =>
      Promise.resolve(
        JSON.stringify([
          rowsOf(tables.accountsById, FAKE_ORGANIZATION_B),
          rowsOf(tables.tokensByHash, FAKE_ORGANIZATION_B),
        ]),
      ),
    organizationOfAccount: (accountId) =>
      Promise.resolve(tables.accountsById.get(accountId)?.organizationId),
    organizationOfToken: (tokenHash) =>
      Promise.resolve(tables.tokensByHash.get(tokenHash)?.organizationId),
  };
}

describeAccountTwoOrganizationContract(
  "FakeAccountStore, two organizations of one database",
  () => Promise.resolve(twoOrganizationsOfOneDatabase()),
);

describe("what only the fake's partition can show", () => {
  it("is partitioned: a second store of a database it was not given shares nothing", async () => {
    const first = new FakeAccountStore(FAKE_ORGANIZATION_A);
    const second = new FakeAccountStore(FAKE_ORGANIZATION_A);
    const created = await first.createUnverified({
      email: "alone@example.invalid",
      emailNormalForm: "alone@example.invalid",
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "2026-10-draft",
      passwordHash: `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`,
    });

    expect(created.kind).toBe("created");
    expect(second.heldAccounts()).toEqual([]);
  });

  it("shows its session-facing and held-row readers only its own organization's accounts and tokens", async () => {
    const world = twoOrganizationsOfOneDatabase();
    const created = await world.b.createUnverified({
      email: "b-only@example.invalid",
      emailNormalForm: "b-only@example.invalid",
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "2026-10-draft",
      passwordHash: `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`,
    });
    if (created.kind !== "created") throw new Error("not created");
    const a = world.a as FakeAccountStore;
    const b = world.b as FakeAccountStore;

    expect(a.sessionAccountOf(created.accountId)).toBeUndefined();
    expect(a.passwordHashOf(created.accountId)).toBeUndefined();
    expect(a.passwordChangedAtOf(created.accountId)).toBeUndefined();
    expect(a.heldProfileOf(created.accountId)).toBeUndefined();
    expect(a.heldAccounts()).toEqual([]);
    expect(() => {
      a.setRoleOf(created.accountId, "operator");
    }).toThrow();
    expect(b.sessionAccountOf(created.accountId)).toMatchObject({
      id: created.accountId,
    });
    expect(b.heldAccounts()).toHaveLength(1);
  });

  it("tells a revoke of A's sessions nothing of B: A's reset never calls B's revoke hook", async () => {
    const tables = new FakeAccountTables();
    const revoked: string[] = [];
    const a = new FakeAccountStore(FAKE_ORGANIZATION_A, {
      tables,
      revokeSessionsOf: (accountId) => {
        revoked.push(`A:${accountId}`);
      },
    });
    const b = new FakeAccountStore(FAKE_ORGANIZATION_B, {
      tables,
      revokeSessionsOf: (accountId) => {
        revoked.push(`B:${accountId}`);
      },
    });
    const hash = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
    const created = await b.createUnverified({
      email: "b@example.invalid",
      emailNormalForm: "b@example.invalid",
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "v",
      passwordHash: hash,
    });
    if (created.kind !== "created") throw new Error("not created");

    const outcome = await a.changePassword({
      accountId: created.accountId,
      expectedPasswordHash: hash,
      passwordHash: `$argon2id$v=19$m=19456,t=2,p=1$${"C".repeat(22)}$${"D".repeat(43)}`,
    });

    expect(outcome).toEqual({ kind: "stale" });
    expect(revoked).toEqual([]);
  });
});
