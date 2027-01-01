// M22's ledger falsifiers (plan section 12.4) over separate executors, so each call is its own HTTP transaction. It
// connects as the owner; the application-role file beside it runs the same cases as the application role.
import { afterAll, beforeAll, describe } from "vitest";

import { describeCreditLedgerFalsifiers } from "./support/credit-ledger-falsifiers.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import type { CreditLedgerDatabase } from "./support/neon-credit-ledger-subject.js";
import { describeCreditLedgerAdversarialCases } from "./support/qa-m22-w2c-credit-ledger-cases.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

holdSharedTestSchemaLock();

const SUITE_NAME = "the credit ledger under concurrency (live test database)";
const SLUG_MARKER = "m22-ledger-race-live-";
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

  describeCreditLedgerFalsifiers(() => database);
  describeCreditLedgerAdversarialCases(() => database);
});
