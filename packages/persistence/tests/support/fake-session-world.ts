import { randomBytes } from "node:crypto";

import {
  createFakeAccountAndSessionStores,
  newFakeAccountAndSessionTables,
} from "../../src/fake-session-store.js";
import type { FakeAccountAndSessionTables } from "../../src/fake-session-store.js";
import type { OrganizationId } from "../../src/organization-directory.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./fake-organizations.js";
import type {
  SessionOrganizationWorld,
  TwoOrganizationSessionWorld,
} from "./session-two-organizations-contract.js";

const ONE_DAY_MS = 86_400_000;
const MILLISECONDS_PER_SECOND = 1_000;
const PHC_SALT_LENGTH = 22;
const PHC_DIGEST_LENGTH = 43;

/** An argon2id PHC string of the shape the stores check, different on every call. */
function newPasswordHash(): string {
  const salt = randomBytes(11).toString("hex").toUpperCase();
  const digest = randomBytes(22).toString("hex").toUpperCase();
  return `$argon2id$v=19$m=19456,t=2,p=1$${salt.slice(0, PHC_SALT_LENGTH)}$${digest.slice(0, PHC_DIGEST_LENGTH).padEnd(PHC_DIGEST_LENGTH, "A")}`;
}

/** One organization's account and session fakes over the database two organizations share. */
export function newFakeSessionWorldOf(
  organizationId: OrganizationId,
  tables: FakeAccountAndSessionTables,
  now: () => Date,
): SessionOrganizationWorld {
  const { accounts, sessions } = createFakeAccountAndSessionStores(
    organizationId,
    now,
    tables,
  );
  return {
    organizationId,
    sessions,
    async plantAccount() {
      const passwordHash = newPasswordHash();
      const email = `${randomBytes(8).toString("hex")}@example.test`;
      const created = await accounts.createUnverified({
        email,
        emailNormalForm: email,
        phone: undefined,
        locale: "ro",
        privacyNoticeVersion: "2026-10-draft",
        passwordHash,
      });
      if (created.kind !== "created") {
        throw new Error("the account was not planted");
      }
      return { accountId: created.accountId, passwordHash };
    },
    plantSession(
      accountId,
      { lastSeenSecondsAgo = 0, isRevoked = false } = {},
    ) {
      const tokenHash = randomBytes(32).toString("hex");
      const at = now();
      tables.sessions.sessionsByHash.set(tokenHash, {
        organizationId,
        tokenHash,
        accountId,
        createdAt: at,
        absoluteExpiresAt: new Date(at.getTime() + ONE_DAY_MS),
        lastSeenAt: new Date(
          at.getTime() - lastSeenSecondsAgo * MILLISECONDS_PER_SECOND,
        ),
        revokedAt: isRevoked ? at : undefined,
      });
      return Promise.resolve(tokenHash);
    },
    rawSession(tokenHash) {
      const held = tables.sessions.sessionsByHash.get(tokenHash);
      return Promise.resolve(
        held === undefined
          ? undefined
          : {
              organizationId: held.organizationId,
              snapshot: JSON.stringify(held),
            },
      );
    },
  };
}

/** Organizations A and B of one in-memory database, on one fixed clock. */
export function newTwoOrganizationFakeSessionWorld(): TwoOrganizationSessionWorld {
  const tables = newFakeAccountAndSessionTables();
  const instant = Date.now();
  const now = () => new Date(instant);
  return {
    a: newFakeSessionWorldOf(FAKE_ORGANIZATION_A, tables, now),
    b: newFakeSessionWorldOf(FAKE_ORGANIZATION_B, tables, now),
  };
}
