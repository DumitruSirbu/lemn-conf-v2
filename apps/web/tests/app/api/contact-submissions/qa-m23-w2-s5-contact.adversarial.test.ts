import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
  OrganizationSettingsStoreError,
  type OrganizationId,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeMailSender } from "@/lib/server/mail/fake-mail-sender";
import { parseContactRequest } from "@/lib/server/contact/parse-contact-request";
import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import {
  bodyOf,
  callbackBodyOf,
  requestOf,
} from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  replaceSettingsStore,
  resetSettingsWorld,
} from "../../../support/organization-settings-world";
import { serveRequestsFrom } from "../../../support/request-world";

const world = vi.hoisted(() => ({
  storeOf: undefined as unknown as (organization: OrganizationId) => unknown,
  sender: undefined as unknown,
  priceReads: 0,
}));

vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: (organization: OrganizationId) =>
    world.storeOf(organization),
}));
vi.mock("@/lib/server/contact/sent-mark-store-instance", () =>
  import("../../../support/sent-mark-store-fake").then((fake) =>
    fake.fakeSentMarkStoreModule(),
  ),
);
vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => ({ kind: "sender", sender: world.sender }),
}));
vi.mock("@/lib/server/active-price-book", async (original) => {
  const real =
    await original<typeof import("@/lib/server/active-price-book")>();
  return {
    ...real,
    readActivePriceBook: () => {
      world.priceReads += 1;
      return real.readActivePriceBook();
    },
  };
});
vi.mock("@/lib/server/load-owned-design", () => ({
  loadOwnedDesign: () =>
    Promise.resolve({
      kind: "found",
      design: KITCHEN_L_DESIGN,
      revision: "1",
    }),
}));

const { POST } = await import(
  "../../../../src/app/api/contact-submissions/route"
);

/**
 * The contact request's body language at the production route. The request is parsed once to learn whether to read the
 * settings and again, with the offered languages, to judge it; these tests hold what a refusal costs and tells, that
 * the two parses cannot disagree, and that a settings fault refuses nothing.
 */
const ONLY_RUSSIAN: OrganizationSettings = {
  ...LEMNARIA_SETTINGS,
  locales: ["ru"],
  defaultLocale: "ru",
};
const ONLY_ROMANIAN: OrganizationSettings = {
  ...LEMNARIA_SETTINGS,
  locales: ["ro"],
  defaultLocale: "ro",
};
const PLATFORM = ["ro", "ru"];
const UNMAPPED_HOST = "unmapped.example";

let stores: Map<OrganizationId, FakeContactSubmissionStore>;
let sender: ReturnType<typeof createFakeMailSender>;
let requestCount = 0;
let referenceCount = 0;

/** A reference that has the table's shape and is not held by another request. */
function nextReference(): string {
  referenceCount += 1;
  return `LM-${String(referenceCount).padStart(8, "B")}`;
}

