import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
  FakeOrganizationDirectory,
  FakeSentKitchenViewRepository,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  bodyOf,
  callbackBodyOf,
} from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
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

import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

import { RECORDED_BY_THE_PARENT_COMMIT } from "./qa-m23-w2b-s6-lemnaria-states.recorded";

/**
 * M23 W2b S6, attack 6: Lemnaria's notice in every state of its environment and of its request. Each state was run
 * against the parent of S6 (its six changed modules, from `git show 27d1bc8b~1`, in place of the tree's) and what it did
 * was recorded in `qa-m23-w2b-s6-lemnaria-states.recorded.ts`: the answer, the options the mail library was handed (the
 * text and the html as digests, the share token replaced by a fixed one because it is random), the lines, the rows and the
 * copies. This file runs the same states against the tree and asks for the same. Set `QA_S6_RECORD` to a file name to write
 * the recording instead of comparing, which only the parent's modules should do.
 */
let POST: typeof import("../../../../src/app/api/contact-submissions/route").POST;
let requestCounter = 0;
let lines: unknown[][];

function directory(): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [
      { ...LEMNARIA, displayName: "Lemnaria" },
      { ...ACME, displayName: "Acme Kuhni" },
    ],
    domains: [
      { host: "shop.acme.example", organizationId: ACME.id, isCanonical: true },
    ],
  });
}

function nextRequestId(): string {
  requestCounter += 1;
  return `req_s6${String(requestCounter).padStart(14, "0")}`;
}

function post(body: string, host: string): Promise<Response> {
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
      },
    }),
  );
}

