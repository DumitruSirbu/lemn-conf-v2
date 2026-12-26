import { fc } from "@fast-check/vitest";
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
  FakeOrganizationDirectory,
  FakeSentKitchenViewRepository,
  OrganizationSettingsStoreError,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

import {
  bodyOf,
  callbackBodyOf,
} from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  BETA,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  resetSettingsWorld,
} from "../../../support/organization-settings-world";
import { freshPlatformCeilingStore } from "../../../support/platform-ceiling-store";
import { useOrganizationDirectory } from "../../../support/request-world";
import {
  resetRequestWorld,
  stubHostSourceAsHost,
  worldState,
} from "../../../support/request-world-state";

/**
 * M23 W2b S6: the contact notice has one language, the organization's default, in its words, its `lang`, the path of its
 * link, the link as printed, the allow check and the proof's placeholder, whatever the customer's language and whatever
 * the request's path, cookies and headers say. The route runs through the real Gmail adapter with only the SMTP transport
 * faked, and the translation store is the one place a published text can come from.
 */
const DEPLOYMENT_INBOX = "inbox-sentinel@inbox-sentinel.example";
const DEPLOYMENT_ORIGIN = "https://origin-sentinel.example";
const ACME_HOST = "shop.acme.example";
const BETA_HOST = "shop.beta.example";
const UNMAPPED_HOST = "unmapped.example";
const LOCALES = ["ro", "ru"] as const;
type Locale = (typeof LOCALES)[number];
const MESSAGES = { ro: roMessages, ru: ruMessages } as const;
const SHARE_LINK = /https:\/\/[^\s"<>]+\/s\/[0-9A-Za-z]+/gu;

interface Wire {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly messageId: string;
  readonly to: string;
}

const world = vi.hoisted(() => ({
  stores: new Map<number, unknown>(),
  views: new Map<number, unknown>(),
  wire: [] as unknown[],
  failSends: 0,
  published: new Map<number, unknown>(),
  storesRead: [] as number[],
}));

vi.mock("nodemailer", () => ({
  createTransport: () => ({
    sendMail: (options: unknown) => {
      if (world.failSends > 0) {
        world.failSends -= 1;
        return Promise.reject(new Error("the library failed"));
      }
      world.wire.push(options);
      return Promise.resolve({
        accepted: [(options as { to: unknown }).to],
        rejected: [],
      });
    },
    close: () => undefined,
  }),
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
vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: (organization: number) => {
    world.storesRead.push(organization);
    return {
      readNewestVersionId: () =>
        Promise.resolve({
          versionId: `translationVersion${String(organization)}`,
          sequenceNumber: 1,
        }),
      readTexts: () =>
        Promise.resolve({
          kind: "found",
          texts: world.published.get(organization) ?? {},
        }),
    };
  },
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows: () =>
    Promise.resolve({ bookVersionId: "book", rows: [] }),
}));

let POST: typeof import("../../../../src/app/api/contact-submissions/route").POST;
let requestCounter = 0;

function directory(acmeName = "Acme Kuhni"): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [
      { ...LEMNARIA, displayName: "Lemnaria" },
      { ...ACME, displayName: acmeName },
      { ...BETA, displayName: "Beta Mobila" },
    ],
    domains: [
      { host: ACME_HOST, organizationId: ACME.id, isCanonical: true },
      { host: BETA_HOST, organizationId: BETA.id, isCanonical: true },
    ],
  });
}

/** A new process: modules, lines written once, stores and the settings readings. */
async function startProcess(): Promise<void> {
  vi.resetModules();
  ({ POST } = await import(
    "../../../../src/app/api/contact-submissions/route"
  ));
  const tables = new FakeContactSubmissionTables();
  for (const [organization, prefix] of [
    [LEMNARIA_ORGANIZATION_ID, "L"],
    [ACME.id, "A"],
    [BETA.id, "B"],
  ] as const) {
    let sequence = 0;
    world.stores.set(
      organization,
      new FakeContactSubmissionStore(
        organization,
        {
          proposeReference: () => {
            sequence += 1;
            return `LM-${prefix}${String(sequence).padStart(7, "0")}`;
          },
        },
        tables,
      ),
    );
    world.views.set(
      organization,
      new FakeSentKitchenViewRepository(organization),
    );
  }
  world.wire.length = 0;
  world.failSends = 0;
  world.published.clear();
  world.storesRead.length = 0;
  resetSettingsWorld();
  resetRequestWorld();
  stubHostSourceAsHost();
  worldState().headers = new Headers();
  freshPlatformCeilingStore();
  useOrganizationDirectory(directory());
}

