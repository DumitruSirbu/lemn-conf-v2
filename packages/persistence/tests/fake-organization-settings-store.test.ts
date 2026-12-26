import { describe, expect, it } from "vitest";

import {
  FakeOrganizationSettingsStore,
  FakeOrganizationSettingsTables,
} from "../src/fake-organization-settings-store.js";
import { OrganizationSettingsStoreError } from "../src/organization-settings.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import {
  LEMNARIA_STYLE_SETTINGS,
  OTHER_SETTINGS,
  describeOrganizationSettingsStoreContract,
} from "./support/organization-settings-store-contract.js";
import { rejectionOf } from "./support/rejection-of.js";

const WITHOUT_ROW = parseOrganizationId(5);

describe("FakeOrganizationSettingsStore", () => {
  describeOrganizationSettingsStoreContract({
    organizations: {
      a: FAKE_ORGANIZATION_A,
      b: FAKE_ORGANIZATION_B,
      withoutRow: WITHOUT_ROW,
    },
    createWorld: () => {
      const tables = new FakeOrganizationSettingsTables();
      return {
        storeOf: (organization) =>
          new FakeOrganizationSettingsStore(organization, tables),
        plant: (organization, settings) => {
          tables.seed(organization, settings);
        },
      };
    },
  });

  describe("seeding, which the table's own checks guard (M23 W2 S2, QA row 'S2')", () => {
    it.each([
      ["no locale", { locales: [] }],
      ["a null locale", { locales: [null] }],
      ["a locale named twice", { locales: ["ro", "ro"] }],
      ["an upper-case locale", { locales: ["RO"], defaultLocale: "RO" }],
      [
        "a default outside the locales",
        { locales: ["ro"], defaultLocale: "ru" },
      ],
    ] as const)(
      "refuses %s, as the table would, and holds nothing",
      async (_name, overrides) => {
        const tables = new FakeOrganizationSettingsTables();

        expect(() => {
          tables.seed(FAKE_ORGANIZATION_A, {
            ...LEMNARIA_STYLE_SETTINGS,
            ...overrides,
          } as never);
        }).toThrow(/^Refusing to hold organization settings: their /);
        const refusal = await rejectionOf(
          new FakeOrganizationSettingsStore(FAKE_ORGANIZATION_A, tables).read(),
        );
        expect((refusal as OrganizationSettingsStoreError).failure).toBe(
          "no-row",
        );
      },
    );

    it("holds two letters the platform does not serve: that filter is the reader's, and the table has none", async () => {
      const tables = new FakeOrganizationSettingsTables();

      tables.seed(FAKE_ORGANIZATION_A, {
        ...LEMNARIA_STYLE_SETTINGS,
        locales: ["ro", "xx"],
      });

      expect(
        (
          await new FakeOrganizationSettingsStore(
            FAKE_ORGANIZATION_A,
            tables,
          ).read()
        ).locales,
      ).toEqual(["ro", "xx"]);
    });

    it("refuses a second row for one organization, as the primary key would, and keeps the first", async () => {
      const tables = new FakeOrganizationSettingsTables();
      tables.seed(FAKE_ORGANIZATION_A, LEMNARIA_STYLE_SETTINGS);

      expect(() => {
        tables.seed(FAKE_ORGANIZATION_A, OTHER_SETTINGS);
      }).toThrow(/already has a row/);
      expect(
        await new FakeOrganizationSettingsStore(
          FAKE_ORGANIZATION_A,
          tables,
        ).read(),
      ).toEqual(LEMNARIA_STYLE_SETTINGS);
    });

    it("holds a copy: a later change to the seeded object changes nothing", async () => {
      const tables = new FakeOrganizationSettingsTables();
      const seeded = { ...LEMNARIA_STYLE_SETTINGS, locales: ["ro", "ru"] };
      tables.seed(FAKE_ORGANIZATION_A, seeded);

      seeded.locales.push("xx");

      expect(
        (
          await new FakeOrganizationSettingsStore(
            FAKE_ORGANIZATION_A,
            tables,
          ).read()
        ).locales,
      ).toEqual(["ro", "ru"]);
    });
  });

  it("by default holds this organization's tables alone, so a store with no seeding rejects as no-row", async () => {
    const refusal = await rejectionOf(
      new FakeOrganizationSettingsStore(FAKE_ORGANIZATION_A).read(),
    );

    expect((refusal as OrganizationSettingsStoreError).failure).toBe("no-row");
  });
});
