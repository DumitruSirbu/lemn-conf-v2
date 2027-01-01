// Against the application database, as the application role, once `0064`, `0065` and their grants are applied: the
// store contract and the ledger falsifiers over forced row security. The owner plants the grants and reads what the
// stores are judged by, through `requireTwoRoleConnections(…).ownerUrl`.
import { afterAll, beforeAll, describe } from "vitest";

import { describeCreditLedgerStoreContract } from "./support/credit-ledger-contract.js";
import { describeCreditLedgerFalsifiers } from "./support/credit-ledger-falsifiers.js";
import { neonCreditLedgerSubject } from "./support/neon-credit-ledger-subject.js";
import type { CreditLedgerDatabase } from "./support/neon-credit-ledger-subject.js";
import { describeCreditLedgerAdversarialCases } from "./support/qa-m22-w2c-credit-ledger-cases.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] the credit ledger store as the application role under row security (M22 W2): " +
      "DATABASE_URL, which this file needs to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "credit-ledger-store";
const SLUG_MARKER = "m22-ledger-role-";
const SETUP_TIMEOUT_MS = 120_000;

describe.skipIf(!hasLiveDatabase)(
  "the credit ledger store as the application role under row security (application database)",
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

    describeCreditLedgerStoreContract(neonCreditLedgerSubject(() => database));
    describeCreditLedgerFalsifiers(() => database);
    describeCreditLedgerAdversarialCases(() => database);
  },
);
