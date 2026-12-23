import {
  KITCHEN_L_DESIGN,
  SAMPLE_PRICE_BOOK,
  type Design,
} from "@lemnaria/configurator-domain";
import {
  FakeAccountKitchenStore,
  FakeAccountStore,
  FakeContactSubmissionStore,
  FakeSentKitchenViewRepository,
  FakeSentMarkStore,
  type ContactSubmissionStore,
  type SentKitchenViewRepository,
  type SentMarkStore,
} from "@lemnaria/persistence";
import { vi } from "vitest";

import type { CurrentSession } from "@/lib/server/account/current-session";
import type { ProfileFillStore } from "@/lib/server/contact/fill-profile-from-request";
import { makeContactJudge } from "@/lib/server/contact/judge-contact-request";
import {
  submitContact,
  type ContactBody,
  type SubmitContactPorts,
} from "@/lib/server/contact/submit-contact";
import { readDigester } from "@/lib/server/digest/digest-secret";
import {
  createFakeMailSender,
  type FakeMailSender,
} from "@/lib/server/mail/fake-mail-sender";
import type { MailOutcome } from "@/lib/server/mail/mail-sender";
import type { PublicOriginOutcome } from "@/lib/server/public-origin";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import { ro } from "../../../support/romanian-content";
import { NOTHING_DISABLED } from "../../../support/availability";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

export const FAKE_SECRET =
  "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";
export const DESIGN_ID = "abcdefghijklmnopqrstu";
export const REQUEST_ID = "req_0123456789abcdef";
export const VISITOR_HASH = "ab".repeat(32);
export const NAME_MARKER = "Zorba Fakeperson";
export const EMAIL_MARKER = "Zorba.Fake@Example.invalid";
export const PLACEHOLDER_REFERENCE = "LM-00000000";
export const PUBLIC_ORIGIN = "https://lemnaria.example";
export const CONFIGURED_ORIGIN: PublicOriginOutcome = {
  status: "configured",
  origin: PUBLIC_ORIGIN,
};
const NOON = new Date("2026-07-15T12:20:00Z");

export const ENVIRONMENT = {
  DIGEST_SECRET: FAKE_SECRET,
  [CLIENT_NETWORK_SOURCE_VARIABLE]: "vercel",
};

/** A request the form could send: a design at its revision, or a callback when `design` is `null`. */
export function bodyOf(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify(requestOf(overrides));
}

export function requestOf(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const base = {
    contact: {
      name: NAME_MARKER,
      phone: "069 000 111",
      locality: "Fakeville",
      channel: "phone",
      consent: true,
      consentTextVersion: "placeholder",
    },
    design: { id: DESIGN_ID, revision: "1" },
    clientRequestId: REQUEST_ID,
    locale: "ro",
    honeypot: "",
    elapsedMs: 12_000,
  };
  const merged: Record<string, unknown> = { ...base, ...overrides };
  if (overrides.intent !== undefined) delete merged.design;
  return merged;
}

/** The address of the account the fill tests sign in. */
export const SUBMITTER_EMAIL = "submitter@example.invalid";

/** A request as a signed-in form sends it, naming the account its profile line showed. */
export function bodyNamingTheSubmitter(
  overrides: Record<string, unknown> = {},
): string {
  return bodyOf({ profileAccountEmail: SUBMITTER_EMAIL, ...overrides });
}

export function callbackBodyNamingTheSubmitter(
  overrides: Record<string, unknown> = {},
): string {
  return callbackBodyOf({ profileAccountEmail: SUBMITTER_EMAIL, ...overrides });
}

export function callbackBodyOf(
  overrides: Record<string, unknown> = {},
): string {
  return bodyOf({ intent: "callback", ...overrides });
}

const ANONYMOUS_SESSION: CurrentSession = { kind: "anonymous" };

/** The session of a visitor with no cookie: the reader every harness request has unless a test says otherwise. */
export function readAnonymousSession(): Promise<CurrentSession> {
  return Promise.resolve(ANONYMOUS_SESSION);
}

