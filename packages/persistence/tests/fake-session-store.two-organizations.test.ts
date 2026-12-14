import { describe, expect, it } from "vitest";

import {
  createFakeAccountAndSessionStores,
  newFakeAccountAndSessionTables,
} from "../src/fake-session-store.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { newTwoOrganizationFakeSessionWorld } from "./support/fake-session-world.js";
import { describeSessionTwoOrganizationContract } from "./support/session-two-organizations-contract.js";

/**
 * `FakeSessionStore` and the joined factory partitioned by organization (M18 W4b-8): the contract `NeonSessionStore`
 * also passes, and what only the fake can show: the reset seam, the held rows and the joined accounts.
 */
const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const ONE_DAY_MS = 86_400_000;

describeSessionTwoOrganizationContract(
  "FakeSessionStore",
  () => Promise.resolve(newTwoOrganizationFakeSessionWorld()),
  "is-kept",
);

describe("the joined fakes of two organizations over one database", () => {
  it("revokeSessionsOf of one organization revokes only that organization's rows of the account id", () => {
    const tables = newFakeAccountAndSessionTables();
    const a = createFakeAccountAndSessionStores(
      FAKE_ORGANIZATION_A,
      undefined,
      tables,
    );
    const accountId = "x".repeat(21);
    const foreign = "f".repeat(64);
    tables.sessions.sessionsByHash.set(foreign, {
      organizationId: FAKE_ORGANIZATION_B,
      tokenHash: foreign,
      accountId,
      createdAt: new Date(),
      absoluteExpiresAt: new Date(Date.now() + ONE_DAY_MS),
      lastSeenAt: new Date(),
      revokedAt: undefined,
    });

    a.sessions.revokeSessionsOf(accountId, new Date());

    expect(tables.sessions.sessionsByHash.get(foreign)?.revokedAt).toBe(
      undefined,
    );
  });

  it("heldSessions lists only the organization's own rows", () => {
    const tables = newFakeAccountAndSessionTables();
    const a = createFakeAccountAndSessionStores(
      FAKE_ORGANIZATION_A,
      undefined,
      tables,
    );
    for (const [organizationId, tokenHash] of [
      [FAKE_ORGANIZATION_A, "a".repeat(64)],
      [FAKE_ORGANIZATION_B, "b".repeat(64)],
    ] as const) {
      tables.sessions.sessionsByHash.set(tokenHash, {
        organizationId,
        tokenHash,
        accountId: "x".repeat(21),
        createdAt: new Date(),
        absoluteExpiresAt: new Date(Date.now() + ONE_DAY_MS),
        lastSeenAt: new Date(),
        revokedAt: undefined,
      });
    }

    expect(a.sessions.heldSessions().map((held) => held.tokenHash)).toEqual([
      "a".repeat(64),
    ]);
  });

  it("an account of one organization has no session in the other, through the joined factory", async () => {
    const tables = newFakeAccountAndSessionTables();
    const a = createFakeAccountAndSessionStores(
      FAKE_ORGANIZATION_A,
      undefined,
      tables,
    );
    const b = createFakeAccountAndSessionStores(
      FAKE_ORGANIZATION_B,
      undefined,
      tables,
    );
    const created = await b.accounts.createUnverified({
      email: "b@example.test",
      emailNormalForm: "b@example.test",
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "2026-10-draft",
      passwordHash: PASSWORD_HASH,
    });
    if (created.kind !== "created") throw new Error("not created");

    const creation = await a.sessions.create({
      tokenHash: "c".repeat(64),
      accountId: created.accountId,
      expectedPasswordHash: PASSWORD_HASH,
      absoluteExpiresAt: new Date(Date.now() + ONE_DAY_MS),
    });

    expect(creation).toEqual({ kind: "refused" });
    expect(a.accounts.passwordHashOf(created.accountId)).toBeUndefined();
  });
});
