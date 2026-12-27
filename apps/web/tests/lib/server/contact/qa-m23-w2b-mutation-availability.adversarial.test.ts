import { afterEach, describe, expect, it } from "vitest";

import { isContactSendableFor } from "@/lib/server/contact/contact-availability";
import { DIGEST_SECRET_VARIABLE } from "@/lib/server/digest/digest-secret";
import { mailIdentityOf } from "@/lib/server/organization/organization-mail-identity";

import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import {
  probeSettingsStore,
  resetSettingsWorld,
} from "../../../support/organization-settings-world";
import { ACME } from "../organization/directory-for-tests";

/**
 * M23 W2b mutation sweep: the page closes for an organization with no address of its own on the same reading of the
 * deployment flag as the identity's, which takes a flag as set only when it is exactly `true`. A value that is truthy and
 * not `true` (a number, a text, an object) is not set on either side.
 */
const SENDABLE_ENVIRONMENT = {
  LEMNARIA_E2E_FAKE_MAIL: "1",
  [DIGEST_SECRET_VARIABLE]:
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
};

afterEach(() => {
  resetSettingsWorld();
});

const NOT_EXACTLY_TRUE: readonly [string, unknown][] = [
  ["the number 1", 1],
  ["the text 'true'", "true"],
  ["the text 'yes'", "yes"],
  ["an empty object", {}],
  ["an array", [true]],
];

describe("the page of an organization with no address of its own and a flag that is not exactly true", () => {
  it.each(NOT_EXACTLY_TRUE)(
    "is closed when the flag is %s, as the identity says it has no recipient",
    async (_name, flag) => {
      const settings = {
        ...settingsWithOwnAddress(null),
        usesDeploymentNotificationAddress: flag as boolean,
      };
      probeSettingsStore(ACME.id, () => Promise.resolve(settings));

      const isOpen = await isContactSendableFor(SENDABLE_ENVIRONMENT, ACME.id);

      const identity = mailIdentityOf({
        entry: {
          organization: {
            id: ACME.id,
            slug: "acme",
            kind: "manufacturer",
            displayName: "Acme",
            status: "active",
          },
          hosts: ["shop.acme.example"],
          isFallbackForUnmappedHosts: false,
          canonical: { kind: "host", host: "shop.acme.example" },
        },
        settings: { status: "read", settings },
        environment: {},
      });
      expect(identity).toMatchObject({
        kind: "resolved",
        identity: { addressing: { recipient: { kind: "none" } } },
      });
      expect(isOpen).toBe(false);
    },
  );

  it("is open when the flag is exactly true, so the closed answers above say something", async () => {
    probeSettingsStore(ACME.id, () =>
      Promise.resolve({
        ...settingsWithOwnAddress(null),
        usesDeploymentNotificationAddress: true,
      }),
    );

    expect(await isContactSendableFor(SENDABLE_ENVIRONMENT, ACME.id)).toBe(
      true,
    );
  });
});
