import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
  FakeOrganizationDirectory,
  FakeSentKitchenViewRepository,
  OrganizationSettingsStoreError,
  type FakeOrganization,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import {
  bodyOf,
  callbackBodyOf,
  NAME_MARKER,
} from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  OWN_NOTIFICATION_ADDRESS,
  settingsWithOwnAddress,
} from "../../../support/organization-own-settings";
import {
  probeSettingsStore,
  resetSettingsWorld,
  seedSettings,
} from "../../../support/organization-settings-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

/**
 * M23 W2b S5 (D10, plan section 9 rows S5): the contact request through the real route, with the factory's own fake as
 * the sender, so what is observed is what the factory was asked to build: the recipient and the identity of the
 * organization of the host, and never the deployment's for another. Only what reaches outside the process is a fake.
 */
const ACME_NAME = "Acme Kuhni";
const ACME_CANONICAL_HOST = "shop.acme.example";
const ACME_REFERENCE = "LM-AAAAAAAA";
const LEMNARIA_REFERENCE = "LM-BBBBBBBB";
const SENTINEL_HOST_LABEL = "sentinel-host";
/** A host no organization maps: Lemnaria answers it as the fallback. */
const UNMAPPED_HOST = "unmapped.example";

const world = vi.hoisted(() => ({
  stores: new Map<number, unknown>(),
  views: new Map<number, unknown>(),
  fakes: [] as {
    readonly sent: readonly { readonly text: string; readonly html?: string }[];
    readonly addressing: unknown;
  }[],
}));

vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: (organization: number) =>
    world.stores.get(organization),
}));
vi.mock("@/lib/server/contact/sent-mark-store-instance", () =>
  import("../../../support/sent-mark-store-fake").then((fake) =>
    fake.fakeSentMarkStoreModule(),
  ),
);
vi.mock("@/lib/server/load-owned-design", () => ({
  loadOwnedDesign: () =>
    Promise.resolve({
      kind: "found",
      design: KITCHEN_L_DESIGN,
      revision: "1",
    }),
}));
vi.mock("@/lib/server/repository", () => ({
  getSentKitchenViewRepository: (organization: number) =>
    world.views.get(organization),
}));
vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const actual =
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>();
  return {
    ...actual,
    createFakeMailSender: (
      ...args: Parameters<typeof actual.createFakeMailSender>
    ) => {
      const fake = actual.createFakeMailSender(...args);
      world.fakes.push(fake);
      return fake;
    },
  };
});

/** The route as a new process has it, so a line written once per process is written once for each test. */
let POST: typeof import("../../../../src/app/api/contact-submissions/route").POST;

let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
let acmeStore: FakeContactSubmissionStore;
let lemnariaStore: FakeContactSubmissionStore;

function useDirectory(acme: Partial<FakeOrganization> = {}): void {
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [
        { ...LEMNARIA, displayName: "Lemnaria" },
        { ...ACME, displayName: ACME_NAME, ...acme },
      ],
      domains: [
        {
          host: ACME_CANONICAL_HOST,
          organizationId: ACME.id,
          isCanonical: true,
        },
      ],
    }),
  );
}