beforeEach(() => {
  vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", undefined);
  vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "");
  vi.stubEnv("GOOGLE_EMAIL", "mailer@mailer-account.example");
  vi.stubEnv("GOOGLE_APP_PASSWORD", "abcdefghijklmnop");
  vi.stubEnv("LEAD_NOTIFICATION_ADDRESS", DEPLOYMENT_INBOX);
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", DEPLOYMENT_ORIGIN);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

function nextRequestId(): string {
  requestCounter += 1;
  return `req_s6${String(requestCounter).padStart(14, "0")}`;
}

function post(
  body: string,
  host: string,
  noise: Record<string, string> = {},
): Promise<Response> {
  requestCounter += 1;
  worldState().headers = new Headers({ host });
  return POST(
    new NextRequest("https://lemnaria.test/api/contact-submissions", {
      method: "POST",
      body,
      headers: {
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        "x-forwarded-for": `${String(20 + (requestCounter % 200))}.${String(requestCounter % 250)}.1.7`,
        host,
        ...noise,
      },
    }),
  );
}

function wireOf(): readonly Wire[] {
  return world.wire as readonly Wire[];
}

function settingsOf(
  locales: readonly Locale[],
  defaultLocale: Locale,
): OrganizationSettings {
  return { ...settingsWithOwnAddress(), locales: [...locales], defaultLocale };
}

function otherThan(locale: Locale): Locale {
  return locale === "ro" ? "ru" : "ro";
}

/** The sentence the files give a key, in a language, before its arguments are filled. */
function filesText(locale: Locale, ...path: string[]): string {
  return path.reduce<unknown>(
    (node, part) => (node as Record<string, unknown>)[part],
    MESSAGES[locale],
  ) as string;
}

const OFFERS: readonly (readonly [readonly Locale[], Locale])[] = [
  [["ro", "ru"], "ro"],
  [["ro", "ru"], "ru"],
  [["ru", "ro"], "ru"],
  [["ro"], "ro"],
  [["ru"], "ru"],
];

const NOISE: readonly Record<string, string>[] = [
  {},
  { "accept-language": "ru-RU,ru;q=0.9,ro;q=0.5" },
  { "accept-language": "ro" },
  { cookie: "NEXT_LOCALE=ru" },
  { cookie: "NEXT_LOCALE=ro; locale=ru" },
  { referer: "https://shop.acme.example/ru/configurator/contact" },
  { referer: "https://shop.acme.example/ro/d/abc/contact" },
  { "x-next-intl-locale": "ru", "x-pathname": "/ru/configurator/contact" },
  { "x-forwarded-prefix": "/ru" },
];

describe("one language everywhere in a notice, the organization's default", () => {
  it("writes the words, the lang, the link's path, the printed link and the placeholder's proof in the default, whoever writes and however the request is addressed", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...OFFERS),
        fc.constantFrom(...LOCALES),
        fc.constantFrom(...NOISE),
        fc.boolean(),
        async ([offered, defaultLocale], customerLocale, noise, isDesign) => {
          await startProcess();
          probeSettingsStore(ACME.id, () =>
            Promise.resolve(settingsOf(offered, defaultLocale)),
          );
          const requestId = nextRequestId();
          const body = isDesign
            ? bodyOf({ clientRequestId: requestId, locale: customerLocale })
            : callbackBodyOf({
                clientRequestId: requestId,
                locale: customerLocale,
              });

          const answer = await post(body, ACME_HOST, noise);

          if (!offered.includes(customerLocale)) {
            expect(answer.status).toBeGreaterThanOrEqual(400);
            expect(wireOf()).toHaveLength(0);
            return;
          }
          expect(answer.status).toBe(200);
          const [notice] = wireOf();
          expect(wireOf()).toHaveLength(1);
          if (notice === undefined) throw new Error("no notice");
          const other = otherThan(defaultLocale);
          expect(notice.html).toContain(`<html lang="${defaultLocale}"`);
          expect(notice.html).not.toContain(`<html lang="${other}"`);
          const subjectTemplate = filesText(
            defaultLocale,
            "leadNotice",
            "subject",
          ).split("{reference}")[0];
          expect(notice.subject.startsWith(subjectTemplate ?? "")).toBe(true);
          expect(notice.text).toContain(
            filesText(defaultLocale, "leadNotice", "labels", "name"),
          );
          expect(notice.text).not.toContain(
            `${filesText(other, "leadNotice", "labels", "name")}:`,
          );
          if (isDesign) {
            const links = notice.text.match(SHARE_LINK) ?? [];
            expect(links.length).toBeGreaterThan(0);
            for (const link of links) {
              expect(
                link.startsWith(`https://${ACME_HOST}/${defaultLocale}/s/`),
              ).toBe(true);
            }
            expect(notice.html).toContain(
              `https://${ACME_HOST}/${defaultLocale}/s/`,
            );
            expect(notice.html).not.toContain(`/${other}/s/`);
            expect(notice.text).not.toContain(`/${other}/s/`);
            expect(notice.html).not.toContain(
              filesText(defaultLocale, "leadNotice", "kitchen", "unavailable"),
            );
          }
          expect(JSON.stringify(notice)).not.toContain(DEPLOYMENT_ORIGIN);
        },
      ),
      { numRuns: 60 },
    );
  }, 120_000);

  it.each(LOCALES)(
    "writes Lemnaria's own notice in its row's default (%s), on the deployment's origin, whatever the customer writes in",
    async (defaultLocale) => {
      await startProcess();
      probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
        Promise.resolve({
          ...LEMNARIA_SETTINGS,
          locales: ["ro", "ru"],
          defaultLocale,
        }),
      );

      const answer = await post(
        bodyOf({
          clientRequestId: nextRequestId(),
          locale: otherThan(defaultLocale),
        }),
        UNMAPPED_HOST,
      );

      expect(answer.status).toBe(200);
      const [notice] = wireOf();
      expect(notice?.html).toContain(`<html lang="${defaultLocale}"`);
      expect(notice?.text).toContain(
        `${DEPLOYMENT_ORIGIN}/${defaultLocale}/s/`,
      );
      expect(notice?.text).not.toContain(`/${otherThan(defaultLocale)}/s/`);
    },
  );
});

