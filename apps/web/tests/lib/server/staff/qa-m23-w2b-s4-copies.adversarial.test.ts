/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- the point of these cases is a store that rejects with something that is not an Error */
import { fc } from "@fast-check/vitest";
import {
  FakeOrganizationDirectory,
  type FakeOrganization,
  type OrganizationId,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readMailIdentity } from "@/lib/server/organization/organization-mail-identity";
import { MAIL_SETTINGS_DEADLINE_MS } from "@/lib/server/organization/organization-settings-reader";
import { readDigestMailIdentity } from "@/lib/server/staff/staff-change-digest-identity";

import {
  probeSettingsStore,
  resetSettingsWorld,
  settingsStoreOfTest,
} from "../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../support/request-world";

/**
 * M23 W2b S4, attack 9: the digest's identity reader holds two copies of what the request path keeps private, the
 * 5,000 ms the mail waits for settings and the lookup of an organization's entry. Neither is exported, so no test could
 * compare the figures; this one compares what each path does, over the same entry and the same settings, and at the
 * deadline's edges. A change to one copy without the other turns a case below red.
 */
const ORGANIZATION = 7 as OrganizationId;
const ENVIRONMENT = {
  LEMNARIA_PUBLIC_ORIGIN: "https://deployment-origin.example",
} as const;

beforeEach(() => {
  resetSettingsWorld();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function organizationNamed(displayName: string): FakeOrganization {
  return {
    id: ORGANIZATION,
    slug: "organization-7",
    kind: "manufacturer",
    displayName,
    status: "active",
    isFallbackForUnmappedHosts: false,
  };
}

function directoryOf(
  displayName: string,
  hasCanonicalHost: boolean,
): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [organizationNamed(displayName)],
    domains: hasCanonicalHost
      ? [
          {
            host: "kitchens.seven.example",
            organizationId: ORGANIZATION,
            isCanonical: true,
          },
        ]
      : [],
  });
}

async function bothPaths(): Promise<{
  readonly request: unknown;
  readonly digest: unknown;
}> {
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", ENVIRONMENT.LEMNARIA_PUBLIC_ORIGIN);
  const digest = await readDigestMailIdentity({
    organization: ORGANIZATION,
    openSettingsStore: () => settingsStoreOfTest(ORGANIZATION),
    environment: ENVIRONMENT,
  });
  // The request path keeps a reading 30 s: the digest's was read from the store, so the request's starts from none.
  resetSettingsWorldReadingsOnly();
  const request = await readMailIdentity(ORGANIZATION);
  return { request, digest };
}

function resetSettingsWorldReadingsOnly(): void {
  Reflect.deleteProperty(
    globalThis,
    Symbol.for("lemnaria.organizationSettingsSnapshot"),
  );
}

const NAMES = [
  "Active Shop",
  "Кухни",
  "Acme\u202Ereversed",
  "Acme\u0007bell",
  "A",
  "x".repeat(120),
];

const LOCALE_SETS: readonly (readonly string[])[] = [
  ["ro", "ru"],
  ["ru"],
  ["ro"],
  ["ro", "xx"],
  ["xx"],
  [],
  ["ru", "ro", "ru"],
];

const DEFAULTS = ["ro", "ru", "xx", ""];
const ADDRESSES: readonly (string | null)[] = [
  null,
  "desk@seven.example",
  "Desk@Seven.Example",
  "desk@bücher.example",
  "not-an-address",
  "a@b.example,c@d.example",
  "x".repeat(250) + "@seven.example",
];
const FLAGS: readonly unknown[] = [true, false, "true", 1, null, undefined];

const settingsArbitrary = fc.record({
  locales: fc.constantFrom(...LOCALE_SETS),
  defaultLocale: fc.constantFrom(...DEFAULTS),
  displayName: fc.constant("ignored"),
  notificationAddress: fc.constantFrom(...ADDRESSES),
  usesDeploymentNotificationAddress: fc.constantFrom(...FLAGS),
  usesDeploymentShopPhone: fc.constant(false),
  usesDeploymentOrigin: fc.constantFrom(...FLAGS),
});

