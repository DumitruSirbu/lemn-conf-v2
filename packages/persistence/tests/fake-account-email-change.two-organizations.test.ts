import { randomBytes } from "node:crypto";

import {
  FakeAccountStore,
  FakeAccountTables,
} from "../src/fake-account-store.js";
import { describeEmailChangeTwoOrganizationContract } from "./support/account-email-change-contract.js";
import type {
  EmailChangeWorld,
  PlantedAccount,
  Side,
} from "./support/account-email-change-contract.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";

/**
 * The e-mail change's two-organization contract over the in-memory fake: two stores over one `FakeAccountTables`, as the
 * Neon contract has two executors over one database. The fake's accounts are planted through its own port (register, then
 * confirm the address), which is all a verified account needs here.
 */
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const HASH_BYTES = 32;
const SALT_BYTES = 11;
const DIGEST_BYTES = 22;

function aHash(): string {
  return randomBytes(HASH_BYTES).toString("hex");
}

function aPasswordHash(): string {
  const salt = randomBytes(SALT_BYTES).toString("hex");
  const digest = randomBytes(DIGEST_BYTES).toString("hex").slice(0, 43);
  return `$argon2id$v=19$m=19456,t=2,p=1$${salt}$${digest}`;
}

function newFakeEmailChangeWorld(): EmailChangeWorld {
  const tables = new FakeAccountTables();
  const organizations = { a: FAKE_ORGANIZATION_A, b: FAKE_ORGANIZATION_B };
  const stores = {
    a: new FakeAccountStore(organizations.a, { tables }),
    b: new FakeAccountStore(organizations.b, { tables }),
  };

  async function plantAccount(
    side: Side,
    email: string,
  ): Promise<PlantedAccount> {
    const store = stores[side];
    const passwordHash = aPasswordHash();
    const created = await store.createUnverified({
      email,
      emailNormalForm: email,
      phone: undefined,
      locale: "ro",
      privacyNoticeVersion: "2026-10-draft",
      passwordHash,
    });
    if (created.kind !== "created") throw new Error("the address was taken");
    const tokenHash = aHash();
    await store.issueToken({
      accountId: created.accountId,
      purpose: "verify-email",
      tokenHash,
      expiresAt: new Date(Date.now() + ONE_DAY_MS),
    });
    const confirmed = await store.confirmEmail({
      tokenHash,
      accountId: created.accountId,
      verifiedPasswordHash: passwordHash,
    });
    if (confirmed.kind !== "confirmed") throw new Error("could not verify");
    return { accountId: created.accountId, email, passwordHash };
  }

  function snapshot(side: Side): Promise<readonly string[]> {
    const organization = organizations[side];
    const accounts = [...tables.accountsById.values()]
      .filter((held) => held.organizationId === organization)
      .sort((left, right) => left.id.localeCompare(right.id))
      .map((held) => `account ${JSON.stringify(held)}`);
    const tokens = [...tables.tokensByHash.values()]
      .filter((held) => held.organizationId === organization)
      .sort((left, right) => left.tokenHash.localeCompare(right.tokenHash))
      .map((held) => `token ${JSON.stringify(held)}`);
    return Promise.resolve([...accounts, ...tokens]);
  }

  function organizationOfToken(tokenHash: string): Promise<Side | undefined> {
    const held = tables.tokensByHash.get(tokenHash);
    if (held === undefined) return Promise.resolve(undefined);
    return Promise.resolve(held.organizationId === organizations.a ? "a" : "b");
  }

  return {
    operations: (side) => stores[side],
    plantAccount,
    snapshot,
    organizationOfToken,
    heldRevertHashFailure: Error,
  };
}

describeEmailChangeTwoOrganizationContract("FakeAccountStore", () =>
  Promise.resolve(newFakeEmailChangeWorld()),
);