async function startProcess(): Promise<void> {
  vi.resetModules();
  ({ POST } = await import(
    "../../../../src/app/api/contact-submissions/route"
  ));
  const tables = new FakeContactSubmissionTables();
  let sequence = 0;
  world.stores.set(
    LEMNARIA_ORGANIZATION_ID,
    new FakeContactSubmissionStore(
      LEMNARIA_ORGANIZATION_ID,
      {
        proposeReference: () => {
          sequence += 1;
          return `LM-L${String(sequence).padStart(7, "0")}`;
        },
      },
      tables,
    ),
  );
  world.views.set(
    LEMNARIA_ORGANIZATION_ID,
    new FakeSentKitchenViewRepository(LEMNARIA_ORGANIZATION_ID),
  );
  world.wire.length = 0;
  world.failSends = 0;
  resetSettingsWorld();
  resetRequestWorld();
  stubHostSourceAsHost();
  worldState().headers = new Headers();
  freshPlatformCeilingStore();
  useOrganizationDirectory(directory());
  lines = [];
  vi.spyOn(console, "warn").mockImplementation((...line: unknown[]) => {
    lines.push(line);
  });
  vi.spyOn(console, "error").mockImplementation((...line: unknown[]) => {
    lines.push(line);
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-20T05:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.resetModules();
});

type Variables = Readonly<Record<string, string | undefined>>;

interface State {
  readonly name: string;
  readonly variables?: Variables;
  readonly isCallback?: boolean;
  readonly customerLocale?: "ro" | "ru";
  readonly customer?: string;
  readonly failsFirst?: boolean;
  readonly replays?: boolean;
  readonly host?: string;
}

const VALID: Variables = {
  LEMNARIA_E2E_FAKE_MAIL: undefined,
  GOOGLE_EMAIL: "Orders.Desk@Mail.Example.COM",
  GOOGLE_APP_PASSWORD: "ZxQ8vK3pWmRt5Yn2",
  LEAD_NOTIFICATION_ADDRESS: "Shop.Inbox@Bücher.Example",
  LEMNARIA_PUBLIC_ORIGIN: "https://lemnaria.example",
};

function validWith(overrides: Variables): Variables {
  return { ...VALID, ...overrides };
}

const STATES: readonly State[] = [
  { name: "a design, in Romanian" },
  { name: "a design, written in Russian", customerLocale: "ru" },
  { name: "a callback, in Romanian", isCallback: true },
  {
    name: "a callback, written in Russian",
    isCallback: true,
    customerLocale: "ru",
  },
  {
    name: "a design with markup in the customer's name",
    customer: '<b>Ion</b> & "Maria" {brand}',
  },
  {
    name: "a design with a Russian customer's name",
    customer: "Иван Петров",
    customerLocale: "ru",
  },
  {
    name: "a design, no origin",
    variables: validWith({ LEMNARIA_PUBLIC_ORIGIN: undefined }),
  },
  {
    name: "a design, an origin over http",
    variables: validWith({ LEMNARIA_PUBLIC_ORIGIN: "http://lemnaria.example" }),
  },
  {
    name: "a design, an origin with a path",
    variables: validWith({
      LEMNARIA_PUBLIC_ORIGIN: "https://lemnaria.example/shop",
    }),
  },
  {
    name: "a design, an origin in capitals",
    variables: validWith({
      LEMNARIA_PUBLIC_ORIGIN: "https://LEMNARIA.example",
    }),
  },
  {
    name: "a design, no mail account",
    variables: validWith({ GOOGLE_EMAIL: undefined }),
  },
  {
    name: "a design, no inbox",
    variables: validWith({ LEAD_NOTIFICATION_ADDRESS: undefined }),
  },
  {
    name: "a design, the e2e fake",
    variables: {
      LEMNARIA_E2E_FAKE_MAIL: "1",
      GOOGLE_EMAIL: undefined,
      GOOGLE_APP_PASSWORD: undefined,
      LEAD_NOTIFICATION_ADDRESS: undefined,
      LEMNARIA_PUBLIC_ORIGIN: "http://localhost:3000",
    },
  },
  { name: "a design, the first try's library fails", failsFirst: true },
  { name: "a design, tried twice", replays: true },
  {
    name: "a callback, the first try's library fails, tried twice",
    isCallback: true,
    failsFirst: true,
    replays: true,
  },
  {
    name: "a design, from a host the directory does not map",
    host: "unmapped.example",
  },
];

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

const NORMALISED_TOKEN = /\/s\/[0-9A-Za-z]{12}/gu;

async function recordOf(state: State): Promise<unknown> {
  await startProcess();
  for (const [name, value] of Object.entries(state.variables ?? VALID)) {
    vi.stubEnv(name, value);
  }
  probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
    Promise.resolve(LEMNARIA_SETTINGS),
  );
  const requestId = nextRequestId().replace(/\d{14}$/u, "00000000000001");
  const base = {
    clientRequestId: requestId,
    locale: state.customerLocale ?? "ro",
    ...(state.customer === undefined
      ? {}
      : {
          contact: {
            name: state.customer,
            phone: "069 000 111",
            locality: "Fakeville",
            channel: "phone",
            consent: true,
            consentTextVersion: "placeholder",
          },
        }),
  };
  const body = state.isCallback === true ? callbackBodyOf(base) : bodyOf(base);
  const answers: { status: number; body: unknown }[] = [];
  const host = state.host ?? "unmapped.example";
  if (state.failsFirst === true) world.failSends = 1;
  for (
    let attempt = 0;
    attempt < (state.replays === true ? 2 : 1);
    attempt += 1
  ) {
    const answer = await post(body, host);
    answers.push({ status: answer.status, body: await answer.json() });
  }
  const store = world.stores.get(
    LEMNARIA_ORGANIZATION_ID,
  ) as FakeContactSubmissionStore;
  const views = world.views.get(
    LEMNARIA_ORGANIZATION_ID,
  ) as FakeSentKitchenViewRepository;
  return JSON.parse(
    JSON.stringify({
      answers,
      options: (world.wire as Record<string, unknown>[]).map((options) => ({
        keys: Object.keys(options),
        from: options.from,
        to: options.to,
        subject: sha256(String(options.subject)),
        messageId: options.messageId,
        text: sha256(
          String(options.text).replace(NORMALISED_TOKEN, "/s/TOKEN"),
        ),
        html: sha256(
          String(options.html).replace(NORMALISED_TOKEN, "/s/TOKEN"),
        ),
      })),
      lines,
      rows: store.heldSubmissions().length,
      copies: views.heldViews().length,
    }),
  );
}

describe("Lemnaria's notice in every state of its environment and its request", () => {
  it("is recorded", async () => {
    const outFile = process.env.QA_S6_RECORD;
    if (outFile === undefined) return;
    const recorded: Record<string, unknown> = {};
    for (const state of STATES) {
      vi.unstubAllEnvs();
      vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "1");
      recorded[state.name] = await recordOf(state);
    }
    writeFileSync(outFile, JSON.stringify(recorded, null, 2));
  });

  it.each(STATES.map((state) => [state.name, state] as const))(
    "does in %s what the parent of S6 did: the same answers, options, lines, rows and copies",
    async (name, state) => {
      if (process.env.QA_S6_RECORD !== undefined) return;
      vi.stubEnv("LEMNARIA_TRANSLATIONS_FILES_ONLY", "1");
      const recorded = RECORDED_BY_THE_PARENT_COMMIT[name];
      expect(recorded, `a recording for ${name}`).toBeDefined();

      expect(await recordOf(state)).toEqual(recorded);
    },
  );
});
