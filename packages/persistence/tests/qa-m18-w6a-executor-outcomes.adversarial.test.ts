import { inspect } from "node:util";

import { NeonDbError } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DashboardStoreError } from "../src/m10-ports.js";
import { NeonCatalogueAvailabilityStore } from "../src/neon-catalogue-availability-store.js";
import { NeonKitchenDefaultsStore } from "../src/neon-kitchen-defaults-store.js";
import { NeonKitchenUsageReader } from "../src/neon-kitchen-usage-reader.js";
import { NeonPriceBookStore } from "../src/neon-price-book-store.js";
import { NeonPriceNoticeStore } from "../src/neon-price-notice-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { createNeonPriceDashboardRowSource } from "../src/price-dashboard-row-source.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./support/leaked-connection-markers.js";
import {
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("nanoid", () => ({ nanoid: () => "000000000000000000001" }));

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * W6a-4 and W6a-5 swept over EVERY method of the family rather than the methods each file chose: what an executor's
 * failure becomes in each store (a missing grant or table is `unavailable`, an unnamed constraint is `database`, and no
 * driver text survives), and how often each method is sent (a write once, whatever the reply; a read again after an
 * empty reply). The implementers' files pin these for the methods they list; the row source and the usage reader's SQL
 * counts had no 42501 arm at all, and `recordIfAbsent` is sent through `queryAll`, not the write helper.
 */
const ORGANIZATION = parseOrganizationId(13);
const SECRET = "DRIVER-TEXT-SECRET-c0de";
const LIFETIMES = {
  client: 2_592_000,
  operator: 43_200,
  administrator: 43_200,
};
const SESSION = {
  sessionTokenHash: "a".repeat(64),
  idleLifetimeSeconds: LIFETIMES,
};
const VERSION_ID = "V".repeat(21);
const DESIGN_ID = "D".repeat(21);
const PAIR = { versionId: VERSION_ID, availabilityRevision: "7" };
const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");

function executor() {
  return openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE);
}

function aDriverError(code: string, extra: Record<string, unknown> = {}) {
  return Object.assign(new NeonDbError(`driver text ${SECRET}`), {
    code,
    ...extra,
  });
}

type Call = readonly [string, () => Promise<unknown>];

function readCalls(): readonly Call[] {
  const book = new NeonPriceBookStore(executor());
  const availability = new NeonCatalogueAvailabilityStore(executor());
  const defaults = new NeonKitchenDefaultsStore(executor());
  const notices = new NeonPriceNoticeStore(executor());
  const usage = new NeonKitchenUsageReader(executor());
  const rows = createNeonPriceDashboardRowSource(executor());
  return [
    ["priceBook.readActive", () => book.readActive()],
    ["priceBook.readVersion", () => book.readVersion(VERSION_ID)],
    ["priceBook.listVersions", () => book.listVersions({ page: 1 })],
    ["priceBook.readDraft", () => book.readDraft()],
    ["availability.readCurrent", () => availability.readCurrent()],
    ["availability.readAt", () => availability.readAt("5")],
    ["defaults.read", () => defaults.read()],
    ["notices.readAcknowledged", () => notices.readAcknowledged(DESIGN_ID)],
    [
      "usage.countEach (a tier, in SQL)",
      () =>
        usage.countEach([
          {
            via: "settings-tier",
            item: { kind: "material", tierId: "material.veneer" },
            isFallback: false,
          },
        ]),
    ],
    [
      "usage.countEach (the walk)",
      () =>
        usage.countEach([
          {
            via: "migrated-design",
            item: { kind: "finish", finishId: "veneer.nuc" },
            isUsedBy: () => true,
          },
        ]),
    ],
    [
      "rowSource.fetchVersionPage",
      () => rows.fetchVersionPage({ pageSize: 2 }),
    ],
    [
      "rowSource.fetchAvailabilityChangePage",
      () => rows.fetchAvailabilityChangePage({ pageSize: 2 }),
    ],
    ["rowSource.fetchAvailabilityHead", () => rows.fetchAvailabilityHead()],
    ["rowSource.fetchKitchenDefaults", () => rows.fetchKitchenDefaults()],
    [
      "rowSource.fetchTranslationVersionPage",
      () => rows.fetchTranslationVersionPage({ pageSize: 2 }),
    ],
    ["rowSource.fetchTranslationDraft", () => rows.fetchTranslationDraft()],
    [
      "rowSource.findUnauditedTranslationVersions",
      () => rows.findUnauditedTranslationVersions(),
    ],
  ];
}