export interface Harness {
  readonly ports: SubmitContactPorts;
  /** The accounts the profile fill reaches: a test seeds the submitter's account here and reads its profile back. */
  readonly accounts: FakeAccountStore;
  readonly store: FakeContactSubmissionStore;
  readonly sender: FakeMailSender;
  /** The frozen copies' fake, which takes a view only for a request the store holds, as the table's reference does. */
  readonly views: FakeSentKitchenViewRepository;
  /** The kitchens the sent mark reaches: a test seeds the design's row here and reads `sentAt` back. */
  readonly kitchens: FakeAccountKitchenStore;
  /** Every port call, in order: judge asks, lookups, loads, records, view records, sends, marks. */
  readonly calls: string[];
  readonly recorded: ReturnType<typeof spyOnCounters>;
  submit(body?: string, visitorHash?: string): ReturnType<typeof submitContact>;
}

export interface HarnessOptions {
  readonly design?: Design;
  readonly outcomes?: readonly MailOutcome[];
  readonly environment?: Record<string, string | undefined>;
  readonly headers?: Headers;
  readonly store?: (
    inner: FakeContactSubmissionStore,
  ) => ContactSubmissionStore;
  readonly loadOwned?: SubmitContactPorts["loadOwned"];
  readonly createSender?: SubmitContactPorts["createSender"];
  readonly digester?: SubmitContactPorts["digester"];
  readonly noticeContent?: SubmitContactPorts["noticeContent"];
  readonly noticeLocale?: SubmitContactPorts["noticeLocale"];
  readonly mintsKitchenLink?: SubmitContactPorts["mintsKitchenLink"];
  readonly book?: SubmitContactPorts["book"];
  /** The id of the version the book was read as; by default the book's own `version`, so a test that changes the book
   *  changes what is digested. */
  readonly bookVersionId?: SubmitContactPorts["bookVersionId"];
  /** What is switched off when the book was read; by default nothing. */
  readonly availability?: SubmitContactPorts["availability"];
  readonly readPublicOrigin?: SubmitContactPorts["readPublicOrigin"];
  readonly views?: (
    inner: FakeSentKitchenViewRepository,
  ) => SentKitchenViewRepository;
  /** The sent mark's port, made of the kitchens it marks and the harness's call log. Absent, the persistence package's
   *  own fake, which logs nothing. */
  readonly sentMarks?: (
    kitchens: FakeAccountKitchenStore,
    calls: string[],
  ) => SentMarkStore;
  /** The profile fill's port, made of the accounts it fills and the harness's call log. Absent, the persistence
   *  package's own fake, which logs nothing, so a test that never fills sees the call log it always saw. */
  readonly profiles?: (
    accounts: FakeAccountStore,
    calls: string[],
  ) => ProfileFillStore;
  /** The session of the request; by default a visitor's. */
  readonly readSession?: () => Promise<CurrentSession>;
}

/** Every port the orchestration is handed, made of fakes: the persistence package's fake store and frozen views, the
 *  mail's fake sender, the limiter with the setup's fake counters, an owned load that answers a design, and a
 *  configured origin. Nothing reaches a network. */
