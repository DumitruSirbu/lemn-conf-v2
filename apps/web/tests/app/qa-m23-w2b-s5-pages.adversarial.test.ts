/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- the point of these cases is a store that rejects with something that is not an Error */
import { fc } from "@fast-check/vitest";
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeOrganizationDirectory,
  OrganizationDirectoryError,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import { isValidElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isContactSendableFor } from "@/lib/server/contact/contact-availability";
import { mailIdentityOf } from "@/lib/server/organization/organization-mail-identity";

import { ACME, LEMNARIA } from "../lib/server/organization/directory-for-tests";
import { settingsWithOwnAddress } from "../support/organization-own-settings";
import { LEMNARIA_SETTINGS } from "../support/organization-settings-world";
import {
  probeSettingsStore,
  resetSettingsWorld,
} from "../support/organization-settings-world";
import { useOrganizationDirectory } from "../support/request-world";
import { serveRequestsFrom } from "../support/request-world";

/**
 * M23 W2b S5, attack 4: the contact pages. The form is closed exactly when the organization's own row says no notice of it
 * can ever be addressed (W2b-10), as a property against `mailIdentityOf`; open while the settings are unreadable, within the
 * reader's 1,000 ms; and the two pages' work is timed against their own read deadlines.
 */
const SENDABLE_ENVIRONMENT = {
  LEMNARIA_E2E_FAKE_MAIL: "1",
  DIGEST_SECRET:
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f",
} as const;
const UNSENDABLE_ENVIRONMENT = {
  LEMNARIA_E2E_FAKE_MAIL: "1",
} as const;
const ACME_HOST = "shop.acme.example";

const state = vi.hoisted(() => ({
  findSentReference: undefined as undefined | (() => Promise<unknown>),
}));

vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: () => Promise.resolve(),
}));
vi.mock("@/lib/server/load-owned-design", () => ({
  loadOwnedDesign: () =>
    Promise.resolve({
      kind: "found",
      design: KITCHEN_L_DESIGN,
      revision: "1",
    }),
}));
vi.mock("@/lib/server/preset/redirect-update-candidate", () => ({
  redirectUpdateCandidateToEditor: () => Promise.resolve(),
}));
vi.mock("@/lib/server/with-active-price-book", () => ({
  withActivePriceBook: (element: unknown) => Promise.resolve(element),
}));
vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: () => ({
    findSentReference: () =>
      state.findSentReference === undefined
        ? Promise.resolve(undefined)
        : state.findSentReference(),
  }),
}));
vi.mock("@/app/d/[id]/contact/hydrate-and-contact", () => ({
  HydrateAndContact: () => null,
}));
vi.mock("@/app/d/[id]/design-load-error", () => ({
  DesignLoadError: () => null,
}));

let unhandled: unknown[];
const onUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

beforeEach(() => {
  unhandled = [];
  process.on("unhandledRejection", onUnhandled);
  state.findSentReference = undefined;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [
        { ...LEMNARIA, displayName: "Lemnaria" },
        { ...ACME, displayName: "Acme Kuhni" },
      ],
      domains: [
        { host: ACME_HOST, organizationId: ACME.id, isCanonical: true },
      ],
    }),
  );
  serveRequestsFrom(ACME_HOST);
});