describe("a replay after the organization changed its default language", () => {
  it("sends a failed first try's notice in the new language, under the same key, with one stored request and a copy per attempt", async () => {
    await startProcess();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf(["ro", "ru"], "ro")),
    );
    const body = bodyOf({ clientRequestId: nextRequestId() });
    world.failSends = 1;
    const first = await post(body, ACME_HOST);
    expect(first.status).toBe(502);
    expect(wireOf()).toHaveLength(0);

    resetSettingsWorld();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf(["ro", "ru"], "ru")),
    );
    const second = await post(body, ACME_HOST);

    expect(second.status).toBe(200);
    const [notice] = wireOf();
    expect(wireOf()).toHaveLength(1);
    expect(notice?.html).toContain('<html lang="ru"');
    expect(notice?.text).toContain(`https://${ACME_HOST}/ru/s/`);
    expect(notice?.text).not.toContain("/ro/s/");
    const store = world.stores.get(ACME.id) as FakeContactSubmissionStore;
    expect(store.heldSubmissions()).toHaveLength(1);
    const views = world.views.get(ACME.id) as FakeSentKitchenViewRepository;
    const copies = views.heldViews();
    // A new token and a new frozen copy for each attempt that reached its link: the link in the notice is the last one, and
    // it is under the language the notice is in; the first attempt's copy was never sent.
    expect(copies).toHaveLength(2);
    const token = /\/ru\/s\/([0-9A-Za-z]{12})/u.exec(notice?.text ?? "")?.[1];
    expect(token).toBeDefined();
  });

  it("sends nothing a second time when the first try's notice went, and says the request was sent, in whatever language the organization writes now", async () => {
    await startProcess();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf(["ro", "ru"], "ro")),
    );
    const body = bodyOf({ clientRequestId: nextRequestId() });
    expect((await post(body, ACME_HOST)).status).toBe(200);
    const firstNotice = wireOf()[0];

    resetSettingsWorld();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf(["ro", "ru"], "ru")),
    );
    const second = await post(body, ACME_HOST);

    expect(second.status).toBe(200);
    expect(wireOf()).toHaveLength(1);
    expect(firstNotice?.html).toContain('<html lang="ro"');
    const store = world.stores.get(ACME.id) as FakeContactSubmissionStore;
    expect(store.heldSubmissions()).toHaveLength(1);
    const views = world.views.get(ACME.id) as FakeSentKitchenViewRepository;
    expect(views.heldViews()).toHaveLength(1);
  });

  it("keys the notice by the request alone: the same key and message id in both languages, so a duplicate is a duplicate whatever it is written in", async () => {
    await startProcess();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf(["ro", "ru"], "ro")),
    );
    const body = bodyOf({ clientRequestId: nextRequestId() });
    world.failSends = 1;
    await post(body, ACME_HOST);
    // The failed first try reached the library but sent nothing; to see its message id the library accepts one and the
    // same request is played again from a fresh store of the settings in the other language.
    world.failSends = 0;
    resetSettingsWorld();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf(["ro", "ru"], "ru")),
    );
    await post(body, ACME_HOST);
    const inRussian = wireOf()[0];

    await startProcess();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf(["ro", "ru"], "ro")),
    );
    await post(body, ACME_HOST);
    const inRomanian = wireOf()[0];

    expect(inRussian?.messageId).toBeDefined();
    expect(inRussian?.messageId).toBe(inRomanian?.messageId);
    expect(inRussian?.html).not.toBe(inRomanian?.html);
  });
});

