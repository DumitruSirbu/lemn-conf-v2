import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PresetRepositoryError } from "../src/preset-repository.js";
import { FAKE_ORGANIZATION_A } from "./support/fake-organizations.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import {
  aPresetToRecord,
  neonRepository,
} from "./support/preset-library-bound-support.js";
import { neighbourhoodOf } from "./support/preset-order-model.js";
import { rejectionOf } from "./support/rejection-of.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * `NeonPresetRepository` over the scoped executor (M18 W6b, D1 and W6b-9 for the public repository): each call is one
 * transaction under the executor's organization and names no isolation level; a failure is the repository error with a
 * built cause and no driver text; a read is repeated after a transient failure, as before.
 */
const SECRET = "DRIVER-TEXT-SECRET-5a1c";
const A_PRESET_ID = "P".repeat(21);
const ROOM = neighbourhoodOf(
  { shape: "L", walls: { aMm: 3000, bMm: 2600 } },
  0,
  8,
);

const PUBLIC_CALLS: readonly (readonly [string, () => Promise<unknown>])[] = [
  ["record", () => neonRepository().record(aPresetToRecord())],
  ["listPublishedNear", () => neonRepository().listPublishedNear(ROOM)],
  ["loadPublished", () => neonRepository().loadPublished(A_PRESET_ID)],
  [
    "loadPublishedImage",
    () => neonRepository().loadPublishedImage(A_PRESET_ID),
  ],
];

function aDriverError(code: string) {
  return Object.assign(new Error(`driver text ${SECRET}`), {
    name: "NeonDbError",
    code,
  });
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe.each(PUBLIC_CALLS)("%s", (_name, call) => {
  it("sends one transaction, the context statement of its organization first, and names no isolation level", async () => {
    answerQueryWith([{ is_recorded: true, is_library_full: false }]);

    await call().catch(() => undefined);

    expect(queryDriver.statements).toEqual([]);
    expect(queryDriver.transactions).toHaveLength(1);
    const [transaction] = queryDriver.transactions;
    expect(transaction?.options).toBeUndefined();
    expect(transaction?.statements).toHaveLength(2);
    expect(transaction?.statements[0]?.values).toEqual([FAKE_ORGANIZATION_A]);
  });

  it.each(["42501", "42P01", "08006", "23505", "XX000"])(
    "is the repository error with SQLSTATE %s as its whole cause, and no driver text anywhere in it",
    async (code) => {
      failQueryWith(aDriverError(code));

      const failure = await rejectionOf(call());

      expect(failure).toBeInstanceOf(PresetRepositoryError);
      expect((failure as Error).cause).toEqual({
        name: "NeonDbError",
        code,
      });
      expect(JSON.stringify(failure)).not.toContain(SECRET);
      expect((failure as Error).message).not.toContain(SECRET);
    },
  );

  it("is the repository error for a failure that is not a driver error, holding no driver text", async () => {
    failQueryWith(new TypeError(`not a driver error ${SECRET}`));

    const failure = await rejectionOf(call());

    expect(failure).toBeInstanceOf(PresetRepositoryError);
    expect(JSON.stringify((failure as Error).cause)).not.toContain(SECRET);
    expect((failure as Error).message).not.toContain(SECRET);
  });
});

describe("a transient failure", () => {
  it("is repeated for a read, which then answers", async () => {
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerQueryWith([]);

    const listing = await neonRepository().listPublishedNear(ROOM);

    expect(listing).toEqual({ presets: [], unreadableCount: 0 });
    expect(queryDriver.transactions).toHaveLength(2);
  });

  it("is repeated for a save with the same id, because the id was minted before the first send (ADR 0145)", async () => {
    failQueryWith(new SyntaxError("Unexpected end of JSON input"));
    answerQueryWith([{ is_recorded: true, is_library_full: false }]);

    await neonRepository().record(aPresetToRecord());

    expect(queryDriver.transactions).toHaveLength(2);
    expect(queryDriver.transactions[1]?.statements[1]).toEqual(
      queryDriver.transactions[0]?.statements[1],
    );
  });
});
