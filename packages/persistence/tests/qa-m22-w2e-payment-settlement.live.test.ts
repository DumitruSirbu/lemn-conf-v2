// Adversarial QA of intents, events and settlement on a real database: the shared counterexamples on
// `NeonPaymentIntentStore`, and the same matrix and seeded sequences the fake answers, held to the same model. It
// connects as the owner, so it shows the statements' behaviour and not isolation: that is the application-role file
// beside it.
import { afterAll, beforeAll, describe } from "vitest";

import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import type { CreditLedgerDatabase } from "./support/neon-credit-ledger-subject.js";
import { neonPaymentIntentSubject } from "./support/neon-payment-intent-subject.js";
import {
  describeMatrix,
  describeSequences,
  describeSettlementCounterexamples,
} from "./support/qa-m22-w2e-settlement-cases.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { holdSharedTestSchemaLock } from "./support/test-schema-lock.js";

holdSharedTestSchemaLock();

const SUITE_NAME = "payment settlement counterexamples (live test database)";
const SLUG_MARKER = "m22-qa-w2e-live-";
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

  const subject = neonPaymentIntentSubject(() => database);
  describeSettlementCounterexamples(subject);
  describeMatrix(subject);
  describeSequences(subject, { numRuns: 60, seed: 20270101, maxSteps: 14 });
});
