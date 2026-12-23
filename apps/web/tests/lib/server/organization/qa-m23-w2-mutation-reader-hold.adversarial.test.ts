import type { OrganizationSettings } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  SETTINGS_SLOT,
} from "../../../support/organization-settings-world";
import { ACME } from "./directory-for-tests";

/**
 * A mutation hole of the W2 S3 sweep: removing `Number.isFinite` from `isHeldSettings` left every test green, because
 * an entry timed `Infinity` is already stale to `isFresh` and a slot that holds one before a read starts is replaced.
 * What the check also does is keep such an entry from winning against an answer: another copy of the module may write
 * one while an ask is out, and `hold` keeps a held entry whose time is not before the answer's. The reader must answer
 * what its own store said, never the entry that has a time no clock can reach.
 */

const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);

function rowNamed(displayName: string): OrganizationSettings {
  return {
    ...LEMNARIA_SETTINGS,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    displayName,
  };
}

async function freshReader() {
  vi.resetModules();
  return import("@/lib/server/organization/organization-settings-reader");
}

function putInSlot(value: unknown): void {
  (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = value;
}

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: ["Date", "setTimeout", "clearTimeout"],
  });
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
});

describe("an entry another copy writes while an ask is out", () => {
  const TIMES: readonly (readonly [string, number])[] = [
    ["Infinity", Number.POSITIVE_INFINITY],
    ["NaN", Number.NaN],
    ["minus Infinity", Number.NEGATIVE_INFINITY],
  ];

  it.each(TIMES)(
    "with a time of %s does not win against the store's answer",
    async (_name, askedAtMs) => {
      let answer: (row: OrganizationSettings) => void = () => undefined;
      probeSettingsStore(
        ACME.id,
        () =>
          new Promise<OrganizationSettings>((resolve) => {
            answer = resolve;
          }),
      );
      const { readOrganizationSettings } = await freshReader();
      const reading = readOrganizationSettings(ACME.id);
      putInSlot({
        [String(ACME.id)]: { settings: rowNamed("POISONED"), askedAtMs },
      });

      answer(rowNamed("FROM-STORE"));

      await expect(reading).resolves.toMatchObject({
        status: "read",
        settings: { displayName: "FROM-STORE" },
      });
    },
  );

  it("is not what the next read is answered from either", async () => {
    let reads = 0;
    probeSettingsStore(ACME.id, () => {
      reads += 1;
      return Promise.resolve(rowNamed(`ASK-${String(reads)}`));
    });
    const { readOrganizationSettings } = await freshReader();
    putInSlot({
      [String(ACME.id)]: {
        settings: rowNamed("POISONED"),
        askedAtMs: Number.POSITIVE_INFINITY,
      },
    });

    const first = await readOrganizationSettings(ACME.id);
    const second = await readOrganizationSettings(ACME.id);

    expect(first).toMatchObject({ settings: { displayName: "ASK-1" } });
    expect(second).toMatchObject({ settings: { displayName: "ASK-1" } });
    expect(reads).toBe(1);
  });
});