afterEach(() => {
  process.off("unhandledRejection", onUnhandled);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const FLAGS: readonly unknown[] = [
  true,
  false,
  undefined,
  null,
  "true",
  1,
  [true],
  {},
];

const ADDRESSES: readonly (string | null)[] = [
  null,
  "",
  "shop@acme.md",
  " shop@acme.md ",
  "Shop@ACME.MD",
  "a@b",
  "shop@acme.md,boss@acme.md",
  "Acme <shop@acme.md>",
  "shop@bücher.example",
  "shop@acme.md\r\nBcc: x@y.z",
  `${"x".repeat(250)}@acme.md`,
];

async function entryOfAcme() {
  const directory = new FakeOrganizationDirectory({
    organizations: [
      { ...LEMNARIA, displayName: "Lemnaria" },
      { ...ACME, displayName: "Acme Kuhni" },
    ],
    domains: [{ host: ACME_HOST, organizationId: ACME.id, isCanonical: true }],
  });
  const whole = await directory.readHostDirectory();
  const found = whole.find(
    (entry) =>
      entry.organization !== "unreadable" && entry.organization.id === ACME.id,
  );
  if (found === undefined)
    throw new Error("no entry for the test organization");
  return found;
}

describe("the form is closed exactly when the organization's own row leaves no address", () => {
  it("is closed iff the identity of the same settings has no recipient, over generated flags and addresses", async () => {
    const entry = await entryOfAcme();
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...FLAGS),
        fc.constantFrom(...FLAGS),
        fc.constantFrom(...ADDRESSES),
        async (addressFlag, originFlag, address) => {
          resetSettingsWorld();
          const settings = {
            ...settingsWithOwnAddress(address),
            usesDeploymentNotificationAddress: addressFlag,
            usesDeploymentOrigin: originFlag,
          } as unknown as OrganizationSettings;
          probeSettingsStore(ACME.id, () => Promise.resolve(settings));

          const isOpen = await isContactSendableFor(
            SENDABLE_ENVIRONMENT,
            ACME.id,
          );

          const identity = mailIdentityOf({
            entry,
            settings: { status: "read", settings },
            environment: { LEMNARIA_PUBLIC_ORIGIN: "https://x.example" },
          });
          expect(identity.kind).toBe("resolved");
          const hasNoRecipient =
            identity.kind === "resolved" &&
            identity.identity.addressing.recipient.kind === "none";
          expect(isOpen).toBe(!hasNoRecipient);
        },
      ),
      { numRuns: 150 },
    );
  });

  it("is closed for a server that cannot take a request, and then reads no settings", async () => {
    const probed = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress()),
    );

    const isOpen = await isContactSendableFor(UNSENDABLE_ENVIRONMENT, ACME.id);

    expect(isOpen).toBe(false);
    expect(probed.reads()).toBe(0);
  });
});

describe("while the settings cannot be read the form stays open, and the wait is the reader's 1,000 ms", () => {
  it.each([
    ["rejects", () => Promise.reject(new Error("down"))],
    [
      "throws a value that cannot be read",
      () =>
        Promise.reject(
          new Proxy(
            {},
            {
              get: () => {
                throw new Error("get");
              },
              getPrototypeOf: () => {
                throw new Error("getPrototypeOf");
              },
            },
          ),
        ),
    ],
    ["answers nothing", () => new Promise<never>(() => undefined)],
  ])(
    "is open when the store %s, and has answered by 1,000 ms",
    async (_name, answer) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      probeSettingsStore(ACME.id, answer);
      let settledAt: number | undefined;
      const startedAt = Date.now();

      const pending = isContactSendableFor(SENDABLE_ENVIRONMENT, ACME.id).then(
        (isOpen) => {
          settledAt = Date.now();
          return isOpen;
        },
      );
      await vi.advanceTimersByTimeAsync(1_000);

      expect(await pending).toBe(true);
      expect(
        (settledAt ?? Number.POSITIVE_INFINITY) - startedAt,
      ).toBeLessThanOrEqual(1_000);
      expect(unhandled).toEqual([]);
    },
  );
});

