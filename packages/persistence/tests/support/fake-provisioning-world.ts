import { randomBytes } from "node:crypto";

import { FakeProvisioningDatabase } from "../../src/fake-provisioning-database.js";
import { FakeProvisioningSignUpStore } from "../../src/fake-provisioning-sign-up-store.js";
import {
  FAKE_BATCH_STATEMENTS,
  FakeProvisioningStore,
} from "../../src/fake-provisioning-store.js";
import type { FakeProvisioningStoreOptions } from "../../src/fake-provisioning-store.js";
import { provisioningRequestOf } from "./provisioning-contract.js";
import type {
  OrganizationRows,
  ProvisioningContractWorld,
  SignUpOwnerView,
} from "./provisioning-contract.js";

const TENANT_APEX = "tenants.example.test";
const PLATFORM_SIGN_UP_HOST = `join.${TENANT_APEX}`;
const START_OF_THE_TEST_DAY_MS = Date.UTC(2026, 11, 23);

/** The tag every name of this run carries, and a count over all worlds of the run, so that no two names meet. */
const RUN_TAG = randomBytes(3).toString("hex");
let namesMade = 0;

/** The three parts of a world that a test may put a planted defect in the honest one's place of. */
export interface FakeWorldParts {
  readonly makeDatabase?: (
    readClockMs: () => number,
  ) => FakeProvisioningDatabase;
  readonly makeSignUps?: (
    database: FakeProvisioningDatabase,
  ) => FakeProvisioningSignUpStore;
  readonly makeStore?: (
    database: FakeProvisioningDatabase,
    options: FakeProvisioningStoreOptions,
  ) => FakeProvisioningStore;
}

export interface FakeWorld extends ProvisioningContractWorld {
  readonly database: FakeProvisioningDatabase;
}

/**
 * The two fakes over one database, as the contract suite wants them. A part of `parts` takes the honest one's place, so
 * a test can plant a defect in the database, the sign-up store or the provisioning store.
 */
export function fakeProvisioningWorld(
  parts: FakeWorldParts = {},
): Promise<FakeWorld> {
  let nowMs = START_OF_THE_TEST_DAY_MS;
  let mintedCount = 0;
  const database = (
    parts.makeDatabase ?? ((clock) => new FakeProvisioningDatabase(clock))
  )(() => nowMs);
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
    };
  };
  const options: FakeProvisioningStoreOptions = {
    tenantApex: TENANT_APEX,
    platformSignUpHost: PLATFORM_SIGN_UP_HOST,
    mintId,
  };

  return Promise.resolve({
    database,
    signUps: (
      parts.makeSignUps ?? ((db) => new FakeProvisioningSignUpStore(db))
    )(database),
    provisioning: (
      parts.makeStore ?? ((db, opts) => new FakeProvisioningStore(db, opts))
    )(database, options),
    tenantApex: TENANT_APEX,
    platformSignUpHost: PLATFORM_SIGN_UP_HOST,
    statementsPerBatch: FAKE_BATCH_STATEMENTS.length,
    freshName: (base) => {
      namesMade += 1;
      return `${base}${RUN_TAG}${String(namesMade)}`;
    },
    advanceTimeMs: (milliseconds) => {
      nowMs += milliseconds;
      return Promise.resolve();
    },
    cleanUp: () => {
      database.commit({ signUps: new Map(), organizations: new Map() });
      return Promise.resolve();
    },
    plantOrganization: (slug, planted) =>
      Promise.resolve(
        database.plantOrganization(slug, TENANT_APEX, planted?.hostLabel),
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
    commitBetweenSettlementReads: (tokenHash) => {
      const otherCall = new FakeProvisioningStore(database, options);
      database.interleaveBetweenSettlementReads(async () => {
        await otherCall.provisionOrganization(provisioningRequestOf(tokenHash));
      });
      return Promise.resolve();
    },
    batchesSent: () => Promise.resolve(database.batchesSent()),
  });
}