function writeCalls(): readonly Call[] {
  const book = new NeonPriceBookStore(executor());
  const availability = new NeonCatalogueAvailabilityStore(executor());
  const defaults = new NeonKitchenDefaultsStore(executor());
  const notices = new NeonPriceNoticeStore(executor());
  return [
    [
      "priceBook.writeDraft",
      () =>
        book.writeDraft({
          expectedDraftRevision: "3",
          changes: [],
          audit: {
            session: SESSION,
            entry: {
              action: "price-draft-changed",
              detail: { changeKind: "depth-rule" },
            },
          },
        } as never),
    ],
    [
      "priceBook.publish",
      () =>
        book.publish({
          expectedDraftRevision: "3",
          expectedActiveSequence: 4,
          expectedAvailabilityRevision: "7",
          label: "November",
          note: "",
          book: { version: "x", material: { tiers: [{ tierId: "pal" }] } },
          changeSummary: [{ address: { kind: "depth-rule" }, value: 40 }],
          createdItems: [],
          deletedItems: [],
          audit: {
            session: SESSION,
            entry: { action: "price-published", detail: { provisional: true } },
          },
        } as never),
    ],
    [
      "availability.setActive",
      () =>
        availability.setActive({
          item: { kind: "material", tierId: "item-abc" },
          active: false,
          expectedRevision: "3",
          audit: {
            session: SESSION,
            entry: {
              action: "catalogue-item-active-changed",
              detail: {
                itemKind: "material",
                itemId: "item-abc",
                active: false,
              },
            },
          },
        } as never),
    ],
    [
      "defaults.save",
      () =>
        defaults.save({
          expectedRevision: "1",
          expectedAvailabilityRevision: "7",
          defaults: { materialTierId: "mdf", handle: "steel" },
          audit: {
            session: SESSION,
            entry: {
              action: "kitchen-defaults-saved",
              detail: { changedFields: ["material"] },
            },
          },
        } as never),
    ],
    ["notices.recordIfAbsent", () => notices.recordIfAbsent(DESIGN_ID, PAIR)],
    [
      "notices.recordAcknowledged",
      () => notices.recordAcknowledged(DESIGN_ID, PAIR),
    ],
  ];
}

const EVERY_CALL = [...readCalls(), ...writeCalls()];
const WRITE_NAMES = new Set(writeCalls().map(([name]) => name));

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

function callNamed(name: string): () => Promise<unknown> {
  const found = [...readCalls(), ...writeCalls()].find(([n]) => n === name);
  if (found === undefined) throw new Error(`no call named ${name}`);
  return found[1];
}

describe("a missing grant or table, answered by every method of the family (W6a-4)", () => {
  it("reads a failure through `inspect`, which shows a cause, so a leak of driver text would be seen", () => {
    const wrapped = new Error("outer", { cause: aDriverError("42501") });

    expect(JSON.stringify(wrapped)).not.toContain(SECRET);
    expect(inspect(wrapped, { depth: 10 })).toContain(SECRET);
  });

  const NAMES = EVERY_CALL.flatMap(([name]) =>
    ["42501", "42P01"].map((code) => [name, code] as const),
  );

  it.each(NAMES)(
    "%s answers SQLSTATE %s as unavailable, with no driver text",
    async (name, code) => {
      failQueryWith(aDriverError(code));

      const failure = await rejectionOf(callNamed(name)());

      expect(failure).toBeInstanceOf(DashboardStoreError);
      expect((failure as DashboardStoreError).failure).toBe("unavailable");
      expect(inspect(failure, { depth: 10 })).not.toContain(SECRET);
      expect(inspect(failure, { depth: 10 })).toContain("DashboardStoreError");
    },
  );
});

describe("a constraint no store reads, answered by every method of the family (W6a-4)", () => {
  const NAMES = EVERY_CALL.map(([name]) => [name] as const);

  it.each(NAMES)(
    "%s answers a 23505 on an unlisted constraint as a database failure, never as a refusal",
    async (name) => {
      failQueryWith(
        aDriverError("23505", {
          constraint:
            "catalogue_availability_changes_organization_revision_unique",
        }),
      );

      const failure = await rejectionOf(callNamed(name)());

      expect(failure).toBeInstanceOf(DashboardStoreError);
      expect((failure as DashboardStoreError).failure).toBe("database");
      expect(inspect(failure, { depth: 10 })).not.toContain(SECRET);
    },
  );
});

describe("how often each method is sent after an empty reply (W6a-5)", () => {
  const WRITES = [...WRITE_NAMES].map((name) => [name] as const);
  const READS = readCalls()
    .filter(([name]) => !name.startsWith("usage.countEach (the walk)"))
    .map(([name]) => [name] as const);

  it.each(WRITES)(
    "%s is sent exactly once, whatever follows an empty reply",
    async (name) => {
      failQueryWith(EMPTY_REPLY);
      failQueryWith(aDriverError("42501"));

      await rejectionOf(callNamed(name)());

      expect(queryDriver.transactions).toHaveLength(1);
      expect(queryDriver.statements).toHaveLength(0);
    },
  );

  it.each(READS)(
    "%s is sent again after an empty reply, as a read is",
    async (name) => {
      failQueryWith(EMPTY_REPLY);
      failQueryWith(aDriverError("42501"));

      const failure = await rejectionOf(callNamed(name)());

      expect(queryDriver.transactions).toHaveLength(2);
      expect((failure as DashboardStoreError).failure).toBe("unavailable");
    },
  );

  it.each(EVERY_CALL.map(([name]) => [name] as const))(
    "%s names no isolation level, and a call with no signal names no fetch options",
    async (name) => {
      failQueryWith(aDriverError("42501"));

      await rejectionOf(callNamed(name)());

      for (const { options } of queryDriver.transactions) {
        expect(options).toBeUndefined();
      }
    },
  );
});
