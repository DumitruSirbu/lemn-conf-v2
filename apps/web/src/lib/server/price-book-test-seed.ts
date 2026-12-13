import "server-only";

import { randomBytes } from "node:crypto";

import { SAMPLE_PRICE_BOOK } from "@lemnaria/configurator-domain";
import {
  FakeCatalogueAvailabilityStore,
  FakeDashboardAuditLedger,
  FakeKitchenDefaultsStore,
  FakeHeldDesigns,
  FakePriceBookStore,
  FakePriceNoticeStore,
  generateAccountId,
  type ActivePriceVersion,
  type OrganizationId,
  type PriceBookStore,
  type SessionAccount,
  type SessionLookup,
  type SessionLookupRequest,
  type SessionStore,
} from "@lemnaria/persistence";

import { getSessionStore } from "@/lib/server/account/session-store-instance";
import type { PriceStores } from "@/lib/server/price-stores";

// The test-only seeding helper (A-10, ADR 0151): the one module in this application that names `SAMPLE_PRICE_BOOK`. Dev,
// test and e2e runs read their book from fake stores seeded here, as a published version 1, through the same port
// production reads (`PriceBookStore`). `price-stores.ts` loads this module only for `NODE_ENV` development or test, or the
// e2e flag, so a production build never reaches the sample.

const SESSION_IDLE_LIFETIMES_SECONDS = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
/** The seed publisher's session ends this long after seeding, as the fake session it replaced did. */
const SEED_PUBLISHER_SESSION_LIFETIME_MS = 24 * 60 * 60 * 1000;
const SEED_LABEL = "Sample book";
const SEED_NOTE = "The sample book, seeded for a run that has no database.";
const INITIAL_REVISION = "0";
const FIRST_SEQUENCE_EXPECTED = 0;

/**
 * One organization's fake stores holding the sample book as published version 1, each bound to it over tables of its own,
 * so nothing is shared with another organization's world. One defaults fake serves both the defaults and the usage ports,
 * over the ledger and the availability head the seed holds. A publisher is a fake administrator with a live fake session,
 * because the fake store, like the real one, takes the actor of a write from a live session.
 */
export async function seedFakePriceStores(
  organization: OrganizationId,
): Promise<PriceStores> {
  const publisher: SessionAccount = {
    id: generateAccountId(),
    email: "seed-publisher@example.invalid",
    role: "administrator",
    isEmailVerified: true,
  };
  const sessionTokenHash = randomBytes(32).toString("hex");
  const sessionExpiresAtMs = Date.now() + SEED_PUBLISHER_SESSION_LIFETIME_MS;
  // The sessions are the app's store of this organization, so a session found live belongs to an account of it: the
  // actor test's `a.organization_id = $org` is answered by the store's own join, on development, test and e2e paths only.
  const ledger = new FakeDashboardAuditLedger({
    sessions: sessionsOfTheAppBeside({
      organization,
      publisher,
      sessionTokenHash,
      sessionExpiresAtMs,
    }),
    organizationOfAccount: () => organization,
  });
  const availability = new FakeCatalogueAvailabilityStore(organization, {
    ledger,
  });
  const designs = new FakeHeldDesigns(organization);
  const priceBook = new FakePriceBookStore(organization, {
    ledger,
    availability,
    designs,
  });
  const defaults = new FakeKitchenDefaultsStore(organization, {
    ledger,
    availability,
    designs,
  });
  const published = await priceBook.publish({
    expectedDraftRevision: INITIAL_REVISION,
    expectedActiveSequence: FIRST_SEQUENCE_EXPECTED,
    expectedAvailabilityRevision: INITIAL_REVISION,
    createdItems: [],
    deletedItems: [],
    label: SEED_LABEL,
    note: SEED_NOTE,
    book: SAMPLE_PRICE_BOOK,
    changeSummary: [],
    audit: {
      session: {
        sessionTokenHash,
        idleLifetimeSeconds: SESSION_IDLE_LIFETIMES_SECONDS,
      },
      entry: {
        action: "price-published",
        detail: { provisional: SAMPLE_PRICE_BOOK.amountsProvisional },
      },
    },
  });
  if (published.kind !== "ok") {
    throw new Error(`The sample book could not be seeded: ${published.kind}`);
  }
  return {
    priceBook: stampedWithItsVersionId(priceBook),
    availability,
    defaults,
    usage: defaults,
    // Over the raw fakes, so an acknowledgement is judged against the versions and head the editor prices under.
    notices: new FakePriceNoticeStore(organization, {
      priceBook,
      availability,
    }),
  };
}

/**
 * The sessions a write's actor is taken from: the app's own session store of the seed's organization, the one every staff
 * route of that organization reads, so a real staff cookie is recorded as the actor and a write is judged as it is in
 * production (ruling R2-Q1). Only the seed's own publisher, whose session exists nowhere else, is answered here, until
 * `sessionExpiresAtMs`. The ledger asks `findLive` and nothing else of its sessions, so that is all this answers. The
 * app's store is chosen when a write asks, never at import.
 */
function sessionsOfTheAppBeside({
  organization,
  publisher,
  sessionTokenHash,
  sessionExpiresAtMs,
}: {
  organization: OrganizationId;
  publisher: SessionAccount;
  sessionTokenHash: string;
  sessionExpiresAtMs: number;
}): SessionStore {
  const lookup = {
    findLive: async (request: SessionLookupRequest): Promise<SessionLookup> => {
      if (request.tokenHash !== sessionTokenHash) {
        return getSessionStore(organization).findLive(request);
      }
      return Date.now() < sessionExpiresAtMs
        ? { kind: "live", account: publisher, lastSeenAt: new Date() }
        : { kind: "none" };
    },
  };
  return lookup as unknown as SessionStore;
}

/**
 * Every stored version's book states its own `version` as its version's id, so the id a request digests, the version
 * pricing is asked for and the version a stored submission records are one identity (`readActivePriceBook` refuses a book
 * that does not). The fake store mints the id when it publishes, after the book is fixed, so this world stamps it on the
 * way out. A store that stamps on the way in makes this redundant. Reads only: nothing the fake holds is changed.
 */
export function stampedWithItsVersionId(
  store: FakePriceBookStore,
): PriceBookStore {
  return {
    readActive: async () => {
      const read = await store.readActive();
      return read.kind === "found"
        ? { kind: "found", version: stamped(read.version) }
        : read;
    },
    readVersion: async (versionId) => {
      const read = await store.readVersion(versionId);
      return read.kind === "found"
        ? { kind: "found", version: stamped(read.version) }
        : read;
    },
    listVersions: (request) => store.listVersions(request),
    readDraft: () => store.readDraft(),
    writeDraft: (request) => store.writeDraft(request),
    publish: (request) => store.publish(request),
  };
}

function stamped<Version extends ActivePriceVersion>(
  version: Version,
): Version {
  const book = version.book as Record<string, unknown>;
  return { ...version, book: { ...book, version: version.versionId } };
}