beforeEach(() => {
  const tables = new FakeContactSubmissionTables();
  stores = new Map();
  for (const organization of [LEMNARIA_ORGANIZATION_ID, ACME.id, BETA.id]) {
    stores.set(
      organization,
      new FakeContactSubmissionStore(
        organization,
        { proposeReference: nextReference },
        tables,
      ),
    );
  }
  sender = createFakeMailSender();
  world.storeOf = (organization) => stores.get(organization);
  world.sender = sender;
  world.priceReads = 0;
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  serveRequestsFrom(UNMAPPED_HOST);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function nextRequestId(): string {
  requestCount += 1;
  return `req_qa${String(requestCount).padStart(14, "0")}`;
}

function post(body: string, host = UNMAPPED_HOST): Promise<Response> {
  return POST(
    new NextRequest("https://lemnaria.test/api/contact-submissions", {
      method: "POST",
      body,
      headers: {
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        "x-forwarded-for": "192.0.2.77",
        host,
      },
    }),
  );
}

interface Observed {
  readonly status: number;
  readonly headers: string;
  readonly body: Record<string, unknown>;
  readonly bucketsCounted: number;
  readonly reads: number;
  readonly priceReads: number;
  readonly held: number;
  readonly mails: number;
}

/** One request to Lemnaria under `settings`, with the cache emptied first, as an unrelated request would find it. */
async function observe(
  body: string,
  settings: OrganizationSettings = ONLY_RUSSIAN,
): Promise<Observed> {
  resetSettingsWorld();
  world.priceReads = 0;
  const store = probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
    Promise.resolve(settings),
  );
  const recorded = vi.spyOn(
    getRateLimitStore(LEMNARIA_ORGANIZATION_ID),
    "recordHits",
  );
  const heldBefore =
    stores.get(LEMNARIA_ORGANIZATION_ID)?.heldSubmissions().length ?? 0;
  const mailsBefore = sender.sent.length;
  const answer = await post(body);
  const bucketsCounted = recorded.mock.calls.reduce(
    (total, [buckets]) => total + buckets.length,
    0,
  );
  recorded.mockRestore();
  return {
    status: answer.status,
    headers: JSON.stringify([...answer.headers].sort()),
    body: (await answer.json()) as Record<string, unknown>,
    bucketsCounted,
    reads: store.reads(),
    priceReads: world.priceReads,
    held:
      (stores.get(LEMNARIA_ORGANIZATION_ID)?.heldSubmissions().length ?? 0) -
      heldBefore,
    mails: sender.sent.length - mailsBefore,
  };
}

const withId = (build: typeof bodyOf, overrides: Record<string, unknown>) =>
  build({ clientRequestId: nextRequestId(), ...overrides });

describe("a design's request in a language the organization dropped", () => {
  it("reads no price, stores nothing, sends no mail and marks nothing, and costs the buckets an unsupported language costs", async () => {
    const unsupported = await observe(withId(bodyOf, { locale: "xx" }));
    const dropped = await observe(withId(bodyOf, { locale: "ro" }));

    expect(dropped.status).toBe(400);
    expect(dropped.priceReads).toBe(0);
    expect(dropped.held).toBe(0);
    expect(dropped.mails).toBe(0);
    expect(dropped.bucketsCounted).toBe(unsupported.bucketsCounted);
    expect(dropped.reads).toBe(1);
    expect(unsupported.reads).toBe(0);
  });

  it("is answered, in status, headers and body, as an unsupported language is, for a design's request and a callback's", async () => {
    for (const build of [bodyOf, callbackBodyOf]) {
      const unsupported = await observe(withId(build, { locale: "xx" }));
      const dropped = await observe(withId(build, { locale: "ro" }));

      expect(dropped.status).toBe(unsupported.status);
      expect(dropped.headers).toBe(unsupported.headers);
      expect(dropped.body).toEqual(unsupported.body);
    }
  });

  it("is read, by an admitted design's request, once for the settings and once for the price", async () => {
    const admitted = await observe(withId(bodyOf, { locale: "ru" }));

    expect(admitted.reads).toBe(1);
    expect(admitted.priceReads).toBe(1);
  });
});

describe("a body wrong in two ways", () => {
  it.each([
    ["a clientRequestId that is too short", { clientRequestId: "short" }],
    [
      "no consent",
      { contact: { ...(requestOf().contact as object), consent: false } },
    ],
  ])(
    "with a dropped language and %s names the other fault and not the language (documented: the settings are not read for it)",
    async (_name, other) => {
      const unsupported = await observe(bodyOf({ ...other, locale: "xx" }));
      const dropped = await observe(bodyOf({ ...other, locale: "ro" }));

      const fieldsOf = (observed: Observed) =>
        (observed.body.issues as { field: string }[]).map(({ field }) => field);
      expect(fieldsOf(unsupported)).toContain("locale");
      expect(fieldsOf(dropped)).not.toContain("locale");
      expect(dropped.reads).toBe(0);
      expect(dropped.bucketsCounted).toBe(unsupported.bucketsCounted);
    },
  );
});

describe("the shapes a language can take, under an organization that dropped Romanian", () => {
  const SHAPES: readonly [string, unknown][] = [
    ["a number", 1],
    ["null", null],
    ["a list", ["ro"]],
    ["an object", { "0": "ro" }],
    ["upper case", "RO"],
    ["a leading space", " ro"],
    ["a trailing line break", "ro\n"],
    ["a NUL after it", "ro\u0000"],
    ["a zero-width space inside", "r\u200bo"],
    ["a region", "ro-MD"],
    ["the empty string", ""],
    ["constructor", "constructor"],
    ["__proto__", "__proto__"],
    ["toString", "toString"],
    ["a very long string", "ro".repeat(1_500)],
  ];

  it.each(SHAPES)(
    "answers %s as it is answered when the settings cannot be read",
    async (_name, locale) => {
      const body = withId(callbackBodyOf, { locale });
      const dropping = await observe(body, ONLY_RUSSIAN);
      replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
        read: () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
      });
      const platform = await post(body);

      expect(dropping.status).toBe(platform.status);
      expect(dropping.body).toEqual(await platform.json());
    },
  );

  it("judges a unicode escape that spells ro by its value, and the last of two language members as the platform does", async () => {
    const escaped = withId(callbackBodyOf, {}).replace(
      '"locale":"ro"',
      '"locale":"r\\u006f"',
    );
    const lastWins = withId(callbackBodyOf, {}).replace(
      '"locale":"ro"',
      '"locale":"ru","locale":"ro"',
    );
    const lastOffered = withId(callbackBodyOf, {}).replace(
      '"locale":"ro"',
      '"locale":"ro","locale":"ru"',
    );

    expect((await observe(escaped)).status).toBe(400);
    expect((await observe(lastWins)).status).toBe(400);
    expect((await observe(lastOffered)).status).toBe(200);
  });

  it("refuses a __proto__ member as an unknown field whatever it holds and whatever language the body names, and reads no settings for it", async () => {
    const proto = (inherited: string, own?: string) =>
      withId(callbackBodyOf, {}).replace(
        '"locale":"ro"',
        `${own === undefined ? "" : `"locale":"${own}",`}"__proto__":{"locale":"${inherited}"}`,
      );

    for (const text of [proto("ru"), proto("ro", "ru"), proto("ru", "ro")]) {
      const answer = await observe(text);

      expect(answer.status).toBe(400);
      expect(answer.body.issues).toContainEqual({
        field: "request",
        code: "UNKNOWN_FIELD",
      });
      expect(answer.reads).toBe(0);
    }
    expect(({} as { locale?: string }).locale).toBeUndefined();
  });
});

