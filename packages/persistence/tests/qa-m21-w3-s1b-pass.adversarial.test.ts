import { inspect } from "node:util";

import { NeonDbError } from "@neondatabase/serverless";
import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  FakePremiumPassStore,
  FakePremiumPassTables,
} from "../src/fake-premium-pass-store.js";
import {
  jobFailureCauseOf,
  openJobScopedExecutor,
} from "../src/job-scoped-executor.js";
import { NeonPremiumPassStore } from "../src/neon-premium-pass-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  NO_PREMIUM_PASS,
  PremiumPassStoreError,
} from "../src/premium-pass-store.js";
import {
  FAKE_HOST,
  FAKE_PASSWORD,
  WELL_FORMED_UNREACHABLE_VALUE,
} from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  answerTransactionWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * M21 W3 S1b, adversarial. `neon-premium-pass-store.test.ts` pins one odd reply of each kind. This file adds what it
 * does not: every kind of odd value the driver could hand back for the instant (bigint, infinity, a Date from nowhere,
 * an object that only looks like a date) and the forms Postgres itself writes `timestamptz` text in, so the store never
 * answers a pass it cannot stand behind and never loses a real one; the same failures that echo the request as the
 * allowance store's; the job chain; and the fake's own planting.
 */
const SEED = 20_261_225;
const ORGANIZATION = parseOrganizationId(3);
const ACCOUNT_ID = "A".repeat(21);
const LONGER_THAN_EVERY_BACKOFF_MS = 60_000;

beforeEach(resetQueryDriver);

afterEach(() => {
  vi.useRealTimers();
});

function newStore(): NeonPremiumPassStore {
  return new NeonPremiumPassStore(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

describe("NeonPremiumPassStore: an instant it cannot stand behind is never a pass, and never the absence of one", () => {
  const LOOKS_LIKE_A_DATE = {
    getTime: () => 1_900_000_000_000,
    toISOString: () => "2030-03-17T17:46:40.000Z",
  };

  it.each([
    ["a bigint", 1_900_000_000_000n],
    ["a number", 1_900_000_000_000],
    ["numeric infinity", Number.POSITIVE_INFINITY],
    ["NaN", Number.NaN],
    ["a boolean", true],
    ["the text -infinity", "-infinity"],
    ["the empty text", ""],
    ["text that is no instant", "soon"],
    ["an object that only looks like a date", LOOKS_LIKE_A_DATE],
    ["an array holding a date", [new Date("2031-05-17T08:09:10.123Z")]],
    ["undefined", undefined],
  ])(
    "rejects with the typed error on %s, and not as no pass",
    async (_label, stored) => {
      answerQueryWith([{ expires_at: stored }]);

      const error = await rejectionOf(newStore().expiryOf(ACCOUNT_ID));

      expect(error).toBeInstanceOf(PremiumPassStoreError);
    },
  );

  it("rejects, not no pass, for three rows, for a row of another shape beside the right one, and for two rows of one pass", async () => {
    const row = { expires_at: new Date("2031-05-17T08:09:10.123Z") };
    for (const reply of [
      [row, row, row],
      [row, {}],
      [{}, row],
    ]) {
      answerQueryWith(reply);

      expect(await rejectionOf(newStore().expiryOf(ACCOUNT_ID))).toBeInstanceOf(
        PremiumPassStoreError,
      );
    }
  });

  it("ignores extra columns of the one row, and answers the instant it names", async () => {
    answerQueryWith([
      {
        organization_id: 99,
        account_id: "someone-else-entirely",
        expires_at: new Date("2031-05-17T08:09:10.123Z"),
        updated_at: new Date(0),
      },
    ]);

    expect(await newStore().expiryOf(ACCOUNT_ID)).toEqual({
      kind: "expires",
      expiresAt: new Date("2031-05-17T08:09:10.123Z"),
    });
  });

  it("answers the same instant for every form Postgres writes timestamptz text in, for any instant, offset and fraction", async () => {
    const offsets = ["+00", "-00", "+05:30", "-08", "+13:45", "-03:30", "+01"];
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: Date.UTC(1971, 0, 1), max: Date.UTC(2200, 0, 1) }),
        fc.constantFrom(...offsets),
        fc.integer({ min: 0, max: 999 }),
        async (epochMs, offset, extraMicroseconds) => {
          const instant = new Date(epochMs);
          const sign = offset.startsWith("-") ? -1 : 1;
          const [hours = "0", minutes = "0"] = offset.slice(1).split(":");
          const offsetMs =
            sign * (Number(hours) * 60 + Number(minutes)) * 60_000;
          const local = new Date(epochMs + offsetMs)
            .toISOString()
            .replace("T", " ")
            .replace("Z", "");
          const text = `${local}${String(extraMicroseconds).padStart(3, "0")}${offset}`;
          resetQueryDriver();
          answerQueryWith([{ expires_at: text }]);

          const reading = await newStore().expiryOf(ACCOUNT_ID);

          expect(reading).toEqual({ kind: "expires", expiresAt: instant });
        },
      ),
      { seed: SEED, numRuns: 500 },
    );
  });

  it("hands back a copy of a driver's date, so a caller who changes it does not change the driver's", async () => {
    const fromDriver = new Date("2031-05-17T08:09:10.123Z");
    answerQueryWith([{ expires_at: fromDriver }]);

    const reading = await newStore().expiryOf(ACCOUNT_ID);

    expect(reading.kind === "expires" && reading.expiresAt).not.toBe(
      fromDriver,
    );
  });
});

