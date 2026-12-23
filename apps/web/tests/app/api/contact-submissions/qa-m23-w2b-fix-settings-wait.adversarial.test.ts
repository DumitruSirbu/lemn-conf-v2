import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
  FakeOrganizationDirectory,
  FakeSentKitchenViewRepository,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { bodyOf } from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  BETA,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import {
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
 * M23 W2b, the fix to the contact's offered languages: they come from the resolved identity, so the answer to a request
 * does not depend on whether the settings answered inside the presentation's 1,000 ms or the identity's 5,000 ms. The
 * route runs through the real Gmail adapter with only the SMTP transport faked; the clock is faked, and the settings
 * answer after the delay the case names.
 */
const DEPLOYMENT_INBOX = "inbox-sentinel@inbox-sentinel.example";
const DEPLOYMENT_ORIGIN = "https://origin-sentinel.example";
const ACME_HOST = "shop.acme.example";
const BETA_HOST = "shop.beta.example";
type Locale = "ro" | "ru";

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

const DELAYS_MS = [0, 999, 1_001, 4_999, 5_001] as const;
const FAST_DELAYS_MS = [999, 1_001, 4_999] as const;
const ACME_STORE = () =>
  world.stores.get(ACME.id) as FakeContactSubmissionStore;
const ACME_VIEWS = () =>
  world.views.get(ACME.id) as FakeSentKitchenViewRepository;

function settingsAnsweringAfter(
  ms: number,
  settings: OrganizationSettings,
): void {
  resetSettingsWorld();
  probeSettingsStore(ACME.id, () =>
    ms === 0
      ? Promise.resolve(settings)
      : new Promise((resolve) => {
          setTimeout(() => {
            resolve(settings);
          }, ms);
        }),
  );
}

async function untilSettled<Answer>(pending: Promise<Answer>): Promise<Answer> {
  const progress = { isSettled: false };
  const watched = pending.finally(() => {
    progress.isSettled = true;
  });
  for (let laps = 0; laps < 2_000 && !progress.isSettled; laps += 1) {
    await vi.advanceTimersToNextTimerAsync();
  }
  return watched;
}

interface Seen {
  readonly status: number;
  readonly body: unknown;
  readonly noticesSent: number;
  readonly rowsStored: number;
  readonly noticeLang: string | undefined;
}

async function postAfter(
  body: string,
  settings: OrganizationSettings,
  delayMs: number,
): Promise<Seen> {
  settingsAnsweringAfter(delayMs, settings);
  const sentBefore = wireOf().length;
  const answer = await untilSettled(post(body, ACME_HOST));
  const notice = wireOf()[sentBefore];
  return {
    status: answer.status,
    body: await answer.json().catch(() => undefined),
    noticesSent: wireOf().length - sentBefore,
    rowsStored: ACME_STORE().heldSubmissions().length,
    noticeLang: /<html lang="([a-z]+)"/u.exec(notice?.html ?? "")?.[1],
  };
}

describe("the offered languages whether the settings answer before or after the presentation's wait", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const OFFERS_ONLY_RU = settingsOf(["ru"], "ru");

  it.each(FAST_DELAYS_MS)(
    "answers a customer in an offered language as it does at no delay, in the organization's language, with settings after %i ms",
    async (delayMs) => {
      await startProcess();
      const baseline = await postAfter(
        bodyOf({ clientRequestId: nextRequestId(), locale: "ru" }),
        OFFERS_ONLY_RU,
        0,
      );
      await startProcess();

      const seen = await postAfter(
        bodyOf({ clientRequestId: nextRequestId(), locale: "ru" }),
        OFFERS_ONLY_RU,
        delayMs,
      );

      expect(baseline).toMatchObject({
        status: 200,
        noticesSent: 1,
        noticeLang: "ru",
      });
      expect(seen).toEqual({ ...baseline, body: seen.body });
    },
  );

  it.each(FAST_DELAYS_MS)(
    "refuses a customer in a language the organization does not offer, before any row, with settings after %i ms",
    async (delayMs) => {
      await startProcess();
      const baseline = await postAfter(
        bodyOf({ clientRequestId: nextRequestId(), locale: "ro" }),
        OFFERS_ONLY_RU,
        0,
      );
      await startProcess();

      const seen = await postAfter(
        bodyOf({ clientRequestId: nextRequestId(), locale: "ro" }),
        OFFERS_ONLY_RU,
        delayMs,
      );

      expect(baseline.status).toBeGreaterThanOrEqual(400);
      expect(baseline).toMatchObject({ noticesSent: 0, rowsStored: 0 });
      expect(seen).toEqual(baseline);
      expect(ACME_VIEWS().heldViews()).toHaveLength(0);
    },
  );

  it.each(["ro", "ru"] as const)(
    "answers 503 before any row for a customer writing in %s when the settings answer after 5,001 ms",
    async (customerLocale) => {
      await startProcess();

      const seen = await postAfter(
        bodyOf({ clientRequestId: nextRequestId(), locale: customerLocale }),
        OFFERS_ONLY_RU,
        5_001,
      );

      expect(seen).toMatchObject({
        status: 503,
        noticesSent: 0,
        rowsStored: 0,
      });
      expect(ACME_VIEWS().heldViews()).toHaveLength(0);
    },
  );

  it.each(DELAYS_MS)(
    "answers the replay of a failed first try as the first would have been, one row and one notice, with settings after %i ms each time",
    async (delayMs) => {
      await startProcess();
      const requestId = nextRequestId();
      const body = bodyOf({ clientRequestId: requestId, locale: "ru" });
      world.failSends = 1;

      const first = await postAfter(body, OFFERS_ONLY_RU, delayMs);
      const replay = await postAfter(body, OFFERS_ONLY_RU, delayMs);

      if (delayMs > 5_000) {
        // A settings read that lands late fills the reading's cache for the next request, so the replay may be answered.
        expect(first).toMatchObject({ status: 503, rowsStored: 0 });
        expect(replay.rowsStored).toBeLessThanOrEqual(1);
        expect(first.noticesSent + replay.noticesSent).toBeLessThanOrEqual(1);
        return;
      }
      expect(first.status).toBe(502);
      expect(first.rowsStored).toBe(1);
      expect(replay).toMatchObject({
        status: 200,
        noticesSent: 1,
        rowsStored: 1,
        noticeLang: "ru",
      });
    },
  );

  it.each(DELAYS_MS)(
    "replays a first try that succeeded as sent once and nothing more, with settings after %i ms",
    async (delayMs) => {
      await startProcess();
      const body = bodyOf({ clientRequestId: nextRequestId(), locale: "ru" });

      const first = await postAfter(body, OFFERS_ONLY_RU, 0);
      const replay = await postAfter(body, OFFERS_ONLY_RU, delayMs);

      expect(first.status).toBe(200);
      expect(wireOf()).toHaveLength(1);
      expect(replay.rowsStored).toBe(1);
      if (delayMs > 5_000) {
        expect(replay.status).toBe(503);
      } else {
        expect(replay.status).toBe(200);
        expect(replay.noticesSent).toBe(0);
      }
    },
  );

  it.each(DELAYS_MS)(
    "keeps the notice in the default language when the customer writes in the other offered one, with settings after %i ms",
    async (delayMs) => {
      await startProcess();
      const settings = settingsOf(["ro", "ru"], "ru");

      const seen = await postAfter(
        bodyOf({ clientRequestId: nextRequestId(), locale: "ro" }),
        settings,
        delayMs,
      );

      if (delayMs > 5_000) {
        expect(seen).toMatchObject({
          status: 503,
          noticesSent: 0,
          rowsStored: 0,
        });
      } else {
        expect(seen).toMatchObject({
          status: 200,
          noticesSent: 1,
          noticeLang: "ru",
        });
      }
    },
  );
});