beforeEach(async () => {
  vi.resetModules();
  ({ POST } = await import(
    "../../../../src/app/api/contact-submissions/route"
  ));
  const tables = new FakeContactSubmissionTables();
  const acmeReferences = [ACME_REFERENCE, "LM-GGGGGGGG", "LM-HHHHHHHH"];
  acmeStore = new FakeContactSubmissionStore(
    ACME.id,
    { proposeReference: () => acmeReferences.shift() ?? "LM-FFFFFFFF" },
    tables,
  );
  const lemnariaReferences = [LEMNARIA_REFERENCE, "LM-CCCCCCCC", "LM-DDDDDDDD"];
  lemnariaStore = new FakeContactSubmissionStore(
    LEMNARIA_ORGANIZATION_ID,
    { proposeReference: () => lemnariaReferences.shift() ?? "LM-EEEEEEEE" },
    tables,
  );
  world.stores.set(ACME.id, acmeStore);
  world.stores.set(LEMNARIA_ORGANIZATION_ID, lemnariaStore);
  world.views.set(ACME.id, new FakeSentKitchenViewRepository(ACME.id));
  world.views.set(
    LEMNARIA_ORGANIZATION_ID,
    new FakeSentKitchenViewRepository(LEMNARIA_ORGANIZATION_ID),
  );
  world.fakes.length = 0;
  vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", "1");
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "https://lemnaria.example");
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  useDirectory();
  seedSettings(ACME.id, settingsWithOwnAddress());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

function post(body: string, host: string | undefined): Promise<Response> {
  serveRequestsFrom(host ?? UNMAPPED_HOST);
  return POST(
    new NextRequest("https://lemnaria.test/api/contact-submissions", {
      method: "POST",
      body,
      headers: {
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        ...(host === undefined ? {} : { host }),
      },
    }),
  );
}

function jsonOf(answer: Response): Promise<Record<string, unknown>> {
  return answer.json() as Promise<Record<string, unknown>>;
}

function everythingWritten(): string {
  return JSON.stringify([...warn.mock.calls, ...error.mock.calls]);
}

function linesOfEvent(event: string): Record<string, unknown>[] {
  return [...warn.mock.calls, ...error.mock.calls]
    .map((call): unknown => call[1])
    .filter(
      (line): line is Record<string, unknown> =>
        typeof line === "object" &&
        line !== null &&
        (line as { event?: unknown }).event === event,
    );
}

describe("a contact request on an organization's host, with its own address", () => {
  it("builds the shop's sender for that address and that name, and mails the notice with no recipient member of its own", async () => {
    const answer = await post(callbackBodyOf(), ACME_CANONICAL_HOST);

    expect(await jsonOf(answer)).toEqual({
      status: "sent",
      reference: ACME_REFERENCE,
    });
    expect(world.fakes).toHaveLength(1);
    const [fake] = world.fakes;
    expect(fake?.addressing).toEqual({
      recipient: { kind: "address", address: OWN_NOTIFICATION_ADDRESS },
      identity: {
        kind: "organization",
        displayName: ACME_NAME,
        replyTo: OWN_NOTIFICATION_ADDRESS,
      },
    });
    expect(fake?.sent).toHaveLength(1);
    expect(Object.keys(fake?.sent[0] ?? {}).sort()).toEqual([
      "html",
      "key",
      "subject",
      "text",
    ]);
  });

  it("names the organization in the notice's wordmark and never Lemnaria", async () => {
    await post(callbackBodyOf(), ACME_CANONICAL_HOST);

    const html = world.fakes[0]?.sent[0]?.html ?? "";
    expect(html).toContain(ACME_NAME);
    expect(html).not.toContain("Lemnaria");
  });

  it("is otherwise the notice Lemnaria's own request gets: the same request differs in the brand alone", async () => {
    await post(callbackBodyOf(), undefined);
    await post(callbackBodyOf(), ACME_CANONICAL_HOST);

    const [lemnaria, acme] = world.fakes.map((fake) => fake.sent[0]);
    expect(lemnaria?.html).toContain("Lemnaria");
    expect(acme?.html?.replaceAll(ACME_NAME, "Lemnaria")).toBe(
      lemnaria?.html?.replaceAll(LEMNARIA_REFERENCE, ACME_REFERENCE),
    );
    expect(acme?.text.replaceAll(ACME_NAME, "Lemnaria")).toBe(
      lemnaria?.text.replaceAll(LEMNARIA_REFERENCE, ACME_REFERENCE),
    );
  });
});

describe("two hosts, two recipients", () => {
  it("builds Lemnaria's sender with the deployment's addressing and Acme's with its own, and never the deployment's for Acme", async () => {
    await post(
      callbackBodyOf({ clientRequestId: "req_lemnaria0000001" }),
      undefined,
    );
    await post(
      callbackBodyOf({ clientRequestId: "req_acme00000000001" }),
      ACME_CANONICAL_HOST,
    );
    await post(
      callbackBodyOf({ clientRequestId: "req_lemnaria0000002" }),
      undefined,
    );

    expect(world.fakes.map((fake) => fake.addressing)).toEqual([
      DEPLOYMENT_SHOP_ADDRESSING,
      expect.objectContaining({
        recipient: { kind: "address", address: OWN_NOTIFICATION_ADDRESS },
      }),
      DEPLOYMENT_SHOP_ADDRESSING,
    ]);
    expect(acmeStore.heldSubmissions()).toHaveLength(1);
    expect(lemnariaStore.heldSubmissions()).toHaveLength(2);
  });
});

describe("an organization with no address of its own and the deployment's flag false", () => {
  beforeEach(() => {
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsWithOwnAddress(null)),
    );
  });

  it("stores the request, sends nothing, and answers the notice-not-sent answer (502)", async () => {
    const answer = await post(callbackBodyOf(), ACME_CANONICAL_HOST);

    expect(answer.status).toBe(502);
    expect(await jsonOf(answer)).toMatchObject({
      code: "CONTACT_NOTICE_NOT_SENT",
    });
    expect(acmeStore.heldSubmissions()).toHaveLength(1);
    expect(world.fakes).toEqual([]);
  });

  it("writes this path's one line for the missing address and the notice-not-sent line, and nothing the customer typed", async () => {
    await post(
      callbackBodyOf({ clientRequestId: "req_acme00000000001" }),
      ACME_CANONICAL_HOST,
    );
    await post(
      callbackBodyOf({ clientRequestId: "req_acme00000000002" }),
      ACME_CANONICAL_HOST,
    );

    expect(linesOfEvent("contact-notice-recipient-missing")).toEqual([
      { event: "contact-notice-recipient-missing", organizationId: ACME.id },
    ]);
    expect(linesOfEvent("contact-notice-not-sent")).toHaveLength(2);
    const written = everythingWritten();
    for (const secret of [
      NAME_MARKER,
      "069 000 111",
      ACME_NAME,
      ACME_CANONICAL_HOST,
      OWN_NOTIFICATION_ADDRESS,
    ]) {
      expect(written).not.toContain(secret);
    }
  });

  it("is a request a direct POST reaches, as a design's request does", async () => {
    const answer = await post(bodyOf(), ACME_CANONICAL_HOST);

    expect(answer.status).toBe(502);
    expect(acmeStore.heldSubmissions()).toHaveLength(1);
  });

  it("mints no view-only link for a notice nobody can receive, and writes no line that blames the origin for it", async () => {
    await post(bodyOf(), ACME_CANONICAL_HOST);
    await post(bodyOf(), ACME_CANONICAL_HOST);

    const views = world.views.get(ACME.id) as FakeSentKitchenViewRepository;
    expect(views.heldViews()).toHaveLength(0);
    expect(linesOfEvent("sent-kitchen-link-unavailable")).toEqual([]);
  });
});

