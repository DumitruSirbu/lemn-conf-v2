import {
  FakeOrganizationDirectory,
  type OrganizationSettings,
  type OrganizationSettingsStore,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MAIL_SETTINGS_DEADLINE_MS } from "@/lib/server/organization/organization-settings-reader";
import { readDigestMailIdentity } from "@/lib/server/staff/staff-change-digest-identity";

import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import { ACME } from "../organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  resetSettingsWorld,
  seedSettings,
} from "../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../support/request-world";

/**
 * The identity the digest reads for a job: the organization's entry from the host snapshot, its settings from the store
 * the job opened (never the request path's cached reader), each bounded, and the one rule of `mailIdentityOf` over
 * both.
 */
const OWN_SETTINGS: OrganizationSettings = {
  locales: ["ro", "ru"],
  defaultLocale: "ru",
  displayName: "Acme",
  notificationAddress: "desk@acme.example",
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};
const NEVER = new Promise<never>(() => undefined);

beforeEach(() => {
  vi.useFakeTimers();
  resetSettingsWorld();
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [ACME],
      domains: [
        {
          host: "kitchens.acme.example",
          organizationId: ACME.id,
          isCanonical: true,
        },
      ],
    }),
  );
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "https://deployment.example");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function readFrom(store: () => OrganizationSettingsStore) {
  return readDigestMailIdentity({
    organization: ACME.id,
    openSettingsStore: store,
    environment: process.env,
  });
}

function storeAnswering(
  answer: () => Promise<OrganizationSettings>,
): () => OrganizationSettingsStore {
  return () => ({ read: answer });
}

describe("the digest's reading of an organization's identity", () => {
  it("is the organization's own entry and the settings of the store the job opened", async () => {
    // The request path's store holds other settings: the job's must be the one read.
    seedSettings(ACME.id, LEMNARIA_SETTINGS);

    const outcome = await readFrom(
      storeAnswering(() => Promise.resolve(OWN_SETTINGS)),
    );

    expect(outcome).toMatchObject({
      kind: "resolved",
      identity: {
        origin: { status: "origin", origin: "https://kitchens.acme.example" },
        addressing: {
          recipient: { kind: "address", address: "desk@acme.example" },
        },
        locales: { defaultLocale: "ru" },
        displayName: "acme",
      },
    });
  });

  it("answers unreadable settings when the settings never answer, at the deadline and not before, and leaves no timer", async () => {
    const reading = readFrom(storeAnswering(() => NEVER));
    let answered = false;
    void reading.then(() => {
      answered = true;
    });

    await vi.advanceTimersByTimeAsync(MAIL_SETTINGS_DEADLINE_MS - 1);
    expect(answered).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await reading).toEqual({
      kind: "unreadable",
      reason: "settings-unreadable",
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses settings that answer just inside the deadline", async () => {
    const reading = readFrom(
      storeAnswering(
        () =>
          new Promise((resolve) =>
            setTimeout(() => {
              resolve(OWN_SETTINGS);
            }, MAIL_SETTINGS_DEADLINE_MS - 1),
          ),
      ),
    );

    await vi.advanceTimersByTimeAsync(MAIL_SETTINGS_DEADLINE_MS);

    expect(await reading).toMatchObject({ kind: "resolved" });
  });

  it.each([
    [
      "a store that cannot be made",
      () => {
        throw new Error("no connection");
      },
    ],
    [
      "a read that fails",
      storeAnswering(() => Promise.reject(new Error("down"))),
    ],
    [
      "a read that throws before it answers",
      () => ({
        read: () => {
          throw new Error("threw");
        },
      }),
    ],
  ])(
    "answers unreadable settings for %s, and never throws",
    async (_case, store) => {
      expect(await readFrom(store)).toEqual({
        kind: "unreadable",
        reason: "settings-unreadable",
      });
    },
  );

  it("answers an unavailable directory for an organization the snapshot does not hold", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({ organizations: [], domains: [] }),
    );

    const outcome = await readFrom(
      storeAnswering(() => Promise.resolve(OWN_SETTINGS)),
    );

    expect(outcome).toEqual({
      kind: "unreadable",
      reason: "directory-unavailable",
    });
  });

  it("answers an unavailable directory for a snapshot that cannot be asked", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("not asked")),
      listOrganizations: () => Promise.reject(new Error("down")),
    });

    const outcome = await readFrom(
      storeAnswering(() => Promise.resolve(OWN_SETTINGS)),
    );

    expect(outcome).toEqual({
      kind: "unreadable",
      reason: "directory-unavailable",
    });
  });
});