describe("the two parses of one body", () => {
  const localeMembers = fc.constantFrom(
    "ro",
    "ru",
    "xx",
    "RO",
    "",
    "ro ",
    1,
    null,
    ["ro"],
    { a: 1 },
    "constructor",
  );
  const mutation = fc.constantFrom<(text: string) => string>(
    (text) => text,
    (text) => text.replace(/^\{/, '{"locale":"ro",'),
    (text) => text.replace(/\}$/, ',"locale":"ro"}'),
    (text) => text.replace(/^\{/, '{"__proto__":{"locale":"ro"},'),
    (text) =>
      text.replace(/^\{/, '{"constructor":{"prototype":{"locale":"ro"}},'),
    (text) => `${text} `,
    (text) => ` ${text}`,
    (text) => text.slice(0, -1),
    (text) => `[${text}]`,
    (text) =>
      text.replace('"honeypot":""', `"honeypot":"${"x".repeat(7_000)}"`),
    () => "",
    () => "null",
  );

  it("agree: a body the first parse (every platform language) refuses is refused by the second, whichever languages are offered", () => {
    fc.assert(
      fc.property(
        localeMembers,
        mutation,
        fc.subarray(PLATFORM, { minLength: 1 }),
        (locale, mutate, offered) => {
          const text = mutate(
            JSON.stringify({ ...requestOf(), locale }).replace(/^\{/, "{"),
          );

          const first = parseContactRequest(text, PLATFORM);
          const second = parseContactRequest(text, offered);

          if (first.kind === "refused") expect(second.kind).toBe("refused");
        },
      ),
      { seed: 23_050_501, numRuns: 400 },
    );
  });

  it("differ, for a body the first accepts, by the one language issue and nothing else", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("ro", "ru"),
        fc.subarray(PLATFORM, { minLength: 1 }),
        (locale, offered) => {
          const text = JSON.stringify({ ...requestOf(), locale });

          const second = parseContactRequest(text, offered);

          expect(parseContactRequest(text, PLATFORM).kind).toBe("request");
          if (offered.includes(locale)) expect(second.kind).toBe("request");
          else {
            expect(second).toEqual({
              kind: "refused",
              refusal: {
                code: "CONTACT_INVALID",
                issues: [{ field: "locale", code: "UNKNOWN_LOCALE" }],
              },
            });
          }
        },
      ),
      { seed: 23_050_502, numRuns: 100 },
    );
  });

  it("is the same twice over the same text, whatever the text holds", () => {
    fc.assert(
      fc.property(localeMembers, mutation, (locale, mutate) => {
        const text = mutate(JSON.stringify({ ...requestOf(), locale }));

        expect(parseContactRequest(text, PLATFORM)).toEqual(
          parseContactRequest(text, PLATFORM),
        );
      }),
      { seed: 23_050_503, numRuns: 200 },
    );
  });

  it("is refused by the route's own bound before either parse for a body past 8 KiB, and no settings are read for it", async () => {
    resetSettingsWorld();
    const store = probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
      Promise.resolve(ONLY_RUSSIAN),
    );

    const answer = await post(bodyOf({ honeypot: "x".repeat(9_000) }));

    expect(answer.status).toBeGreaterThanOrEqual(400);
    expect(store.reads()).toBe(0);
  });
});