describe("an organization whose name cannot stand as a sender's", () => {
  beforeEach(() => {
    useDirectory({ displayName: `${SENTINEL_HOST_LABEL}\u202Eevil` });
  });

  it("stores the request, sends nothing, answers 502, and writes the identity's own line and the notice-not-sent line", async () => {
    const answer = await post(callbackBodyOf(), ACME_CANONICAL_HOST);

    expect(answer.status).toBe(502);
    expect(acmeStore.heldSubmissions()).toHaveLength(1);
    expect(world.fakes).toEqual([]);
    expect(linesOfEvent("organization-mail-identity-unusable")).toEqual([
      {
        event: "organization-mail-identity-unusable",
        organizationId: ACME.id,
        reason: "display-name-unusable",
      },
    ]);
    expect(linesOfEvent("contact-notice-not-sent")).toHaveLength(1);
    expect(linesOfEvent("contact-notice-recipient-missing")).toEqual([]);
    expect(everythingWritten()).not.toContain(SENTINEL_HOST_LABEL);
  });
});

describe("an organization whose settings cannot be read", () => {
  it.each([
    [
      "a store that fails",
      () =>
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        ),
    ],
    [
      "no settings row",
      () => {
        resetSettingsWorld();
      },
    ],
  ])(
    "is refused before anything is stored and is unavailable, so a retry may follow: %s",
    async (_name, plant) => {
      plant();

      const answer = await post(callbackBodyOf(), ACME_CANONICAL_HOST);

      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toMatchObject({
        code: "CONTACT_UNAVAILABLE",
      });
      expect(acmeStore.heldSubmissions()).toHaveLength(0);
      expect(world.fakes).toEqual([]);
      expect(linesOfEvent("contact-request-unavailable")).toEqual([
        expect.objectContaining({
          organizationId: ACME.id,
          cause: "sender-unusable",
        }),
      ]);
    },
  );
});

