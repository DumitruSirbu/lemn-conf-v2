import {
  deleteDesignsForTests,
  findDesignIdsForTests,
  findWriteTokenHashesForTests,
  deleteRateLimitCountersForTests,
} from "@lemnaria/persistence";

import { ALL_LIMIT_POLICIES } from "../../../src/lib/server/rate-limit/limit-policy";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";
import {
  bucketKeyOfCredential,
  bucketKeyOfTheRun,
  secretOfThisRun,
} from "../../e2e/support/e2e-rate-limit-run";
import { countOf } from "../../e2e-signup/support/owner-database";
import { lemnariaDesignsRecorded } from "./run-files";

// What the journey makes on Lemnaria's side, and how it is taken away. The journey reads Lemnaria as a visitor, and a
// visitor's kitchen is a design row (and the counters that counted the request that made it). The run holds the id of
// every design it made, written the moment it was made, and no other row of organization 2 is deleted: not by a
// pattern, not by an age, and not an id the run did not record. The counters are named by their keys, computed from the
// run's secret, which no other run holds.

export const LEMNARIA_ID = LEMNARIA_ORGANIZATION_ID;

export interface LemnariaRemoval {
  readonly designsRecorded: number;
  readonly designsRemoved: number;
  readonly counterRowsRemoved: number;
  readonly designsLeft: number;
}

export async function removeWhatTheRunMadeOnLemnaria(): Promise<LemnariaRemoval> {
  const designIds = lemnariaDesignsRecorded();
  const secret = secretOfThisRun();
  // The write credentials' counters are named by hashes only the design's row holds, so they go while it still exists.
  const hashes = await findWriteTokenHashesForTests(LEMNARIA_ID, designIds);
  const credentialKeys = hashes.map((hash) =>
    bucketKeyOfCredential(secret, hash),
  );
  // Every limit the application declares, since the run cannot know which a visitor's requests were counted under.
  const blockKeys = ALL_LIMIT_POLICIES.map(({ name }) =>
    bucketKeyOfTheRun(secret, name),
  );
  const counters = await deleteRateLimitCountersForTests(LEMNARIA_ID, [
    ...credentialKeys,
    ...blockKeys,
  ]);
  const present = await findDesignIdsForTests(designIds);
  await deleteDesignsForTests(LEMNARIA_ID, designIds);
  const left = await findDesignIdsForTests(designIds);
  return {
    designsRecorded: designIds.length,
    designsRemoved: present.length,
    counterRowsRemoved: counters.rowsRemoved,
    designsLeft: left.length,
  };
}

/** Organization 2 must hold a published price book for step 5 to say anything: no price is not a price. */
export async function lemnariaPublishedVersionCount(): Promise<number> {
  return countOf(
    "select count(*)::int as count from price_book_versions where organization_id = $1::bigint",
    [LEMNARIA_ID],
  );
}