describe("a settings store that fails, under the contact request", () => {
  const FAILURES: readonly [string, () => void][] = [
    [
      "rejects",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () =>
            Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        });
      },
    ],
    [
      "rejects with a string",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => Promise.reject("not an error" as unknown as Error),
        });
      },
    ],
    [
      "throws before it returns a promise",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => {
            throw new Error("synchronous");
          },
        });
      },
    ],
    [
      "answers null",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => Promise.resolve(null as never),
        });
      },
    ],
    [
      "answers a row that offers nothing",
      () => {
        replaceSettingsStore(LEMNARIA_ORGANIZATION_ID, {
          read: () => Promise.resolve({ ...ONLY_RUSSIAN, locales: [] }),
        });
      },
    ],
  ];

  // M23 W2b D10 reverses what these stood for: the body's language is still judged against the platform's when the
  // settings cannot be read, but the mail's identity cannot be read either, so the request is unavailable before it
  // stores anything and a retry may follow. The page stays open (the contact page's own tests).
  it.each(FAILURES)(
    "answers unavailable and stores nothing when it %s: the mail's identity cannot be read (D10)",
    async (_name, fail) => {
      fail();

      const romanian = await post(withId(callbackBodyOf, { locale: "ro" }));
      const russian = await post(withId(callbackBodyOf, { locale: "ru" }));

      expect([romanian.status, russian.status]).toEqual([503, 503]);
      expect(
        stores.get(LEMNARIA_ORGANIZATION_ID)?.heldSubmissions() ?? [],
      ).toHaveLength(0);
    },
  );

  it("waits the mail's five seconds, not the page's one, when the store never answers, and the request is then unavailable and stores nothing (D5, D10)", async () => {
    resetSettingsWorld();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    probeSettingsStore(
      LEMNARIA_ORGANIZATION_ID,
      () => new Promise(() => undefined),
    );
    const startedAt = Date.now();
    let answer: Response | undefined;
    const pending = post(withId(callbackBodyOf, { locale: "ro" })).then(
      (made) => {
        answer = made;
      },
    );

    await vi.advanceTimersByTimeAsync(4_999);
    expect(answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(2);
    await pending;

    expect(answer?.status).toBe(503);
    expect(Date.now() - startedAt).toBeLessThanOrEqual(5_001);
    expect(
      stores.get(LEMNARIA_ORGANIZATION_ID)?.heldSubmissions() ?? [],
    ).toHaveLength(0);
  });
});

describe("organizations that interleave", () => {
  it("judge each its own offer as requests alternate, and one's store never holds another's request", async () => {
    probeSettingsStore(ACME.id, () => Promise.resolve(ONLY_RUSSIAN));
    probeSettingsStore(BETA.id, () => Promise.resolve(ONLY_ROMANIAN));
    const plan = [
      [ACME_HOST, "ro", 400, ACME.id],
      [BETA_HOST, "ro", 200, BETA.id],
      [UNMAPPED_HOST, "ro", 200, LEMNARIA_ORGANIZATION_ID],
      [ACME_HOST, "ru", 200, ACME.id],
      [BETA_HOST, "ru", 400, BETA.id],
      [UNMAPPED_HOST, "ru", 200, LEMNARIA_ORGANIZATION_ID],
    ] as const;
    const stored = new Map<OrganizationId, number>();

    for (const [host, locale, status, organization] of plan) {
      serveRequestsFrom(host);
      const answer = await post(withId(callbackBodyOf, { locale }), host);
      expect(answer.status, `${host} ${locale}`).toBe(status);
      if (status === 200)
        stored.set(organization, (stored.get(organization) ?? 0) + 1);
    }

    for (const [organization, store] of stores) {
      expect(store.heldSubmissions(), String(organization)).toHaveLength(
        stored.get(organization) ?? 0,
      );
    }
  });
});
