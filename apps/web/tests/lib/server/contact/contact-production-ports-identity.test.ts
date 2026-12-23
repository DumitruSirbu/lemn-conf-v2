import { SAMPLE_PRICE_BOOK } from "@lemnaria/configurator-domain";
import {
  FakeOrganizationDirectory,
  OrganizationSettingsStoreError,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { routing } from "@/i18n/routing";
import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";
import ruMessages from "@/messages/ru.json";

import {
  OWN_NOTIFICATION_ADDRESS,
  settingsWithOwnAddress,
} from "../../../support/organization-own-settings";
import {
  probeSettingsStore,
  seedSettings,
} from "../../../support/organization-settings-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { SAMPLE_PRICE_ROOT } from "../../../support/sample-price-root";
import { ACME, LEMNARIA } from "../organization/directory-for-tests";
import { callbackBodyOf } from "./submit-contact-harness";

/**
 * M23 W2b S5, D10: where the organization's mail identity is read for a contact request, and what the ports are made of
 * it. The identity is read once, for a request the every-request bucket admitted, and for a body the orchestration will
 * not refuse at once; then the sender, the origin and the notice's name are the organization's own.
 */
const ACME_HOST = "shop.acme.example";
const ACME_NAME = "Acme Kuhni";

const spies = vi.hoisted(() => ({
  makeContactJudge: vi.fn(),
  createMailSender: vi.fn(),
}));

vi.mock("@/lib/server/contact/judge-contact-request", () => ({
  makeContactJudge: spies.makeContactJudge,
}));
vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: spies.createMailSender,
}));
vi.mock("@/lib/server/load-owned-design", () => ({ loadOwnedDesign: vi.fn() }));
vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: () => ({}),
}));
vi.mock("@/lib/server/active-price-book", () => ({
  readActivePriceBook: () =>
    Promise.resolve({ ...SAMPLE_PRICE_ROOT, book: { ...SAMPLE_PRICE_BOOK } }),
}));
vi.mock("@/lib/server/repository", () => ({
  getSentKitchenViewRepository: () => ({}),
}));

const { admitContactRequest, makeContactProductionPorts } = await import(
  "@/lib/server/contact/contact-production-ports"
);

const everyRequest = vi.fn();
let warn: ReturnType<typeof vi.spyOn>;

function useAcme(
  displayName = ACME_NAME,
  { hasCanonicalHost = true } = {},
): void {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [
        { ...LEMNARIA, displayName: "Lemnaria" },
        { ...ACME, displayName },
      ],
      domains: [
        {
          host: ACME_HOST,
          organizationId: ACME.id,
          isCanonical: hasCanonicalHost,
        },
      ],
    }),
  );
  serveRequestsFrom(ACME_HOST);
}

beforeEach(() => {
  everyRequest.mockReset().mockResolvedValue(undefined);
  spies.makeContactJudge.mockReturnValue({
    everyRequest,
    triesOfStoredRequest: vi.fn(),
  });
  spies.createMailSender.mockReturnValue({
    kind: "sender",
    sender: "a sender",
  });
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  seedSettings(ACME.id, settingsWithOwnAddress());
  useAcme();
});

afterEach(() => {
  vi.restoreAllMocks();
  Object.values(spies).forEach((spy) => spy.mockReset());
});

async function portsOf(text: string) {
  const admitted = await admitContactRequest(new Headers(), text);
  if (admitted.kind !== "ports") throw new Error("the request was limited");
  return admitted.ports;
}

describe("when the identity is read", () => {
  it("is not read for a request the every-request bucket refuses: nothing of the settings is asked", async () => {
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress()),
    );
    everyRequest.mockResolvedValue(new Response("limited", { status: 429 }));

    const admitted = await admitContactRequest(new Headers(), callbackBodyOf());

    expect(admitted.kind).toBe("limited");
    expect(store.reads()).toBe(0);
  });

  it.each([["{}"], ["not json"], [""]])(
    "is not read for a text the orchestration refuses before it makes a sender: %j",
    async (text) => {
      const store = probeSettingsStore(ACME.id, () =>
        Promise.resolve(settingsWithOwnAddress()),
      );

      await admitContactRequest(new Headers(), text);

      expect(store.reads()).toBe(0);
    },
  );

  it("is read once for a request that parses, the page's read of the same settings joining it", async () => {
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress()),
    );

    await portsOf(callbackBodyOf());

    expect(store.reads()).toBe(1);
  });
});