describe("NeonPremiumPassStore: what a failure that echoes the request leaves on its error", () => {
  const SECRET_DETAIL = `Failing row contains (3, ${ACCOUNT_ID}) ${FAKE_PASSWORD} https://${FAKE_HOST}`;

  it.each([
    [
      "a permission failure with the row in its detail",
      Object.assign(new NeonDbError(`permission denied: ${SECRET_DETAIL}`), {
        code: "42501",
        detail: SECRET_DETAIL,
        hint: SECRET_DETAIL,
        where: SECRET_DETAIL,
      }),
      { name: "NeonDbError", code: "42501" },
    ],
    [
      "an error named after the request",
      Object.assign(new Error(SECRET_DETAIL), { name: SECRET_DETAIL }),
      { name: "UnknownError" },
    ],
    ["a thrown string", SECRET_DETAIL, { name: "string" }],
    ["a thrown null", null, { name: "object" }],
  ])(
    "keeps a name, a code and a constraint alone after %s",
    async (_label, thrown, expectedCause) => {
      vi.useFakeTimers();
      for (let attempt = 0; attempt < 8; attempt += 1) failQueryWith(thrown);

      const pending = newStore()
        .expiryOf(ACCOUNT_ID)
        .catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(LONGER_THAN_EVERY_BACKOFF_MS);
      const error = await pending;

      expect(error).toBeInstanceOf(PremiumPassStoreError);
      const everything = [
        inspect(error, { depth: null, showHidden: true }),
        JSON.stringify(error, Object.getOwnPropertyNames(error)),
      ].join("\n");
      for (const marker of [
        ACCOUNT_ID,
        FAKE_PASSWORD,
        FAKE_HOST,
        "Failing row",
      ]) {
        expect(everything).not.toContain(marker);
      }
      expect((error as Error).cause).toEqual(expectedCause);
    },
  );
});

describe("NeonPremiumPassStore over the real job chain", () => {
  it("answers through the guard and the echo, and names a wrong echo a context mismatch that is sent once and never repeated", async () => {
    const store = new NeonPremiumPassStore(
      openJobScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
    );
    const expiresAt = new Date("2031-05-17T08:09:10.123Z");
    answerTransactionWith([
      [],
      [{ context_guard: 1 }],
      [{ organization_id: "3" }],
      [{ expires_at: expiresAt }],
    ]);
    answerTransactionWith([
      [],
      [{ context_guard: 1 }],
      [{ organization_id: "4" }],
      [{ expires_at: expiresAt }],
    ]);

    const answered = await store.expiryOf(ACCOUNT_ID);
    const refused = await rejectionOf(store.expiryOf(ACCOUNT_ID));
    const refusedAgain = await rejectionOf(store.expiryOf(ACCOUNT_ID));

    expect(answered).toEqual({ kind: "expires", expiresAt });
    for (const failure of [refused, refusedAgain]) {
      expect(failure).toBeInstanceOf(PremiumPassStoreError);
      expect(jobFailureCauseOf(failure)).toBe("context-mismatch");
    }
    expect(queryDriver.transactions).toHaveLength(2);
  });
});

describe("FakePremiumPassTables.plant: refuses what the table's own checks would, and keeps no reference to the caller's date", () => {
  const FAKE_ORGANIZATION = parseOrganizationId(3);

  it("refuses an id of the wrong shape for every length from 0 to 40, and for ids with one bad character in any position", () => {
    const tables = new FakePremiumPassTables();
    const valid = "a".repeat(21);
    const badIds = [
      ...Array.from({ length: 41 }, (_unused, length) =>
        "a".repeat(length),
      ).filter((id) => id.length !== 21),
      ...Array.from(
        { length: 21 },
        (_unused, position) =>
          `${valid.slice(0, position)}!${valid.slice(position + 1)}`,
      ),
      `${valid}\n`,
    ];
    for (const accountId of badIds) {
      expect(() => {
        tables.plant(FAKE_ORGANIZATION, accountId, new Date(0));
      }).toThrow(/Refusing/);
    }
  });

  it("answers the instant planted, whatever the caller does to its date afterwards, and a fresh date on each read", async () => {
    const tables = new FakePremiumPassTables();
    const planted = new Date("2031-05-17T08:09:10.123Z");
    tables.plant(FAKE_ORGANIZATION, ACCOUNT_ID, planted);
    planted.setTime(0);

    const reading = await new FakePremiumPassStore(
      FAKE_ORGANIZATION,
      tables,
    ).expiryOf(ACCOUNT_ID);

    expect(reading).toEqual({
      kind: "expires",
      expiresAt: new Date("2031-05-17T08:09:10.123Z"),
    });
  });

  it("answers the special case for an organization nothing was planted for, and the same frozen value every time", async () => {
    const tables = new FakePremiumPassTables();
    tables.plant(parseOrganizationId(4), ACCOUNT_ID, new Date(1));
    const store = new FakePremiumPassStore(FAKE_ORGANIZATION, tables);

    const first = await store.expiryOf(ACCOUNT_ID);
    const second = await store.expiryOf(ACCOUNT_ID);

    expect([first, second]).toEqual([NO_PREMIUM_PASS, NO_PREMIUM_PASS]);
    expect(first).toBe(second);
    expect(Object.isFrozen(first)).toBe(true);
  });
});
