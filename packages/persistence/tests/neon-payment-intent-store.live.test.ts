// The store contract on `NeonPaymentIntentStore`, over two organizations this file creates. It connects as the owner,
// which bypasses row security, so it shows the statements' behaviour and not isolation: that is the application-role
// file beside it.
import { afterAll, beforeAll, describe } from "vitest";

import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import type { CreditLedgerDatabase } from "./support/neon-credit-ledger-subject.js";
import { neonPaymentIntentSubject } from "./support/neon-payment-intent-subject.js";
import { describePaymentIntentStoreContract } from "./support/payment-intent-contract.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

holdSharedTestSchemaLock();

const SUITE_NAME = "NeonPaymentIntentStore (live test database)";
const SLUG_MARKER = "m22-intent-store-live-";
const SETUP_TIMEOUT_MS = 120_000;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  let database: CreditLedgerDatabase;

  beforeAll(async () => {
    database = {
      ownerUrl: liveTestDatabaseUrl,
      storeUrl: liveTestDatabaseUrl,
      organizations: await createTestOrganizations(
        liveTestDatabaseUrl,
        SLUG_MARKER,
      ),
    };
  }, SETUP_TIMEOUT_MS);

  afterAll(async () => {
    await removeMarkedOrganizations(liveTestDatabaseUrl, SLUG_MARKER);
  }, SETUP_TIMEOUT_MS);

  describePaymentIntentStoreContract(neonPaymentIntentSubject(() => database));
});