describe("what the identity makes of the ports", () => {
  it("builds the sender for the organization's own addressing, from the process's environment, only when asked", async () => {
    const ports = await portsOf(callbackBodyOf());
    expect(spies.createMailSender).not.toHaveBeenCalled();

    ports.createSender();

    expect(spies.createMailSender).toHaveBeenCalledExactlyOnceWith(
      process.env,
      {
        recipient: { kind: "address", address: OWN_NOTIFICATION_ADDRESS },
        identity: {
          kind: "organization",
          displayName: ACME_NAME,
          replyTo: OWN_NOTIFICATION_ADDRESS,
        },
      },
    );
  });

  it("writes the notice's words with the organization's name for `brand`", async () => {
    const ports = await portsOf(callbackBodyOf());

    expect(ports.noticeContent.brand).toBe(ACME_NAME);
  });

  it("hands the organization's canonical host as the link's origin, and none when it has no canonical host", async () => {
    expect((await portsOf(callbackBodyOf())).readPublicOrigin()).toEqual({
      status: "configured",
      origin: `https://${ACME_HOST}`,
    });

    useAcme(ACME_NAME, { hasCanonicalHost: false });

    expect((await portsOf(callbackBodyOf())).readPublicOrigin().status).toBe(
      "unavailable",
    );
  });

  it("is unavailable and builds nothing when the settings cannot be read, so the request is refused before it stores", async () => {
    probeSettingsStore(ACME.id, () =>
      Promise.reject(new OrganizationSettingsStoreError("unreadable")),
    );

    const ports = await portsOf(callbackBodyOf());

    expect(ports.createSender().kind).toBe("unavailable");
    expect(spies.createMailSender).not.toHaveBeenCalled();
    expect(ports.readPublicOrigin().status).toBe("unavailable");
  });

  it("builds the factory's refusing sender from the outcome's own addressing for a name that cannot stand, with the unbranded words", async () => {
    useAcme("Acme\u202Eevil");

    const ports = await portsOf(callbackBodyOf());
    ports.createSender();

    expect(spies.createMailSender).toHaveBeenCalledExactlyOnceWith(
      process.env,
      { recipient: { kind: "none" }, identity: { kind: "deployment" } },
    );
    expect(ports.noticeContent.brand).toBe("Lemnaria");
  });

  it("builds a sender with no recipient and writes this path's line for it once, for an organization with no address", async () => {
    seedSettingsWithoutAddress();

    const ports = await portsOf(callbackBodyOf());
    ports.createSender();
    ports.createSender();

    expect(spies.createMailSender).toHaveBeenCalledWith(process.env, {
      recipient: { kind: "none" },
      identity: { kind: "organization", displayName: ACME_NAME },
    });
    const lines = warn.mock.calls.filter(
      (call) =>
        (call[1] as { event?: string } | undefined)?.event ===
        "contact-notice-recipient-missing",
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]?.[1]).toEqual({
      event: "contact-notice-recipient-missing",
      organizationId: ACME.id,
    });
  });

  it("hands the organization's default language as the notice's one language, for the words and for the link", async () => {
    probeSettingsStore(ACME.id, () =>
      Promise.resolve({
        ...settingsWithOwnAddress(),
        locales: ["ro", "ru"],
        defaultLocale: "ru",
      }),
    );

    const ports = await portsOf(callbackBodyOf({ locale: "ro" }));

    expect(ports.noticeLocale).toBe("ru");
    expect(ports.noticeContent.leadNotice.heading).toBe(
      ruMessages.leadNotice.heading,
    );
  });

  it("proves the notice in the platform's default language when the identity gives none, and the notice cannot then be sent", async () => {
    probeSettingsStore(ACME.id, () =>
      Promise.reject(new OrganizationSettingsStoreError("unreadable")),
    );
    const unreadable = await portsOf(callbackBodyOf());
    useAcme("Acme\u202Eevil");
    const refused = await portsOf(callbackBodyOf());

    expect(unreadable.noticeLocale).toBe(routing.defaultLocale);
    expect(refused.noticeLocale).toBe(routing.defaultLocale);
    expect(unreadable.createSender().kind).toBe("unavailable");
    refused.createSender();
    expect(spies.createMailSender).toHaveBeenCalledWith(process.env, {
      recipient: { kind: "none" },
      identity: { kind: "deployment" },
    });
  });

  it("hands Lemnaria the deployment's addressing, as it always had it", async () => {
    serveRequestsFrom("lemnaria.example");

    const ports = await portsOf(callbackBodyOf());
    ports.createSender();

    expect(spies.createMailSender).toHaveBeenCalledWith(
      process.env,
      DEPLOYMENT_SHOP_ADDRESSING,
    );
  });

  it("makes the same of the ports a request that is not admitted gets, for the callers that make them whole", async () => {
    const ports = await makeContactProductionPorts(new Headers());
    ports.createSender();

    expect(spies.createMailSender).toHaveBeenCalledWith(
      process.env,
      expect.objectContaining({ recipient: expect.anything() as unknown }),
    );
  });
});

function seedSettingsWithoutAddress(): void {
  probeSettingsStore(ACME.id, () =>
    Promise.resolve(settingsWithOwnAddress(null)),
  );
}