describe("the request path's identity and the digest's, over the same entry and the same settings", () => {
  it("are equal for any name, any canonical host and any row the store may hold", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...NAMES),
        fc.boolean(),
        settingsArbitrary,
        async (name, hasCanonicalHost, row) => {
          resetSettingsWorld();
          useOrganizationDirectory(directoryOf(name, hasCanonicalHost));
          probeSettingsStore(ORGANIZATION, () =>
            Promise.resolve(row as unknown as OrganizationSettings),
          );

          const { request, digest } = await bothPaths();

          expect(digest).toEqual(request);
        },
      ),
      { numRuns: 200 },
    );
  });

  it.each([
    ["rejects with an Error", () => Promise.reject(new Error("down"))],
    ["rejects with a string", () => Promise.reject("down" as never)],
    ["rejects with undefined", () => Promise.reject(undefined as never)],
    [
      "throws before it returns a promise",
      () => {
        throw new Error("down");
      },
    ],
  ])(
    "are equal, and give no mail, when the settings store %s",
    async (_name, answer) => {
      useOrganizationDirectory(directoryOf("Active Shop", true));
      probeSettingsStore(ORGANIZATION, answer);

      const { request, digest } = await bothPaths();

      expect(digest).toEqual(request);
      expect(digest).toEqual({
        kind: "unreadable",
        reason: "settings-unreadable",
      });
    },
  );

  // No store of ours answers this (the Neon store validates its row); the read still answers and never throws.
  it.each([
    ["answers null", () => Promise.resolve(null as never)],
    [
      "answers a row with no languages at all",
      () => Promise.resolve({} as never),
    ],
  ])(
    "answers, and does not throw, when the settings store %s",
    async (_name, answer) => {
      useOrganizationDirectory(directoryOf("Active Shop", true));
      probeSettingsStore(ORGANIZATION, answer);

      const { digest } = await bothPaths();

      expect(digest).toEqual({
        kind: "unreadable",
        reason: "settings-unreadable",
      });
    },
  );

  it.each([
    ["rejects", () => Promise.reject(new Error("the directory is down"))],
    ["answers nothing it holds", () => Promise.resolve([])],
  ])(
    "are equal when the host directory %s: the organization is not in it",
    async (_name, answer) => {
      const inner = directoryOf("Active Shop", true);
      useOrganizationDirectory(
        Object.assign(Object.create(inner) as FakeOrganizationDirectory, {
          readHostDirectory: answer,
        }),
      );
      probeSettingsStore(ORGANIZATION, () =>
        Promise.resolve({
          locales: ["ro", "ru"],
          defaultLocale: "ro",
          displayName: "x",
          notificationAddress: "desk@seven.example",
          usesDeploymentNotificationAddress: false,
          usesDeploymentShopPhone: false,
          usesDeploymentOrigin: false,
        }),
      );

      const { request, digest } = await bothPaths();

      expect(digest).toEqual(request);
      expect(digest).toEqual({
        kind: "unreadable",
        reason: "directory-unavailable",
      });
    },
  );
});

describe("the wait for the settings, on both paths, at its edges", () => {
  const ANSWERS_AT_MS = [
    0,
    1_000,
    MAIL_SETTINGS_DEADLINE_MS - 1,
    MAIL_SETTINGS_DEADLINE_MS + 1,
    MAIL_SETTINGS_DEADLINE_MS * 2,
  ];

  async function identityWhenSettingsAnswerAfter(
    answersAtMs: number,
    which: "request" | "digest",
  ): Promise<unknown> {
    resetSettingsWorld();
    useOrganizationDirectory(directoryOf("Active Shop", true));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", ENVIRONMENT.LEMNARIA_PUBLIC_ORIGIN);
    probeSettingsStore(
      ORGANIZATION,
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              locales: ["ro", "ru"],
              defaultLocale: "ro",
              displayName: "x",
              notificationAddress: "desk@seven.example",
              usesDeploymentNotificationAddress: false,
              usesDeploymentShopPhone: false,
              usesDeploymentOrigin: false,
            });
          }, answersAtMs);
        }),
    );
    const pending =
      which === "digest"
        ? readDigestMailIdentity({
            organization: ORGANIZATION,
            openSettingsStore: () => settingsStoreOfTest(ORGANIZATION),
            environment: ENVIRONMENT,
          })
        : readMailIdentity(ORGANIZATION);
    await vi.advanceTimersByTimeAsync(MAIL_SETTINGS_DEADLINE_MS * 3);
    const outcome = await pending;
    vi.useRealTimers();
    return outcome;
  }

  it.each(ANSWERS_AT_MS)(
    "settings answering at %i ms give the same identity on both paths",
    async (answersAtMs) => {
      const digest = await identityWhenSettingsAnswerAfter(
        answersAtMs,
        "digest",
      );
      const request = await identityWhenSettingsAnswerAfter(
        answersAtMs,
        "request",
      );

      expect(digest).toEqual(request);
      expect(
        (digest as { kind: string }).kind,
        `answering at ${String(answersAtMs)} ms`,
      ).toBe(
        answersAtMs < MAIL_SETTINGS_DEADLINE_MS ? "resolved" : "unreadable",
      );
    },
  );

  // Both ask before they set their timer, so an answer at the deadline itself counts on both.
  it("the deadline itself, 5,000 ms: both paths still take the answer that arrives then", async () => {
    const digest = await identityWhenSettingsAnswerAfter(
      MAIL_SETTINGS_DEADLINE_MS,
      "digest",
    );
    const request = await identityWhenSettingsAnswerAfter(
      MAIL_SETTINGS_DEADLINE_MS,
      "request",
    );

    expect(digest).toEqual(request);
  });

  it("holds the figure itself at 5,000 ms", () => {
    expect(MAIL_SETTINGS_DEADLINE_MS).toBe(5_000);
  });
});