describe("a name that cannot stand as a sender's, with the settings answering at each moment", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const REFUSED_NAME = settingsOf(["ru"], "ru");
  const refusedDirectory = () => directory("Acme\u202Eevil");

  it.each(DELAYS_MS)(
    "stores one row at most, sends nothing and writes no copy, whoever writes, with settings after %i ms",
    async (delayMs) => {
      for (const customerLocale of ["ru", "ro"] as const) {
        await startProcess();
        useOrganizationDirectory(refusedDirectory());

        const seen = await postAfter(
          bodyOf({ clientRequestId: nextRequestId(), locale: customerLocale }),
          REFUSED_NAME,
          delayMs,
        );

        expect(seen.noticesSent).toBe(0);
        expect(wireOf()).toHaveLength(0);
        expect(ACME_VIEWS().heldViews()).toHaveLength(0);
        expect(seen.rowsStored).toBeLessThanOrEqual(1);
      }
    },
  );

  it("refuses, before any row, a language the organization does not offer, under a refused name, with settings after 999 ms", async () => {
    await startProcess();
    useOrganizationDirectory(refusedDirectory());

    const seen = await postAfter(
      bodyOf({ clientRequestId: nextRequestId(), locale: "ro" }),
      REFUSED_NAME,
      999,
    );

    expect(seen.status).toBeGreaterThanOrEqual(400);
    expect(seen).toMatchObject({ rowsStored: 0, noticesSent: 0 });
  });

  it("stores the request of a customer in an offered language under a refused name, with settings after 1,001 ms", async () => {
    await startProcess();
    useOrganizationDirectory(refusedDirectory());

    const seen = await postAfter(
      bodyOf({ clientRequestId: nextRequestId(), locale: "ru" }),
      REFUSED_NAME,
      1_001,
    );

    expect(seen).toMatchObject({ status: 502, rowsStored: 1, noticesSent: 0 });
  });

  // A refused identity carries no offered languages, so a request judged between the presentation's 1,000 ms and the
  // identity's 5,000 ms is judged against the platform's. Accepted: nothing is mailed for a refused name in any language,
  // and the one row is the customer's own message. For a resolved identity the wait never changes the judgement.
  it.each([
    { delayMs: 0, rowsStored: 0 },
    { delayMs: 999, rowsStored: 0 },
    { delayMs: 1_001, rowsStored: 1 },
    { delayMs: 4_999, rowsStored: 1 },
  ])(
    "judges a language the organization does not offer, under a refused name, by the platform's once settings take over 1,000 ms ($delayMs ms: $rowsStored rows), and mails nothing",
    async ({ delayMs, rowsStored }) => {
      await startProcess();
      useOrganizationDirectory(refusedDirectory());

      const seen = await postAfter(
        bodyOf({ clientRequestId: nextRequestId(), locale: "ro" }),
        REFUSED_NAME,
        delayMs,
      );

      expect(seen).toMatchObject({ rowsStored, noticesSent: 0 });
    },
  );
});

describe("a body that is not well formed", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const MALFORMED: readonly [string, string][] = [
    ["not json", "{not json"],
    ["an empty object", "{}"],
    ["an array", "[]"],
    ["null", "null"],
    ["a locale that no one serves", bodyOf({ locale: "xx" })],
    ["a locale of the wrong type", bodyOf({ locale: 7 })],
    ["no request id", bodyOf({ clientRequestId: undefined })],
    ["a contact that is a string", bodyOf({ contact: "x" })],
  ];

  it.each(MALFORMED)(
    "is refused without reading the organization's settings: %s",
    async (_name, body) => {
      await startProcess();
      const reads = probeSettingsStore(ACME.id, () =>
        Promise.reject(new Error("must not be read")),
      );

      const answer = await untilSettled(post(body, ACME_HOST));

      expect(answer.status).toBeGreaterThanOrEqual(400);
      expect(answer.status).toBeLessThan(500);
      expect(reads.reads()).toBe(0);
      expect(wireOf()).toHaveLength(0);
      expect(ACME_STORE().heldSubmissions()).toHaveLength(0);
    },
  );
});
