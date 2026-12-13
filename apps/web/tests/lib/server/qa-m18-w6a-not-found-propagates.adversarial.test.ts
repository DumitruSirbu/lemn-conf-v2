import { DashboardStoreError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readActivePriceBook } from "@/lib/server/active-price-book";
import { absorbStoreFailure } from "@/lib/server/price-dashboard/admitted-failure";
import {
  readFirstVersionPage,
  readPredecessorOf,
  readVersion,
} from "@/lib/server/price-dashboard/admitted-page-reads";
import {
  readDeletionFactsOfPage,
  forgetRememberedDeletionFacts,
} from "@/lib/server/price-dashboard/deletion-facts";
import { readKitchenDefaultsForAdmittedPage } from "@/lib/server/price-dashboard/new-kitchen-defaults";
import {
  readDashboardReadingForAdmittedPage,
  readDashboardStateForAdmittedPage,
  readDraftForAdmittedPage,
} from "@/lib/server/price-dashboard/price-dashboard-service";

import { freshAccountWorld } from "../../support/account-world";
import { forgetHeldPriceStores } from "../../support/held-price-stores";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../support/request-world";
import { directoryWithoutFallback } from "./organization/directory-for-tests";

// M18 W6a plan section 5.5 (b), "must not happen": a request entry that resolves its organization inside a `try` turns
// the framework's `404` for an unmapped host into a defect line or a `503`. Each reader a page or a route handler calls
// is asked, on a host that maps to nothing and has no fallback, for the framework's own not-found error and nothing
// softer: not an `unavailable` reading, not a swallowed rejection, and not a line written down as a store failure.

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);

const reportNoPriceBook = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/price-book-log", () => ({ reportNoPriceBook }));

const NOT_FOUND = { digest: "NEXT_HTTP_ERROR_FALLBACK;404" };
const A_VERSION_ID = "V".repeat(21);

beforeEach(() => {
  freshAccountWorld();
  forgetHeldPriceStores();
  forgetRememberedDeletionFacts();
  reportNoPriceBook.mockClear();
  useOrganizationDirectory(directoryWithoutFallback());
  serveRequestsFrom("unmapped.invalid");
});

afterEach(forgetHeldPriceStores);

const EVERY_REQUEST_ENTRY_READER: readonly (readonly [
  string,
  () => Promise<unknown>,
])[] = [
  ["readActivePriceBook()", () => readActivePriceBook()],
  ["readFirstVersionPage()", () => readFirstVersionPage()],
  ["readVersion(id)", () => readVersion(A_VERSION_ID)],
  ["readPredecessorOf(2)", () => readPredecessorOf(2)],
  [
    "readDeletionFactsOfPage(...)",
    () =>
      readDeletionFactsOfPage({
        book: {} as never,
        changes: [],
        memoKey: {
          draftRevision: "0",
          activeSequence: 1,
          availabilityRevision: "0",
        },
      } as never),
  ],
  [
    "readKitchenDefaultsForAdmittedPage()",
    () => readKitchenDefaultsForAdmittedPage(),
  ],
  [
    "readDashboardStateForAdmittedPage()",
    () => readDashboardStateForAdmittedPage(),
  ],
  [
    "readDashboardReadingForAdmittedPage()",
    () => readDashboardReadingForAdmittedPage(),
  ],
  ["readDraftForAdmittedPage()", () => readDraftForAdmittedPage()],
];

describe("a host that names no organization is the framework's 404 at every request-entry reader", () => {
  it.each(EVERY_REQUEST_ENTRY_READER)(
    "%s throws the not-found error and writes no store-failure line",
    async (_name, read) => {
      await expect(read()).rejects.toMatchObject(NOT_FOUND);

      expect(reportNoPriceBook).not.toHaveBeenCalled();
    },
  );

  it("absorbStoreFailure does not read an outage as 'not the stub' when the host names no organization", async () => {
    const outage = new DashboardStoreError(
      "read the active price version",
      "unavailable",
    );

    await expect(absorbStoreFailure(outage)).rejects.toMatchObject(NOT_FOUND);

    expect(reportNoPriceBook).not.toHaveBeenCalled();
  });
});
