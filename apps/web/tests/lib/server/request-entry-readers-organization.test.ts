import { DashboardStoreError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readActivePriceBook } from "@/lib/server/active-price-book";
import {
  readFirstVersionPage,
  readPredecessorOf,
  readVersion,
} from "@/lib/server/price-dashboard/admitted-page-reads";
import { absorbStoreFailure } from "@/lib/server/price-dashboard/admitted-failure";
import { DashboardStateUnreadableError } from "@/lib/server/price-dashboard/dashboard-state";
import { getPriceStores, type PriceStores } from "@/lib/server/price-stores";
import { UNAVAILABLE_PRICE_BOOK_STORE } from "@/lib/server/unavailable-price-stores";

import { freshAccountWorld } from "../../support/account-world";
import {
  forgetHeldPriceStores,
  holdPriceStores,
} from "../../support/held-price-stores";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../support/request-world";
import {
  ACME,
  ACME_HOST,
  directoryWithoutFallback,
} from "./organization/directory-for-tests";

// M18 W6a §5.5 (b): the readers a page or a route handler calls tell their organization from the request's host, once, and
// read that organization's stores. The seeded fakes give each organization a world of its own, so a reader that ignored the
// host would answer organization 2's version for acme's request.

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);

const reportNoPriceBook = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/price-book-log", () => ({ reportNoPriceBook }));

const LEMNARIA = LEMNARIA_ORGANIZATION_ID;

beforeEach(() => {
  freshAccountWorld();
  forgetHeldPriceStores();
  reportNoPriceBook.mockClear();
});

afterEach(forgetHeldPriceStores);

async function activeVersionIdOf(
  organization: typeof LEMNARIA,
): Promise<string> {
  const active = await (
    await getPriceStores(organization)
  ).priceBook.readActive();
  if (active.kind !== "found") throw new Error("the seed holds no version");
  return active.version.versionId;
}

async function versionIdOfActiveBook(): Promise<string> {
  const root = await readActivePriceBook();
  if (root.kind !== "active") throw new Error("no book was read");
  return root.versionId;
}

describe("readActivePriceBook() with no stores", () => {
  it("reads the book of the organization the request's host names", async () => {
    serveRequestsFrom(ACME_HOST);

    expect(await versionIdOfActiveBook()).toBe(
      await activeVersionIdOf(ACME.id),
    );
    expect(await versionIdOfActiveBook()).not.toBe(
      await activeVersionIdOf(LEMNARIA),
    );
  });

  it("reads the fallback organization's book for a host that maps to nothing but the fallback", async () => {
    expect(await versionIdOfActiveBook()).toBe(
      await activeVersionIdOf(LEMNARIA),
    );
  });

  it("resolves nothing when stores are handed in: a host that maps to no organization is not a 404 for it", async () => {
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom("unmapped.invalid");
    const lemnaria = await getPriceStores(LEMNARIA);

    const root = await readActivePriceBook(lemnaria, LEMNARIA_ORGANIZATION_ID);

    expect(root.kind).toBe("active");
    await expect(readActivePriceBook()).rejects.toThrow();
  });
});

describe("the admitted page reads", () => {
  it("list the versions of the organization the request's host names", async () => {
    serveRequestsFrom(ACME_HOST);

    const page = await readFirstVersionPage();

    expect(page.versions.map(({ versionId }) => versionId)).toEqual([
      await activeVersionIdOf(ACME.id),
    ]);
  });

  it("read one version of that organization, and none of another's", async () => {
    serveRequestsFrom(ACME_HOST);
    const lemnariaVersionId = await activeVersionIdOf(LEMNARIA);

    expect(
      (await readVersion(await activeVersionIdOf(ACME.id)))?.sequenceNumber,
    ).toBe(1);
    expect(await readVersion(lemnariaVersionId)).toBeUndefined();
  });

  it("walk the history of that organization for a predecessor", async () => {
    serveRequestsFrom(ACME_HOST);

    const predecessor = await readPredecessorOf(2);

    expect(predecessor?.versionId).toBe(await activeVersionIdOf(ACME.id));
  });
});

describe("absorbStoreFailure's reading of whether the held stores are the stub", () => {
  const OUTAGE = new DashboardStoreError(
    "read the active price version",
    "unavailable",
  );

  async function holdStubForAcmeAndRealForLemnaria(): Promise<void> {
    const real = await getPriceStores(LEMNARIA);
    holdPriceStores(real, LEMNARIA);
    holdPriceStores(
      { ...real, priceBook: UNAVAILABLE_PRICE_BOOK_STORE } as PriceStores,
      ACME.id,
    );
  }

  it("writes no second line for an outage when the request's organization holds the stub stores", async () => {
    await holdStubForAcmeAndRealForLemnaria();
    serveRequestsFrom(ACME_HOST);

    await absorbStoreFailure(OUTAGE);

    expect(reportNoPriceBook).not.toHaveBeenCalled();
  });

  it("writes the line for the same outage when the request's organization holds real stores", async () => {
    await holdStubForAcmeAndRealForLemnaria();

    await absorbStoreFailure(OUTAGE);

    expect(reportNoPriceBook).toHaveBeenCalledExactlyOnceWith({
      organizationId: LEMNARIA,
      cause: "store-unavailable",
      store: {
        operation: "read the active price version",
        kind: "unavailable",
      },
    });
  });

  it("names the organization the request's host names on the line it writes, not organization 2", async () => {
    holdPriceStores(await getPriceStores(LEMNARIA), LEMNARIA);
    holdPriceStores(await getPriceStores(ACME.id), ACME.id);
    serveRequestsFrom(ACME_HOST);

    await absorbStoreFailure(OUTAGE);

    expect(reportNoPriceBook).toHaveBeenCalledExactlyOnceWith({
      organizationId: ACME.id,
      cause: "store-unavailable",
      store: {
        operation: "read the active price version",
        kind: "unavailable",
      },
    });
  });

  it("names the organization the request's host names on the account line of a stored value that is not what the store declares", async () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    serveRequestsFrom(ACME_HOST);

    await absorbStoreFailure(new DashboardStateUnreadableError("book"));

    expect(error).toHaveBeenCalledExactlyOnceWith("[account]", {
      organizationId: ACME.id,
      event: "staff-prices",
      outcome: "unavailable",
    });
  });
});
