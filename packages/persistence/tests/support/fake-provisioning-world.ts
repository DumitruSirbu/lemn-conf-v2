import { FakeProvisioningDatabase } from "../../src/fake-provisioning-database.js";
import { FakeProvisioningSignUpStore } from "../../src/fake-provisioning-sign-up-store.js";
import {
  FAKE_BATCH_STATEMENTS,
  FakeProvisioningStore,
} from "../../src/fake-provisioning-store.js";
import type { FakeProvisioningStoreOptions } from "../../src/fake-provisioning-store.js";
import type {
  OrganizationRows,
  ProvisioningContractWorld,
  SignUpOwnerView,
} from "./provisioning-contract.js";

const TENANT_APEX = "tenants.example.test";
const START_OF_THE_TEST_DAY_MS = Date.UTC(2026, 11, 23);

export type MakeProvisioningStore = (
  database: FakeProvisioningDatabase,
  options: FakeProvisioningStoreOptions,
) => FakeProvisioningStore;

/**
 * The two fakes over one database, as the contract suite wants them. `makeStore` lets a test put a store with a planted
 * defect in the honest one's place.
 */
export function fakeProvisioningWorld(
  makeStore: MakeProvisioningStore = (database, options) =>
    new FakeProvisioningStore(database, options),
): Promise<ProvisioningContractWorld> {
  let nowMs = START_OF_THE_TEST_DAY_MS;
  let mintedCount = 0;
  let namedCount = 0;
  const database = new FakeProvisioningDatabase(() => nowMs);
  const mintId = (): string => {
    mintedCount += 1;
    return `mintedId${String(mintedCount).padStart(13, "0")}`;
  };
  const ownerViewOf = (tokenHash: string): SignUpOwnerView | undefined => {
    const row = [...database.committed().signUps.values()].find(
      (candidate) => candidate.tokenHash === tokenHash,
    );
    if (row === undefined) return undefined;
    return {
      isConsumed: row.consumedAtMs !== null,
      organizationId: row.organizationId,
      holdsEmail: row.email !== null || row.emailNormalForm !== null,
      holdsPasswordHash: row.passwordHash !== null,
    };
  };

  return Promise.resolve({
    signUps: new FakeProvisioningSignUpStore(database),
    provisioning: makeStore(database, { tenantApex: TENANT_APEX, mintId }),
    tenantApex: TENANT_APEX,
    statementsPerBatch: FAKE_BATCH_STATEMENTS.length,
    freshName: (base) => {
      namedCount += 1;
      return `${base}${String(namedCount)}`;
    },
    advanceTimeMs: (milliseconds) => {
      nowMs += milliseconds;
      return Promise.resolve();
    },
    plantOrganization: (slug, options) =>
      Promise.resolve(
        database.plantOrganization(slug, TENANT_APEX, options?.hostLabel),
      ),
    organizationIds: () =>
      Promise.resolve([...database.committed().organizations.keys()]),
    rowsOf: (organizationId): Promise<OrganizationRows> =>
      Promise.resolve(
        structuredClone(
          database.committed().organizations.get(organizationId) ?? {},
        ),
      ),
    signUpOf: (tokenHash) => Promise.resolve(ownerViewOf(tokenHash)),
    signUpRowsOfSlug: (slug) =>
      Promise.resolve(
        [...database.committed().signUps.values()].filter(
          (row) => row.slug === slug,
        ).length,
      ),
    failAtStatement: (statementIndex, kind) => {
      database.failAtStatement(statementIndex, kind);
      return Promise.resolve();
    },
    dropNextReply: () => {
      database.dropNextReply();
      return Promise.resolve();
    },
    batchesSent: () => Promise.resolve(database.batchesSent()),
  });
}