describe("the callback form's page, through the directory outage arm", () => {
  async function renderedProps(): Promise<Record<string, unknown>> {
    const { default: CallbackContactPage } = await import(
      "../../src/app/[locale]/configurator/contact/page"
    );
    const page = await CallbackContactPage();
    if (!isValidElement<Record<string, unknown>>(page)) {
      throw new Error("the page returned a non-element");
    }
    return page.props;
  }

  it("renders through an outage of the directory with the server's own state alone, and reads no settings", async () => {
    for (const [name, value] of Object.entries(SENDABLE_ENVIRONMENT)) {
      vi.stubEnv(name, value);
    }
    const probed = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress(null)),
    );
    const outage = new OrganizationDirectoryError("unavailable");
    useOrganizationDirectory(
      Object.create(
        new FakeOrganizationDirectory({ organizations: [], domains: [] }),
        { resolveHost: { value: () => Promise.reject(outage) } },
      ) as FakeOrganizationDirectory,
    );

    expect(await renderedProps()).toEqual({ isSendable: true });
    expect(probed.reads()).toBe(0);

    vi.stubEnv("DIGEST_SECRET", undefined);

    expect(await renderedProps()).toEqual({ isSendable: false });
  });

  it("does not render through a directory row it cannot read: that is no outage", async () => {
    for (const [name, value] of Object.entries(SENDABLE_ENVIRONMENT)) {
      vi.stubEnv(name, value);
    }
    useOrganizationDirectory(
      Object.create(
        new FakeOrganizationDirectory({ organizations: [], domains: [] }),
        {
          resolveHost: {
            value: () =>
              Promise.reject(
                new OrganizationDirectoryError("unexpected-answer"),
              ),
          },
        },
      ) as FakeOrganizationDirectory,
    );

    await expect(renderedProps()).rejects.toThrow();
  });

  it("is closed for the organization of the host when it has no address", async () => {
    for (const [name, value] of Object.entries(SENDABLE_ENVIRONMENT)) {
      vi.stubEnv(name, value);
    }
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress(null)),
    );

    expect(await renderedProps()).toEqual({ isSendable: false });
  });

  it("is open for Lemnaria, the host that is mapped to no one, whatever address its row holds, because its row uses the deployment's", async () => {
    for (const [name, value] of Object.entries(SENDABLE_ENVIRONMENT)) {
      vi.stubEnv(name, value);
    }
    serveRequestsFrom("unmapped.example");
    probeSettingsStore(LEMNARIA.id, () =>
      Promise.resolve({ ...LEMNARIA_SETTINGS, notificationAddress: null }),
    );

    expect(await renderedProps()).toEqual({ isSendable: true });
  });
});

describe("the kitchen's contact page, its two reads and their deadlines", () => {
  async function renderedKitchenPage(): Promise<unknown> {
    const { default: ContactPage } = await import(
      "../../src/app/[locale]/d/[id]/contact/page"
    );
    return ContactPage({
      params: Promise.resolve({ locale: "ro", id: "abcdefghijklmnopqrstu" }),
    });
  }

  async function elapsedUntilRendered(untilMs: number): Promise<number> {
    // Loaded before the clock is faked: a module's first import is real work that no timer advances.
    await import("../../src/app/[locale]/d/[id]/contact/page");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const startedAt = Date.now();
    let settledAt: number | undefined;
    const pending = renderedKitchenPage().then((page) => {
      settledAt = Date.now();
      return page;
    });
    for (
      let waited = 0;
      waited < untilMs && settledAt === undefined;
      waited += 10
    ) {
      await vi.advanceTimersByTimeAsync(10);
    }
    expect(settledAt, "the page rendered").toBeDefined();
    await pending;
    return (settledAt ?? Number.POSITIVE_INFINITY) - startedAt;
  }

  it("renders no later than the page's own read deadline (2,000 ms) when the sent reference and the settings both hang: independent reads are asked together", async () => {
    for (const [name, value] of Object.entries(SENDABLE_ENVIRONMENT)) {
      vi.stubEnv(name, value);
    }
    state.findSentReference = () => new Promise(() => undefined);
    probeSettingsStore(ACME.id, () => new Promise<never>(() => undefined));

    const elapsedMs = await elapsedUntilRendered(5_000);

    expect(elapsedMs).toBeLessThanOrEqual(2_050);
  });

  it("renders within the reader's 1,000 ms of the sent reference's answer when only the settings hang", async () => {
    for (const [name, value] of Object.entries(SENDABLE_ENVIRONMENT)) {
      vi.stubEnv(name, value);
    }
    probeSettingsStore(ACME.id, () => new Promise<never>(() => undefined));

    const elapsedMs = await elapsedUntilRendered(5_000);

    expect(elapsedMs).toBeLessThanOrEqual(1_050);
  });

  it("hands its form isSendable false for an organization with no address of its own", async () => {
    for (const [name, value] of Object.entries(SENDABLE_ENVIRONMENT)) {
      vi.stubEnv(name, value);
    }
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress(null)),
    );

    const page = await renderedKitchenPage();

    expect(isValidElement<{ isSendable: boolean }>(page)).toBe(true);
    expect((page as { props: { isSendable: boolean } }).props.isSendable).toBe(
      false,
    );
  });
});
