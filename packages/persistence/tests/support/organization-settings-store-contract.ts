import { describe, expect, it } from "vitest";

import type { OrganizationId } from "../../src/organization-directory.js";
import { OrganizationSettingsStoreError } from "../../src/organization-settings.js";
import type {
  OrganizationSettings,
  OrganizationSettingsStore,
} from "../../src/organization-settings.js";
import { rejectionOf } from "./rejection-of.js";

/** Lemnaria's row as `0057` seeds it, and a second organization's, so two rows differ in every field. */
export const LEMNARIA_STYLE_SETTINGS: OrganizationSettings = {
  locales: ["ro", "ru"],
  defaultLocale: "ro",
  displayName: "Lemnaria",
  notificationAddress: null,
  usesDeploymentNotificationAddress: true,
  usesDeploymentShopPhone: true,
  usesDeploymentOrigin: true,
};

export const OTHER_SETTINGS: OrganizationSettings = {
  locales: ["ru"],
  defaultLocale: "ru",
  displayName: "Acme Mobila",
  notificationAddress: "orders@acme.example",
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};

/** One empty database: the stores bound to it and the owner's insert into it. */
export interface OrganizationSettingsWorld {
  /** A store bound to `organization`, over the one database every store of this world shares. */
  readonly storeOf: (organization: OrganizationId) => OrganizationSettingsStore;
  /** The owner's insert of `organization`'s row. */
  readonly plant: (
    organization: OrganizationId,
    settings: OrganizationSettings,
  ) => void | Promise<void>;
}

export interface OrganizationSettingsContractSubject {
  /** A new, empty database for each case, so no case sees another's rows. */
  readonly createWorld: () => OrganizationSettingsWorld;
  /** Two organizations that get rows, and one that never does. */
  readonly organizations: {
    readonly a: OrganizationId;
    readonly b: OrganizationId;
    readonly withoutRow: OrganizationId;
  };
}

/**
 * What an `OrganizationSettingsStore` promises, asserted once and run against the fake and against the Neon store over a
 * model of the table: one organization's row and no other (M18 plan F-1), a typed refusal and never a `null`, and plain
 * data a reader may keep.
 */
export function describeOrganizationSettingsStoreContract(
  subject: OrganizationSettingsContractSubject,
): void {
  const { organizations } = subject;

  describe("read", () => {
    it("answers the organization's own row, every field as the table holds it", async () => {
      const { storeOf, plant } = subject.createWorld();
      await plant(organizations.a, LEMNARIA_STYLE_SETTINGS);

      expect(await storeOf(organizations.a).read()).toEqual(
        LEMNARIA_STYLE_SETTINGS,
      );
    });

    it("answers a row with an address, one locale and every flag false", async () => {
      const { storeOf, plant } = subject.createWorld();
      await plant(organizations.b, OTHER_SETTINGS);

      expect(await storeOf(organizations.b).read()).toEqual(OTHER_SETTINGS);
    });

    it("answers each organization its own row when both hold one, and never the other's", async () => {
      const { storeOf, plant } = subject.createWorld();
      await plant(organizations.a, LEMNARIA_STYLE_SETTINGS);
      await plant(organizations.b, OTHER_SETTINGS);

      const fromB = await storeOf(organizations.b).read();
      const fromA = await storeOf(organizations.a).read();

      expect(fromA).toEqual(LEMNARIA_STYLE_SETTINGS);
      expect(fromB).toEqual(OTHER_SETTINGS);
      expect(fromB.displayName).not.toBe(fromA.displayName);
    });

    it("answers the same row each time it is asked", async () => {
      const { storeOf, plant } = subject.createWorld();
      await plant(organizations.a, LEMNARIA_STYLE_SETTINGS);
      const store = storeOf(organizations.a);

      expect(await store.read()).toEqual(await store.read());
    });
  });

  describe("an organization with no row", () => {
    it("rejects as no-row with no cause, and never answers null or undefined", async () => {
      const { storeOf, plant } = subject.createWorld();
      await plant(organizations.a, LEMNARIA_STYLE_SETTINGS);
      await plant(organizations.b, OTHER_SETTINGS);

      const refusal = await rejectionOf(
        storeOf(organizations.withoutRow).read(),
      );

      expect(refusal).toBeInstanceOf(OrganizationSettingsStoreError);
      expect((refusal as OrganizationSettingsStoreError).failure).toBe(
        "no-row",
      );
      expect((refusal as OrganizationSettingsStoreError).cause).toBeUndefined();
    });

    it("does not stop an organization that has a row from reading it", async () => {
      const { storeOf, plant } = subject.createWorld();
      await plant(organizations.a, LEMNARIA_STYLE_SETTINGS);
      await rejectionOf(storeOf(organizations.withoutRow).read());

      expect(await storeOf(organizations.a).read()).toEqual(
        LEMNARIA_STYLE_SETTINGS,
      );
    });
  });

  describe("the answer", () => {
    it("is plain data: no class instance, so a reader may keep it in a shared slot", async () => {
      const { storeOf, plant } = subject.createWorld();
      await plant(organizations.a, LEMNARIA_STYLE_SETTINGS);

      const settings = await storeOf(organizations.a).read();

      expect(Object.getPrototypeOf(settings)).toBe(Object.prototype);
      expect(Array.isArray(settings.locales)).toBe(true);
      expect(JSON.parse(JSON.stringify(settings))).toEqual(settings);
    });

    it("is a copy: a change to one answer changes neither the next answer nor the stored row", async () => {
      const { storeOf, plant } = subject.createWorld();
      await plant(organizations.a, LEMNARIA_STYLE_SETTINGS);
      const store = storeOf(organizations.a);

      const first = await store.read();
      (first.locales as string[]).push("xx");
      (first as { displayName: string }).displayName = "changed";

      expect(await store.read()).toEqual(LEMNARIA_STYLE_SETTINGS);
    });
  });
}