export function aHarness(options: HarnessOptions = {}): Harness {
  const calls: string[] = [];
  const innerStore = new FakeContactSubmissionStore(LEMNARIA_ORGANIZATION_ID);
  const innerViews = new FakeSentKitchenViewRepository(
    LEMNARIA_ORGANIZATION_ID,
    {
      isRequestStored: (clientRequestId) =>
        innerStore
          .heldSubmissions()
          .some((held) => held.submission.clientRequestId === clientRequestId),
    },
  );
  const sender = createFakeMailSender(options.outcomes);
  const environment = options.environment ?? ENVIRONMENT;
  const headers =
    options.headers ?? new Headers({ "x-forwarded-for": "192.0.2.77" });
  const store = (options.store ?? ((inner) => inner))(innerStore);
  const views = (options.views ?? ((inner) => inner))(innerViews);
  const kitchens = new FakeAccountKitchenStore(LEMNARIA_ORGANIZATION_ID);
  const accounts = new FakeAccountStore(LEMNARIA_ORGANIZATION_ID);
  const readSession = options.readSession ?? readAnonymousSession;
  const ports: SubmitContactPorts = {
    store: loggedStore(store, calls),
    sentMarks:
      options.sentMarks?.(kitchens, calls) ??
      new FakeSentMarkStore(LEMNARIA_ORGANIZATION_ID, kitchens),
    profiles: options.profiles?.(accounts, calls) ?? accounts,
    createSender:
      options.createSender ??
      (() => ({ kind: "sender", sender: loggedSender(sender, calls) })),
    book: options.book ?? SAMPLE_PRICE_BOOK,
    bookVersionId:
      options.bookVersionId ?? (options.book ?? SAMPLE_PRICE_BOOK).version,
    availability: options.availability ?? NOTHING_DISABLED,
    digester: options.digester ?? readDigester(environment),
    noticeContent: options.noticeContent ?? ro,
    noticeLocale: options.noticeLocale ?? "ro",
    mintsKitchenLink: options.mintsKitchenLink ?? true,
    servedLocales: ["ro", "ru"],
    loadOwned:
      options.loadOwned ??
      (() => {
        calls.push("load");
        return Promise.resolve({
          kind: "found",
          design: options.design ?? KITCHEN_L_DESIGN,
          revision: "1",
        });
      }),
    makeJudge: (instant) =>
      loggedJudge(
        makeContactJudge({
          organization: LEMNARIA_ORGANIZATION_ID,
          environment,
          headers,
          instant,
        }),
        calls,
      ),
    now: () => NOON,
    readPublicOrigin: options.readPublicOrigin ?? (() => CONFIGURED_ORIGIN),
    sentKitchenViews: loggedViews(views, calls),
  };
  return {
    ports,
    store: innerStore,
    sender,
    views: innerViews,
    kitchens,
    accounts,
    calls,
    recorded: spyOnCounters(),
    submit: (body = bodyOf(), visitorHash) =>
      submitContact(
        {
          organization: LEMNARIA_ORGANIZATION_ID,
          text: body,
          visitorHash,
          readSession,
        } satisfies ContactBody,
        ports,
      ),
  };
}

function spyOnCounters() {
  return vi.spyOn(getRateLimitStore(LEMNARIA_ORGANIZATION_ID), "recordHits");
}

function loggedStore(
  store: ContactSubmissionStore,
  calls: string[],
): ContactSubmissionStore {
  return {
    lookUp: (request) => {
      calls.push("lookUp");
      return store.lookUp(request);
    },
    record: (submission) => {
      calls.push("record");
      return store.record(submission);
    },
    markNotified: (id) => {
      calls.push("mark");
      return store.markNotified(id);
    },
  };
}

function loggedViews(
  views: SentKitchenViewRepository,
  calls: string[],
): SentKitchenViewRepository {
  return {
    record: (view) => {
      calls.push("record-view");
      return views.record(view);
    },
    load: (tokenHash) => views.load(tokenHash),
  };
}

function loggedSender(sender: FakeMailSender, calls: string[]) {
  return {
    send: (message: Parameters<FakeMailSender["send"]>[0]) => {
      calls.push("send");
      return sender.send(message);
    },
  };
}

function loggedJudge(
  judge: ReturnType<typeof makeContactJudge>,
  calls: string[],
): ReturnType<typeof makeContactJudge> {
  return {
    everyRequest: () => {
      calls.push("judge:every");
      return judge.everyRequest();
    },
    triesOfStoredRequest: (id) => {
      calls.push("judge:tries");
      return judge.triesOfStoredRequest(id);
    },
    newRequest: (subjects) => {
      calls.push("judge:new");
      return judge.newRequest(subjects);
    },
  };
}

export async function wireOf(answer: Response): Promise<string> {
  return JSON.stringify([
    answer.status,
    [...answer.headers],
    await answer.clone().text(),
  ]);
}
