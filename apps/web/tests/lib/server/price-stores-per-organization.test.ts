import { SAMPLE_PRICE_BOOK } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import {
  getPriceStores,
  PRICE_STORES_BY_ORGANIZATION_KEY,
  type PriceStores,
} from "@/lib/server/price-stores";

import { freshAccountWorld } from "../../support/account-world";
import { forgetHeldPriceStores } from "../../support/held-price-stores";
import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";
import { signedInAs } from "../../support/staff-world";
import { ACME } from "./organization/directory-for-tests";

// One seeded world per organization (M18 W6a §5.4): the fakes of A and of B share no table, so what A's dashboard
// publishes is never what B's customers are priced under. Development and test select the seeded fakes.

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);

const LEMNARIA = LEMNARIA_ORGANIZATION_ID;
const ACME_ID = ACME.id;

beforeEach(() => {
  freshAccountWorld();
  forgetHeldPriceStores();
});

afterEach(forgetHeldPriceStores);

async function activeVersionIdOf(stores: PriceStores): Promise<string> {
  const active = await stores.priceBook.readActive();
  if (active.kind !== "found") throw new Error("the seed holds no version");
  return active.version.versionId;
}

async function publishSecondVersionTo(stores: PriceStores): Promise<string> {
  const publisher = await signedInAs(
    { role: "administrator" },
    "second-publisher@example.test",
  );
  const draft = await stores.priceBook.readDraft();
  const { revision } = await stores.availability.readCurrent();
  const published = await stores.priceBook.publish({
    expectedDraftRevision: draft.draftRevision,
    expectedActiveSequence: 1,
    expectedAvailabilityRevision: revision,
    createdItems: [],
    deletedItems: [],
    label: "Version 2",
    note: "",
    book: SAMPLE_PRICE_BOOK,
    changeSummary: [],
    audit: {
      session: {
        sessionTokenHash: publisher.session.tokenHash,
        idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
      },
      entry: {
        action: "price-published",
        detail: { provisional: SAMPLE_PRICE_BOOK.amountsProvisional },
      },
    },
  });
  if (published.kind !== "ok") throw new Error("a second publish was refused");
  return published.versionId;
}

describe("getPriceStores(organization)", () => {
  it("names the organization: a call with none does not compile", () => {
    // @ts-expect-error the organization is required, and no ambient one stands in for it
    const withNoOrganization = (): Promise<PriceStores> => getPriceStores();

    expect(withNoOrganization).toBeTypeOf("function");
  });

  it("holds one entry for each organization, the same one for every call after the first", async () => {
    const lemnaria = await getPriceStores(LEMNARIA);
    const acme = await getPriceStores(ACME_ID);

    expect(acme).not.toBe(lemnaria);
    expect(await getPriceStores(LEMNARIA)).toBe(lemnaria);
    expect(await getPriceStores(ACME_ID)).toBe(acme);
    const held = (globalThis as Record<symbol, unknown>)[
      PRICE_STORES_BY_ORGANIZATION_KEY
    ] as Map<unknown, unknown>;
    expect([...held.keys()]).toEqual([LEMNARIA, ACME_ID]);
  });

  it("gives each organization a world of its own: A's publish leaves B's active version where it was", async () => {
    const lemnaria = await getPriceStores(LEMNARIA);
    const acme = await getPriceStores(ACME_ID);
    const acmeBefore = await activeVersionIdOf(acme);
    const lemnariaBefore = await activeVersionIdOf(lemnaria);

    const published = await publishSecondVersionTo(lemnaria);

    expect(published).not.toBe(lemnariaBefore);
    expect(await activeVersionIdOf(lemnaria)).toBe(published);
    expect(await activeVersionIdOf(acme)).toBe(acmeBefore);
    expect(acmeBefore).not.toBe(lemnariaBefore);
  });
});