describe("the notice's link", () => {
  const ORIGIN_OF_ACME = `https://${ACME_CANONICAL_HOST}`;

  it("is on the organization's own origin: a design's request mails a link under its canonical host", async () => {
    await post(bodyOf(), ACME_CANONICAL_HOST);

    const text = world.fakes[0]?.sent[0]?.text ?? "";
    expect(text).toContain(`${ORIGIN_OF_ACME}/ro/s/`);
    expect(text).not.toContain("lemnaria.example");
  });

  it("is unavailable, and no link of another origin stands in, for an organization with no canonical host", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [
          { ...LEMNARIA, displayName: "Lemnaria" },
          { ...ACME, displayName: ACME_NAME },
        ],
        domains: [{ host: "acme.example", organizationId: ACME.id }],
      }),
    );

    const answer = await post(bodyOf(), "acme.example");

    expect(answer.status).toBe(200);
    const text = world.fakes[0]?.sent[0]?.text ?? "";
    expect(text).not.toMatch(/https?:\/\//u);
    expect(text).not.toContain("lemnaria.example");
  });

  it("is Lemnaria's, from the deployment's origin, for Lemnaria's own request", async () => {
    await post(bodyOf(), undefined);

    expect(world.fakes[0]?.sent[0]?.text).toContain(
      "https://lemnaria.example/ro/s/",
    );
  });
});

describe("the notice's language (S6, D8)", () => {
  const LINK_TOKEN = /\/s\/[0-9A-Za-z]{12}/u;

  function offering(defaultLocale: "ro" | "ru") {
    seedSettingsReplacing({
      ...settingsWithOwnAddress(),
      locales: ["ro", "ru"],
      defaultLocale,
    });
  }

  function seedSettingsReplacing(settings: OrganizationSettings): void {
    probeSettingsStore(ACME.id, () => Promise.resolve(settings));
  }

  it("is the organization's default language: a {ru} organization's notice is in Russian, with lang ru, and links and prints /ru/s/<token>", async () => {
    offering("ru");

    const answer = await post(bodyOf({ locale: "ro" }), ACME_CANONICAL_HOST);

    expect(answer.status).toBe(200);
    const message = world.fakes[0]?.sent[0];
    expect(message?.html).toContain('lang="ru"');
    expect(message?.html).toContain(ruMessages.leadNotice.heading);
    const [firstLine = ""] = (message?.text ?? "").split("\n");
    expect(firstLine).toContain(`https://${ACME_CANONICAL_HOST}/ru/s/`);
    expect(message?.text).toMatch(LINK_TOKEN);
    expect(message?.text).not.toContain("/ro/s/");
  });

  it("is never the customer's: a {ro} organization's notice stays Romanian when the customer writes in Russian", async () => {
    offering("ro");

    await post(bodyOf({ locale: "ru" }), ACME_CANONICAL_HOST);

    const message = world.fakes[0]?.sent[0];
    expect(message?.html).toContain('lang="ro"');
    expect(message?.html).toContain(roMessages.leadNotice.heading);
    expect(message?.text).toContain(`https://${ACME_CANONICAL_HOST}/ro/s/`);
  });

  it("is Lemnaria's own, Romanian, whatever the customer writes in", async () => {
    await post(bodyOf({ locale: "ru" }), undefined);

    const message = world.fakes[0]?.sent[0];
    expect(message?.html).toContain('lang="ro"');
    expect(message?.text).toContain("https://lemnaria.example/ro/s/");
  });

  it("keeps no kitchen link in a language the notice is not in: the stored copy and the link are one", async () => {
    offering("ru");

    await post(bodyOf(), ACME_CANONICAL_HOST);

    const views = world.views.get(ACME.id) as FakeSentKitchenViewRepository;
    expect(views.heldViews()).toHaveLength(1);
    const links = (world.fakes[0]?.sent[0]?.text ?? "").match(
      /https:\S+\/s\/\S+/gu,
    );
    expect(links?.every((link) => link.includes("/ru/s/"))).toBe(true);
  });
});
