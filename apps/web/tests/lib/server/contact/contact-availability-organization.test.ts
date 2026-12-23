import type { HostDirectoryEntry, OrganizationId } from "@lemnaria/persistence";
import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isContactSendableFor } from "@/lib/server/contact/contact-availability";
import { DIGEST_SECRET_VARIABLE } from "@/lib/server/digest/digest-secret";
import { mailIdentityOf } from "@/lib/server/organization/organization-mail-identity";

import {
  settingsWithOwnAddress,
  OWN_NOTIFICATION_ADDRESS,
} from "../../../support/organization-own-settings";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  SETTINGS_SLOT,
  seedSettings,
} from "../../../support/organization-settings-world";
import { ACME } from "../organization/directory-for-tests";

/**
 * M23 W2b S5, D10 and W2b-10: the contact page offers the form for an organization unless the settings say, permanently,
 * that no notice of it can be addressed; an outage of the settings never closes it and never holds it past the page
 * reader's own second.
 */
const FAKE_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
const SENDABLE_ENVIRONMENT = {
  LEMNARIA_E2E_FAKE_MAIL: "1",
  [DIGEST_SECRET_VARIABLE]: FAKE_SECRET,
};
const UNSENDABLE_ENVIRONMENT = { LEMNARIA_E2E_FAKE_MAIL: "1" };
const PAGE_READ_DEADLINE_MS = 1_000;

afterEach(() => {
  vi.useRealTimers();
});

describe("isContactSendableFor, an organization whose settings are read", () => {
  it("is open for an organization with its own address, and for Lemnaria, which uses the deployment's", async () => {
    seedSettings(ACME.id, settingsWithOwnAddress());

    expect(await isContactSendableFor(SENDABLE_ENVIRONMENT, ACME.id)).toBe(
      true,
    );
    expect(
      await isContactSendableFor(SENDABLE_ENVIRONMENT, 2 as OrganizationId),
    ).toBe(true);
  });

  it.each([
    ["no address", null],
    ["two addresses", "a@b.example, c@d.example"],
    ["a display name", "Shop <shop@acme.md>"],
    ["an empty string", ""],
  ])(
    "is closed for an organization with %s and no flag",
    async (_name, address) => {
      probeSettingsStore(ACME.id, () =>
        Promise.resolve(settingsWithOwnAddress(address)),
      );

      expect(await isContactSendableFor(SENDABLE_ENVIRONMENT, ACME.id)).toBe(
        false,
      );
    },
  );

  it("is open for an organization that uses the deployment's address, whatever address it holds", async () => {
    seedSettings(ACME.id, {
      ...settingsWithOwnAddress(null),
      usesDeploymentNotificationAddress: true,
    });

    expect(await isContactSendableFor(SENDABLE_ENVIRONMENT, ACME.id)).toBe(
      true,
    );
  });

  it("is closed whenever the server cannot take a request, and reads no settings to say so", async () => {
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress()),
    );

    expect(await isContactSendableFor(UNSENDABLE_ENVIRONMENT, ACME.id)).toBe(
      false,
    );
    expect(store.reads()).toBe(0);
  });
});

describe("isContactSendableFor, an organization whose settings are not read", () => {
  it.each([
    [
      "a store that fails",
      () => Promise.reject(new OrganizationSettingsStoreError("unreadable")),
    ],
    ["no settings row", undefined],
  ])("stays open: %s", async (_name, answer) => {
    if (answer !== undefined) probeSettingsStore(ACME.id, answer);

    expect(await isContactSendableFor(SENDABLE_ENVIRONMENT, ACME.id)).toBe(
      true,
    );
  });

  it("answers within the page reader's second, and stays open, when the store never answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    probeSettingsStore(ACME.id, () => new Promise(() => undefined));
    let answer: boolean | undefined;
    const pending = isContactSendableFor(SENDABLE_ENVIRONMENT, ACME.id).then(
      (made) => {
        answer = made;
      },
    );

    await vi.advanceTimersByTimeAsync(PAGE_READ_DEADLINE_MS - 1);
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await pending;

    expect(answer).toBe(true);
  });
});

describe("the page and the identity's rule agree", () => {
  const ENTRY: HostDirectoryEntry = {
    organization: {
      id: ACME.id,
      slug: "acme",
      kind: "manufacturer",
      displayName: "Acme",
      status: "active",
    },
    hosts: [],
    isFallbackForUnmappedHosts: false,
    canonical: { kind: "none" },
  };
  const ADDRESSES = fc.constantFrom(
    null,
    "",
    OWN_NOTIFICATION_ADDRESS,
    "shop@bücher.example",
    "a@b.example, c@d.example",
    "Shop <shop@acme.md>",
    "no-at-sign",
    `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(62)}`,
  );

  it("closes the page exactly when the identity's recipient is none for a settings row that is read", async () => {
    await fc.assert(
      fc.asyncProperty(
        ADDRESSES,
        fc.boolean(),
        async (address, usesDeploymentAddress) => {
          const settings = {
            ...LEMNARIA_SETTINGS,
            notificationAddress: address,
            usesDeploymentNotificationAddress: usesDeploymentAddress,
            usesDeploymentOrigin: false,
          };
          Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
          probeSettingsStore(ACME.id, () => Promise.resolve(settings));
          const outcome = mailIdentityOf({
            entry: ENTRY,
            settings: { status: "read", settings },
            environment: {},
          });

          const isOpen = await isContactSendableFor(
            SENDABLE_ENVIRONMENT,
            ACME.id,
          );

          expect(outcome.kind).toBe("resolved");
          expect(isOpen).toBe(
            outcome.kind === "resolved" &&
              outcome.identity.addressing.recipient.kind !== "none",
          );
        },
      ),
      { seed: 23_052_005, numRuns: 120 },
    );
  });
});
