import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  OrganizationSettingsStoreError,
  FakeContactSubmissionTables,
  type OrganizationId,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeMailSender } from "@/lib/server/mail/fake-mail-sender";

import {
  bodyOf,
  callbackBodyOf,
} from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  ACME_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
} from "../../../support/organization-settings-world";
import { serveRequestsFrom } from "../../../support/request-world";

/**
 * A contact request's body language: refused, exactly as an unsupported language is, when the organization
 * does not offer it, and never refused for it when the organization's settings cannot be read.
 */
const ACME_REQUEST_ID = "req_acme00000000001";
const LEMNARIA_REFERENCE = "LM-BBBBBBBB";
const ACME_REFERENCE = "LM-AAAAAAAA";
const REVISION = "1";

const world = vi.hoisted(() => ({
  storeOf: undefined as unknown as (organization: OrganizationId) => unknown,
  sender: undefined as unknown,
  askedFor: [] as OrganizationId[],
}));

vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: (organization: OrganizationId) => {
    world.askedFor.push(organization);
    return world.storeOf(organization);
  },
}));
vi.mock("@/lib/server/contact/sent-mark-store-instance", () =>
  import("../../../support/sent-mark-store-fake").then((fake) =>
    fake.fakeSentMarkStoreModule(),
  ),
);
vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => ({ kind: "sender", sender: world.sender }),
}));
vi.mock("@/lib/server/load-owned-design", () => ({
  loadOwnedDesign: () =>
    Promise.resolve({
      kind: "found",
      design: KITCHEN_L_DESIGN,
      revision: REVISION,
    }),
}));

const { POST } = await import(
  "../../../../src/app/api/contact-submissions/route"
);

let lemnaria: FakeContactSubmissionStore;
let acme: FakeContactSubmissionStore;
let sender: ReturnType<typeof createFakeMailSender>;

beforeEach(() => {
  const tables = new FakeContactSubmissionTables();
  lemnaria = new FakeContactSubmissionStore(
    LEMNARIA_ORGANIZATION_ID,
    { proposeReference: () => LEMNARIA_REFERENCE },
    tables,
  );
  acme = new FakeContactSubmissionStore(
    ACME.id,
    { proposeReference: () => ACME_REFERENCE },
    tables,
  );
  sender = createFakeMailSender();
  world.storeOf = (organization) =>
    organization === ACME.id ? acme : lemnaria;
  world.sender = sender;
  world.askedFor = [];
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function post(body: string, host?: string): Promise<Response> {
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

async function jsonOf(answer: Response): Promise<Record<string, unknown>> {
  return (await answer.json()) as Record<string, unknown>;
}

const ONLY_RUSSIAN = {
  ...LEMNARIA_SETTINGS,
  locales: ["ru"],
  defaultLocale: "ru",
};

beforeEach(() => {
  serveRequestsFrom(ACME_HOST);
});

describe("a body language the organization offers", () => {
  it("is stored and answered with the reference", async () => {
    seedSettings(ACME.id, ONLY_RUSSIAN);

    const answer = await post(
      callbackBodyOf({ clientRequestId: ACME_REQUEST_ID, locale: "ru" }),
      ACME_HOST,
    );

    expect(await jsonOf(answer)).toEqual({
      status: "sent",
      reference: ACME_REFERENCE,
    });
    expect(acme.heldSubmissions()).toHaveLength(1);
  });
});

describe("a body language the platform serves and the organization dropped", () => {
  it.each([
    ["a callback request", callbackBodyOf],
    ["a design's request", bodyOf],
  ])(
    "is refused as an unsupported language is, and stores nothing: %s",
    async (_name, bodyWith) => {
      const unsupported = await post(
        bodyWith({ clientRequestId: ACME_REQUEST_ID, locale: "xx" }),
        ACME_HOST,
      );
      seedSettings(ACME.id, ONLY_RUSSIAN);

      const dropped = await post(
        bodyWith({ clientRequestId: ACME_REQUEST_ID, locale: "ro" }),
        ACME_HOST,
      );

      const unsupportedBody = await jsonOf(unsupported);
      const droppedBody = await jsonOf(dropped);

      expect(unsupported.status).toBe(400);
      expect(unsupportedBody).toEqual({
        code: "CONTACT_INVALID",
        error: "The request is not valid.",
        issues: [{ field: "locale", code: "UNKNOWN_LOCALE" }],
      });
      expect(dropped.status).toBe(unsupported.status);
      expect(droppedBody).toEqual(unsupportedBody);
      expect([...dropped.headers]).toEqual([...unsupported.headers]);
      expect(acme.heldSubmissions()).toHaveLength(0);
      expect(sender.sent).toEqual([]);
    },
  );
});

describe("settings that cannot be read", () => {
  it.each([
    ["an organization with no settings row", () => undefined],
    [
      "a store that fails",
      () =>
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        ),
    ],
  ])(
    "answer 503 CONTACT_UNAVAILABLE whatever the body's language, with nothing stored and nothing sent: %s",
    async (_name, plant) => {
      plant();

      const answer = await post(
        callbackBodyOf({ clientRequestId: ACME_REQUEST_ID, locale: "ro" }),
        ACME_HOST,
      );

      expect(answer.status).toBe(503);
      expect(await jsonOf(answer)).toMatchObject({
        code: "CONTACT_UNAVAILABLE",
      });
      expect(acme.heldSubmissions()).toHaveLength(0);
      expect(sender.sent).toEqual([]);
    },
  );
});

describe("settings that answer after the language reader gave up and before the identity did", () => {
  const LANGUAGE_READER_WAITS_MS = 1_000;
  const IDENTITY_READ_WAITS_MS = 5_000;
  const ANSWERS_AT_MS = 2_000;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("refuse a language the organization does not offer, as a read in time would: the identity's own languages judge the body", async () => {
    expect(LANGUAGE_READER_WAITS_MS).toBeLessThan(ANSWERS_AT_MS);
    expect(ANSWERS_AT_MS).toBeLessThan(IDENTITY_READ_WAITS_MS);
    probeSettingsStore(
      ACME.id,
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve(ONLY_RUSSIAN);
          }, ANSWERS_AT_MS);
        }),
    );

    const pending = post(
      callbackBodyOf({ clientRequestId: ACME_REQUEST_ID, locale: "ro" }),
      ACME_HOST,
    );
    await vi.advanceTimersByTimeAsync(ANSWERS_AT_MS);
    const answer = await pending;

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toMatchObject({
      issues: [{ field: "locale", code: "UNKNOWN_LOCALE" }],
    });
    expect(acme.heldSubmissions()).toHaveLength(0);
    expect(sender.sent).toEqual([]);
  });

  it("store and send a language the organization does offer, in the organization's own", async () => {
    probeSettingsStore(
      ACME.id,
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve(ONLY_RUSSIAN);
          }, ANSWERS_AT_MS);
        }),
    );

    const pending = post(
      callbackBodyOf({ clientRequestId: ACME_REQUEST_ID, locale: "ru" }),
      ACME_HOST,
    );
    await vi.advanceTimersByTimeAsync(ANSWERS_AT_MS);
    const answer = await pending;

    expect(answer.status).toBe(200);
    expect(acme.heldSubmissions()).toHaveLength(1);
  });
});
