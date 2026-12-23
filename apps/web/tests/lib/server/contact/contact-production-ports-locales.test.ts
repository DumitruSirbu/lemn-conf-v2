import {
  OrganizationSettingsStoreError,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import { SAMPLE_PRICE_BOOK } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { serveRequestsFrom } from "../../../support/request-world";
import { ACME, ACME_HOST } from "../organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
} from "../../../support/organization-settings-world";
import { SAMPLE_PRICE_ROOT } from "../../../support/sample-price-root";
import { bodyOf, callbackBodyOf } from "./submit-contact-harness";

/**
 * The languages a contact request is judged against (M23 W2 D11): the organization's offered ones for a body that is well
 * formed and has been admitted by the every-request bucket, the platform's when its settings cannot be read, and no
 * settings read at all for a body that is refused whatever they say.
 */
const ONLY_RUSSIAN: OrganizationSettings = {
  ...LEMNARIA_SETTINGS,
  locales: ["ru"],
  defaultLocale: "ru",
};
const PLATFORM_LOCALES = ["ro", "ru"];

const spies = vi.hoisted(() => ({
  makeContactJudge: vi.fn(),
  readActivePriceBook: vi.fn(),
}));

vi.mock("@/lib/server/contact/judge-contact-request", () => ({
  makeContactJudge: spies.makeContactJudge,
}));
vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => "a sender",
}));
vi.mock("@/lib/server/load-owned-design", () => ({ loadOwnedDesign: vi.fn() }));
vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: () => ({}),
}));
vi.mock("@/lib/server/active-price-book", () => ({
  readActivePriceBook: spies.readActivePriceBook,
}));
vi.mock("@/lib/server/repository", () => ({
  getSentKitchenViewRepository: vi.fn(),
}));

const { admitContactRequest } = await import(
  "@/lib/server/contact/contact-production-ports"
);

const everyRequest = vi.fn();

beforeEach(() => {
  everyRequest.mockReset().mockResolvedValue(undefined);
  spies.makeContactJudge.mockReturnValue({
    everyRequest,
    triesOfStoredRequest: vi.fn(),
  });
  spies.readActivePriceBook.mockImplementation(() =>
    Promise.resolve({ ...SAMPLE_PRICE_ROOT, book: { ...SAMPLE_PRICE_BOOK } }),
  );
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  spies.makeContactJudge.mockReset();
  spies.readActivePriceBook.mockReset();
});

async function servedLocalesOf(text: string): Promise<readonly string[]> {
  const admitted = await admitContactRequest(new Headers(), text);
  if (admitted.kind !== "ports") throw new Error("expected the ports");
  return admitted.ports.servedLocales;
}

describe("the languages an admitted, well-formed request is judged against", () => {
  beforeEach(() => {
    serveRequestsFrom(ACME_HOST);
  });

  it.each([
    ["a design's request", bodyOf({ locale: "ru" })],
    ["a callback request", callbackBodyOf({ locale: "ru" })],
  ])(
    "are the organization's offered languages, for %s",
    async (_name, text) => {
      seedSettings(ACME.id, ONLY_RUSSIAN);

      expect(await servedLocalesOf(text)).toEqual(["ru"]);
    },
  );

  it("are both platform languages for an organization that offers both", async () => {
    seedSettings(ACME.id, LEMNARIA_SETTINGS);

    expect(await servedLocalesOf(callbackBodyOf())).toEqual(PLATFORM_LOCALES);
  });

  it.each([
    ["an organization with no settings row", () => undefined],
    [
      "a store that fails",
      () =>
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        ),
    ],
    [
      "a row that names no language the platform serves",
      () => {
        seedSettings(ACME.id, {
          ...ONLY_RUSSIAN,
          locales: ["en"],
          defaultLocale: "en",
        });
      },
    ],
  ])(
    "are the platform's when the settings cannot be read: %s",
    async (_name, plant) => {
      plant();

      expect(await servedLocalesOf(callbackBodyOf())).toEqual(PLATFORM_LOCALES);
    },
  );

  it("make a body that names a language the organization dropped a refusal, and read no price for it", async () => {
    seedSettings(ACME.id, ONLY_RUSSIAN);

    const served = await servedLocalesOf(bodyOf({ locale: "ro" }));

    expect(served).toEqual(["ru"]);
    expect(spies.readActivePriceBook).not.toHaveBeenCalled();
  });
});

describe("the settings are read only for a request that is admitted and well formed", () => {
  beforeEach(() => {
    serveRequestsFrom(ACME_HOST);
  });

  it.each([
    ["text that is not JSON", "not json"],
    ["an empty object", "{}"],
    [
      "a body with a language the platform does not serve",
      bodyOf({ locale: "xx" }),
    ],
    ["a body with another field broken", bodyOf({ clientRequestId: "short" })],
  ])("never, for %s", async (_name, text) => {
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(ONLY_RUSSIAN),
    );

    expect(await servedLocalesOf(text)).toEqual(PLATFORM_LOCALES);
    expect(store.reads()).toBe(0);
  });

  it("never, for a request the every-request bucket refuses", async () => {
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(ONLY_RUSSIAN),
    );
    const refusal = new Response("limited", { status: 429 });
    everyRequest.mockResolvedValue(refusal);

    const admitted = await admitContactRequest(new Headers(), callbackBodyOf());

    expect(admitted).toEqual({ kind: "limited", answer: refusal });
    expect(store.reads()).toBe(0);
  });

  it("once, for an admitted one", async () => {
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(ONLY_RUSSIAN),
    );

    await servedLocalesOf(callbackBodyOf({ locale: "ru" }));

    expect(store.reads()).toBe(1);
  });
});