describe("an identity that cannot be read or has no name that can stand", () => {
  it.each([
    ["a design", (id: string) => bodyOf({ clientRequestId: id })],
    ["a callback", (id: string) => callbackBodyOf({ clientRequestId: id })],
  ])(
    "stores nothing and sends nothing for %s while the settings cannot be read",
    async (_kind, bodyFor) => {
      await startProcess();
      probeSettingsStore(ACME.id, () =>
        Promise.reject(new OrganizationSettingsStoreError("unreadable")),
      );

      const answer = await post(bodyFor(nextRequestId()), ACME_HOST);

      expect(answer.status).toBe(503);
      expect(wireOf()).toHaveLength(0);
      const store = world.stores.get(ACME.id) as FakeContactSubmissionStore;
      expect(store.heldSubmissions()).toHaveLength(0);
      const views = world.views.get(ACME.id) as FakeSentKitchenViewRepository;
      expect(views.heldViews()).toHaveLength(0);
    },
  );

  it.each(LOCALES)(
    "stores one request, no copy and sends no notice, in no language, for a name that cannot stand, with %s the default",
    async (defaultLocale) => {
      await startProcess();
      useOrganizationDirectory(directory("Acme\u202Eevil"));
      probeSettingsStore(ACME.id, () =>
        Promise.resolve(settingsOf(["ro", "ru"], defaultLocale)),
      );

      const answer = await post(
        bodyOf({ clientRequestId: nextRequestId() }),
        ACME_HOST,
      );

      expect(answer.status).toBe(502);
      expect(wireOf()).toHaveLength(0);
      const store = world.stores.get(ACME.id) as FakeContactSubmissionStore;
      expect(store.heldSubmissions()).toHaveLength(1);
      const views = world.views.get(ACME.id) as FakeSentKitchenViewRepository;
      expect(views.heldViews()).toHaveLength(0);
      // No link is attempted for a notice that will not be sent, so no line says one could not be made.
      expect(
        vi
          .mocked(console.error)
          .mock.calls.filter(([label]) => label === "[sent-kitchen-link]"),
      ).toEqual([]);
    },
  );
});

describe("the published texts of the notice's words", () => {
  const PUBLISHED = "PUBLISHED-SUBJECT";

  function publishedSubject(locale: Locale, marker: string): unknown {
    return {
      [locale]: {
        "leadNotice.subject": {
          text: `${marker} {reference}`,
          base: filesText(locale, "leadNotice", "subject"),
        },
      },
    };
  }

  it("reads the default language's texts of the organization's own store, and neither the other language's nor another organization's", async () => {
    await startProcess();
    probeSettingsStore(ACME.id, () =>
      Promise.resolve(settingsOf(["ro", "ru"], "ru")),
    );
    probeSettingsStore(BETA.id, () =>
      Promise.resolve(settingsOf(["ro", "ru"], "ro")),
    );
    world.published.set(ACME.id, {
      ...(publishedSubject("ru", `${PUBLISHED}-ACME-RU`) as object),
      ...(publishedSubject("ro", `${PUBLISHED}-ACME-RO`) as object),
    });
    world.published.set(
      BETA.id,
      publishedSubject("ru", `${PUBLISHED}-BETA-RU`),
    );
    world.published.set(
      LEMNARIA_ORGANIZATION_ID,
      publishedSubject("ro", `${PUBLISHED}-LEMNARIA-RO`),
    );

    expect(
      (
        await post(
          callbackBodyOf({ clientRequestId: nextRequestId() }),
          ACME_HOST,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await post(
          callbackBodyOf({ clientRequestId: nextRequestId() }),
          BETA_HOST,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await post(
          callbackBodyOf({ clientRequestId: nextRequestId() }),
          UNMAPPED_HOST,
        )
      ).status,
    ).toBe(200);

    const [acme, beta, lemnaria] = wireOf();
    expect(acme?.subject.startsWith(`${PUBLISHED}-ACME-RU `)).toBe(true);
    expect(acme?.subject).not.toContain("ACME-RO");
    // Beta writes in Romanian and published only a Russian text: its notice is the files' Romanian.
    expect(beta?.subject).not.toContain(PUBLISHED);
    expect(
      beta?.subject.startsWith(
        filesText("ro", "leadNotice", "subject").split("{reference}")[0] ?? "",
      ),
    ).toBe(true);
    expect(lemnaria?.subject.startsWith(`${PUBLISHED}-LEMNARIA-RO `)).toBe(
      true,
    );
    expect(JSON.stringify(wireOf())).not.toContain("BETA-RU");
    expect(JSON.stringify([acme, lemnaria])).not.toContain("ACME-RO");
  });
});
