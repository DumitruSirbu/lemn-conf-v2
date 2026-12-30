import "server-only";

import { cache } from "react";

import { absorbStoreFailure } from "@/lib/server/price-dashboard/admitted-failure";
import type { DashboardDraftReading } from "@/lib/server/price-dashboard/dashboard-state";
import {
  readDashboardReadingForAdmittedPage,
  readDashboardStateForAdmittedPage,
  readDraftForAdmittedPage,
  readStateWire,
  type StateWireReading,
} from "@/lib/server/price-dashboard/price-dashboard-service";

import type { DashboardStateWire } from "./price-dashboard-wire-contract";

/** Deliberately not memoised, unlike the reads below: the caller names the organization. */
export { readStateWire };
export { readDeletionFactsOfPage } from "@/lib/server/price-dashboard/deletion-facts";
export {
  readFirstVersionPage,
  readPredecessorOf,
  readVersion,
} from "@/lib/server/price-dashboard/admitted-page-reads";

/** What a read for an admitted page came to: the value, or a store that failed. */
export type AdmittedRead<Value> =
  | { readonly kind: "read"; readonly value: Value }
  | { readonly kind: "unavailable" };

/**
 * A store that fails is nothing to show; `absorbStoreFailure` writes down what is worth it and throws on what is a
 * defect.
 */
export async function readAdmitted<Value>(
  read: () => Promise<Value>,
): Promise<AdmittedRead<Value>> {
  try {
    return { kind: "read", value: await read() };
  } catch (failure) {
    await absorbStoreFailure(failure);
    return { kind: "unavailable" };
  }
}

// Each read below is memoised for one server render by React's `cache`, so a render asks the store once. Pages only: a
// route handler that writes reads the state itself, and nothing here outlives its request.

export const readStateOrNothing: () => Promise<DashboardStateWire | undefined> =
  cache(async () => {
    const read = await readAdmitted(readDashboardStateForAdmittedPage);
    return read.kind === "read" ? read.value : undefined;
  });

/** The state with the answer a draft that cannot be read gives, which `readStateOrNothing` does not tell apart. */
export const readStateReading: () => Promise<AdmittedRead<StateWireReading>> =
  cache(() => readAdmitted(readDashboardReadingForAdmittedPage));

/** The draft alone, read by the staff frame's count of waiting prices on every page. */
export const readDraftReading: () => Promise<
  AdmittedRead<DashboardDraftReading>
> = cache(() => readAdmitted(readDraftForAdmittedPage));
