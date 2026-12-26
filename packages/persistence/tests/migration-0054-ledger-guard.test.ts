import { describe, expect, it } from "vitest";

import {
  ledgerRefusal,
  refuseUnlessMigration0054IsApplied,
} from "./support/migration-0054-ledger-guard.js";

describe("ledgerRefusal", () => {
  it.each([54, 55, 100])("lets a ledger ending at %s through", (latest) => {
    expect(ledgerRefusal("any_db", latest)).toBeUndefined();
  });

  it.each([53, 0])(
    "refuses a ledger ending at %s and names the database",
    (latest) => {
      const refusal = ledgerRefusal("lemn_conf_m18_test", latest);
      expect(refusal).toContain("lemn_conf_m18_test");
      expect(refusal).toContain(`ends at ${String(latest)}`);
    },
  );

  it.each([null, undefined, "54", Number.NaN])(
    "refuses a ledger answer of %s, which a bare less-than comparison would let through",
    (latest) => {
      expect(ledgerRefusal("any_db", latest)).toBeDefined();
    },
  );
});

describe("refuseUnlessMigration0054IsApplied", () => {
  const readingLedger =
    (latest: unknown) => (): Promise<Record<string, unknown>[]> =>
      Promise.resolve([{ database_name: "lemn_conf_m18_test", latest }]);

  it("throws the label, the database and the ledger's end for a database at 53", async () => {
    await expect(
      refuseUnlessMigration0054IsApplied(readingLedger(53), "the file"),
    ).rejects.toThrow(/Refusing to run the file.*lemn_conf_m18_test.*53/s);
  });

  it("returns for a database at 54", async () => {
    await expect(
      refuseUnlessMigration0054IsApplied(readingLedger(54), "the file"),
    ).resolves.toBeUndefined();
  });

  it("throws when the ledger answers no row", async () => {
    await expect(
      refuseUnlessMigration0054IsApplied(() => Promise.resolve([]), "the file"),
    ).rejects.toThrow(/Refusing to run the file/);
  });
});
