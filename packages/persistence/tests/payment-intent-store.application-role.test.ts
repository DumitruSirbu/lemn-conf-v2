// Against the application database, as the application role, once `0064` to `0067` and their grants are applied: the
// intent store contract and the settlement's races over forced row security. The owner plants what no store writes and
// reads what the stores are judged by, through `requireTwoRoleConnections(…).ownerUrl`.
import { afterAll, beforeAll, describe } from "vitest";

import type { CreditLedgerDatabase } from "./support/neon-credit-ledger-subject.js";
import { neonPaymentIntentSubject } from "./support/neon-payment-intent-subject.js";
import { describePaymentIntentStoreContract } from "./support/payment-intent-contract.js";
import { describeSettlementFalsifiers } from "./support/settlement-falsifiers.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] the payment intent store as the application role under row security (M22 W2): " +
      "DATABASE_URL, which this file needs to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "payment-intent-store";
const SLUG_MARKER = "m22-intent-role-";
const SETUP_TIMEOUT_MS = 120_000;

describe.skipIf(!hasLiveDatabase)(
  "the payment intent store as the application role under row security (application database)",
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

    describePaymentIntentStoreContract(
      neonPaymentIntentSubject(() => database),
    );
    describeSettlementFalsifiers(() => database);
  },
);
