// Adversarial QA of intents, events and settlement as the application role under forced row security: the same
// counterexamples, matrix and seeded sequences. The owner plants balances and reads which organization holds an event.
import { afterAll, beforeAll, describe } from "vitest";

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
import { requireTwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] payment settlement counterexamples as the application role (M22 W2-E): " +
      "DATABASE_URL, which this file needs to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "qa-w2e-settlement";
const SLUG_MARKER = "m22-qa-w2e-role-";
const SETUP_TIMEOUT_MS = 120_000;

describe.skipIf(!hasLiveDatabase)(
  "payment settlement counterexamples as the application role (application database)",
  () => {
    let database: CreditLedgerDatabase;
    /** Set as soon as the role pair is shown, so `afterAll` can clean even if `beforeAll` fails later. */
    let ownerUrlToClean: string | undefined;

    beforeAll(async () => {
      const { ownerUrl, applicationUrl } =
        await requireTwoRoleConnections(LABEL);
      ownerUrlToClean = ownerUrl;
      database = {
        ownerUrl,
        storeUrl: applicationUrl,
        organizations: await createTestOrganizations(ownerUrl, SLUG_MARKER),
      };
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      if (ownerUrlToClean === undefined) return;
      await removeMarkedOrganizations(ownerUrlToClean, SLUG_MARKER);
    }, SETUP_TIMEOUT_MS);

    const subject = neonPaymentIntentSubject(() => database);
    describeSettlementCounterexamples(subject);
    describeMatrix(subject);
    describeSequences(subject, { numRuns: 60, seed: 7, maxSteps: 14 });
  },
);
