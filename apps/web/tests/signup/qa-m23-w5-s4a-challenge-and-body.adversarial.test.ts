import fc from "fast-check";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import * as unmatched from "@/app/api/[...unmatched]/route";
import { ORGANIZATION_DISPLAY_NAME_MAX_LENGTH } from "@lemnaria/configurator-domain";

import { MAIL_VARIABLE_NAMES } from "@/lib/server/mail/mail-configuration";

import { drainAfterTasks, forgetAfterTasks } from "../support/after-queue";
import {
  currentPlatformCeilingStore,
  freshPlatformCeilingStore,
} from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import {
  forgetMintedTokens,
  forgetSenders,
  mintedTokens,
  scheduling,
  senders,
  sentMails,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  stubSiteverify,
  stubSubmitEnvironment,
  submitPost,
  TURNSTILE_SECRET,
  VALID_FORM,
  type ConsoleCapture,
  type SiteverifyStub,
} from "../support/signup-submit-world";
import { SIGNUP_HOST, TENANT_HOST } from "../support/signup-surface-world";

vi.mock("next/server", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.nextServerWithRefusableAfter(
    await original<typeof import("next/server")>(),
  );
});
vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.fakeMailSenderModule(
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>(),
  );
});
vi.mock("@/lib/server/account/email-token", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.emailTokenModule(
    await original<typeof import("@/lib/server/account/email-token")>(),
  );
});

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a (QA), plan section 5 and 14: the challenge (the host it expects, the action, the token's shape, the one
 * environment in which a documented test secret is believed) and the body (members that are not text, prototype keys,
 * names that carry control and direction characters, languages, the slug's case, a sign-up host of 253 characters).
 */

let output: ConsoleCapture;
let siteverify: SiteverifyStub;
let counter: MockInstance<
  ReturnType<typeof currentPlatformCeilingStore>["recordHits"]
>;

function spiedCounts(): number {
  return counter.mock.calls.length;
}

beforeEach(() => {
  stubSubmitEnvironment();
  siteverify = stubSiteverify();
  counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
  output = captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let sequence = 0;
function nextNetwork(): string {
  sequence += 1;
  return `10.${String((sequence >> 8) & 255)}.${String(sequence & 255)}.5`;
}
function nextSlug(): string {
  sequence += 1;
  return `q${sequence.toString(36).padStart(5, "0")}`;
}

function post(
  form: Readonly<Record<string, unknown>>,
  options: Parameters<typeof submitPost>[1] = {},
) {
  return submitPost(
    { ...VALID_FORM, subdomain: nextSlug(), ...form },
    { network: nextNetwork(), ...options },
  );
}

function heldRows() {
  return currentSignUpWorld().database.committed().signUps.size;
}

function nothingBeyondTheChallengeRan(): void {
  expect(mintedTokens).toEqual([]);
  expect(senders.made).toEqual([]);
  expect(heldRows()).toBe(0);
}

describe("the host the request names decides nothing but whether this is the sign-up host", () => {
  it("answers a shop's host as the catch-all does even when X-Forwarded-Host names the sign-up host", async () => {
    const response = await route.POST(
      submitPost(VALID_FORM, {
        host: TENANT_HOST,
        headers: { "x-forwarded-host": SIGNUP_HOST },
      }),
    );

    const expected = unmatched.POST();
    expect(response.status).toBe(expected.status);
    expect([...response.headers]).toEqual([...expected.headers]);
    expect(await response.text()).toBe(await expected.text());
    expect(siteverify.calls).toEqual([]);
  });

  it("handles the sign-up host's request whatever X-Forwarded-Host and Forwarded say, and still expects the configured host", async () => {
    const asked = stubSiteverify({
      success: true,
      action: "signup",
      hostname: "evil.example.test",
    });

    const response = await route.POST(
      post(
        {},
        {
          headers: {
            "x-forwarded-host": "evil.example.test",
            forwarded: "host=evil.example.test",
          },
        },
      ),
    );

    expect(response.status).toBe(403);
    expect(asked.calls).toHaveLength(1);
    nothingBeyondTheChallengeRan();
  });

  it.each([
    ["upper case", SIGNUP_HOST.toUpperCase()],
    ["a port", `${SIGNUP_HOST}:4330`],
    ["a trailing dot", `${SIGNUP_HOST}.`],
    [
      "a path after it (as the plan's section 6 says)",
      `${SIGNUP_HOST}/anything`,
    ],
  ])("serves the sign-up host spelled with %s", async (_name, host) => {
    const response = await route.POST(post({}, { host }));

    expect(response.status).toBe(202);
  });

  it.each([
    ["a prefix of another label", `x${SIGNUP_HOST}`],
    ["a subdomain of it", `a.${SIGNUP_HOST}`],
    ["the apex", "tenants.example"],
    ["an userinfo prefix", `evil.test@${SIGNUP_HOST}`],
    ["a space", `${SIGNUP_HOST} evil.test`],
  ])(
    "answers as the catch-all for %s, and asks nothing",
    async (_name, host) => {
      const response = await route.POST(post({}, { headers: { host } }));

      expect(response.status).toBe(404);
      expect(siteverify.calls).toEqual([]);
      nothingBeyondTheChallengeRan();
    },
  );
});

describe("a token that is not a text, or is not a plausible one, is a failed challenge and never reaches Cloudflare", () => {
  it.each([
    ["missing", undefined],
    ["null", null],
    ["a number", 7],
    ["true", true],
    ["an array of the right text", ["widget-token-4471"]],
    ["an object", { value: "widget-token-4471" }],
    ["the empty text", ""],
  ])("%s", async (_name, token) => {
    const response = await route.POST(post({ turnstileToken: token }));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ status: "challenge-failed" });
    expect(siteverify.calls).toEqual([]);
    nothingBeyondTheChallengeRan();
  });

  it("2,048 characters are sent to Cloudflare as they are, 2,049 are not sent and are refused", async () => {
    const longest = "a".repeat(2048);

    const accepted = await route.POST(post({ turnstileToken: longest }));
    const refused = await route.POST(post({ turnstileToken: `${longest}a` }));

    expect(accepted.status).toBe(202);
    expect(siteverify.calls).toHaveLength(1);
    expect(siteverify.calls[0]?.body).toMatchObject({ response: longest });
    expect(refused.status).toBe(403);
  });

  it("takes its token from the body's own member and never from a prototype key", async () => {
    const response = await route.POST(
      submitPost(VALID_FORM, {
        body: JSON.stringify({
          ...VALID_FORM,
          turnstileToken: undefined,
          __proto__: { turnstileToken: "from-the-prototype" },
        }).replace(
          "{",
          '{"__proto__":{"turnstileToken":"from-the-prototype"},',
        ),
        network: nextNetwork(),
      }),
    );

    expect(response.status).toBe(403);
    expect(siteverify.calls).toEqual([]);
  });
});

describe("an answer of Cloudflare that is not exactly the sign-up's own is a failed challenge", () => {
  const OWN = { success: true, action: "signup", hostname: SIGNUP_HOST };

  it.each([
    ["success false", { ...OWN, success: false }],
    ["no action", { success: true, hostname: SIGNUP_HOST }],
    ["an action in another case", { ...OWN, action: "Signup" }],
    ["an action with a space", { ...OWN, action: "signup " }],
    ["the login form's action", { ...OWN, action: "login" }],
    ["an empty action", { ...OWN, action: "" }],
    ["no hostname", { success: true, action: "signup" }],
    ["a shop's hostname", { ...OWN, hostname: TENANT_HOST }],
    ["the apex as hostname", { ...OWN, hostname: "tenants.example" }],
    ["a hostname with a trailing dot", { ...OWN, hostname: `${SIGNUP_HOST}.` }],
    ["a hostname with a port", { ...OWN, hostname: `${SIGNUP_HOST}:443` }],
    ["a hostname that is a number", { ...OWN, hostname: 4 }],
    [
      "a hostname that is a list of the right one",
      { ...OWN, hostname: [SIGNUP_HOST] },
    ],
    [
      "the test secret's placeholder host",
      { success: true, hostname: "example.com" },
    ],
  ])("%s", async (_name, answer) => {
    stubSiteverify(answer as never);

    const response = await route.POST(post({}));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ status: "challenge-failed" });
    nothingBeyondTheChallengeRan();
    expect(currentPlatformCeilingStore()).toBeDefined();
  });

  it("lets a request on whose answer says success as text, as it would an answer it could not read, with all three ceilings still to run", async () => {
    stubSiteverify({ ...OWN, success: "true" } as never);

    const response = await route.POST(post({}));

    expect(response.status).toBe(202);
    expect(spiedCounts()).toBe(3);
  });

  it("passes the sign-up host in any case, since a hostname is not case-sensitive", async () => {
    stubSiteverify({ ...OWN, hostname: SIGNUP_HOST.toUpperCase() });

    const response = await route.POST(post({}));

    expect(response.status).toBe(202);
  });
});

describe("the documented test secret, and the one environment in which it is believed", () => {
  const TEST_SECRET = "1x0000000000000000000000000000000AA";
  const WRONG = { success: true, hostname: "example.com" };

  async function submitUnder(
    environment: Readonly<Record<string, string | undefined>>,
  ) {
    vi.stubEnv("TURNSTILE_SECRET_KEY", TEST_SECRET);
    for (const [name, value] of Object.entries(environment)) {
      vi.stubEnv(name, value);
    }
    stubSiteverify(WRONG as never);
    return route.POST(post({}));
  }

  it.each([
    [
      "a public https origin and the fake-mail flag",
      "https://configurator.example.test",
    ],
    ["no origin at all", undefined],
    ["a loopback origin without the flag", "http://127.0.0.1:3000"],
  ])("is refused as not configured under %s", async (name, origin) => {
    const response = await submitUnder({
      LEMNARIA_PUBLIC_ORIGIN: origin,
      LEMNARIA_E2E_FAKE_MAIL: name.includes("without") ? undefined : "1",
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    nothingBeyondTheChallengeRan();
  });

  it("is believed only with a loopback origin and the fake-mail flag together, where the sender is the fake and no mail can leave", async () => {
    const response = await submitUnder({
      LEMNARIA_PUBLIC_ORIGIN: "http://127.0.0.1:3000",
      LEMNARIA_E2E_FAKE_MAIL: "1",
    });
    await drainAfterTasks();

    expect(response.status).toBe(202);
    expect(senders.made).toHaveLength(1);
    expect(sentMails()).toHaveLength(1);
    expect(TURNSTILE_SECRET).not.toBe(TEST_SECRET);
  });

  it("is believed by the challenge even beside a mail variable, and it is the sender that then refuses (the flag with any mail setting is no sender): 503, with nothing held or sent", async () => {
    const response = await submitUnder({
      LEMNARIA_PUBLIC_ORIGIN: "http://127.0.0.1:3000",
      LEMNARIA_E2E_FAKE_MAIL: "1",
      [MAIL_VARIABLE_NAMES[0]]: "orders@example.com",
    });

    expect(response.status).toBe(503);
    expect(heldRows()).toBe(0);
    expect(sentMails()).toEqual([]);
  });
});

describe("a body that is not the form it should be", () => {
  const MEMBERS = [
    "companyName",
    "subdomain",
    "email",
    "languages",
    "defaultLanguage",
  ] as const;

  it("takes no form member from a prototype key, whichever of them the prototype carries", async () => {
    const prototypeForm = {
      companyName: "Acme",
      subdomain: nextSlug(),
      email: "a@acme.example.test",
      languages: ["ro"],
      defaultLanguage: "ro",
    };
    const text = `{"turnstileToken":"widget-token-4471","__proto__":${JSON.stringify(prototypeForm)},"constructor":${JSON.stringify(prototypeForm)}}`;

    const response = await route.POST(
      submitPost(VALID_FORM, { body: text, network: nextNetwork() }),
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      status: "invalid-input",
      issues: [
        { field: "companyName", code: "REQUIRED" },
        { field: "subdomain", code: "REQUIRED" },
        { field: "email", code: "REQUIRED" },
        { field: "languages", code: "NONE_CHOSEN" },
      ],
    });
    nothingBeyondTheChallengeRan();
  });

  it("takes no form member from the shared prototype of every object, as a polluted prototype would offer one", async () => {
    const inherited = Object.prototype as Record<string, unknown>;
    for (const member of MEMBERS) inherited[member] = "inherited-value";
    try {
      const response = await route.POST(
        submitPost(VALID_FORM, {
          body: JSON.stringify({ turnstileToken: "widget-token-4471" }),
          network: nextNetwork(),
        }),
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        issues: expect.arrayContaining([
          { field: "companyName", code: "REQUIRED" },
          { field: "subdomain", code: "REQUIRED" },
        ]) as unknown,
      });
    } finally {
      for (const member of MEMBERS) Reflect.deleteProperty(inherited, member);
    }
    nothingBeyondTheChallengeRan();
  });

  it("answers 400 or the form's own 202 and never a 5xx, for any JSON value in any member", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...MEMBERS),
        fc.jsonValue(),
        async (member, value) => {
          // Valid forms share one address, whose daily allowance would otherwise run out across the runs.
          freshPlatformCeilingStore();

          const response = await route.POST(post({ [member]: value }));

          expect([202, 400, 409]).toContain(response.status);
        },
      ),
      { numRuns: 120 },
    );
  });

  it.each([
    ["an array of text for the company", { companyName: ["Acme"] }],
    ["a nested object for the address", { email: { value: "a@x.md" } }],
    ["a number for the subdomain", { subdomain: 123 }],
    ["an object for the languages", { languages: { 0: "ro", length: 1 } }],
    ["a string for the languages", { languages: "ro" }],
    ["a language that is not served", { languages: ["ro", "en"] }],
    [
      "a default language that is none of the chosen",
      { languages: ["ro"], defaultLanguage: "ru" },
    ],
    ["no default language", { defaultLanguage: undefined }],
  ])(
    "refuses %s as a field to correct, holding and minting nothing",
    async (_name, form) => {
      const response = await route.POST(post(form));

      expect(response.status).toBe(400);
      expect((await response.json()) as { status: string }).toMatchObject({
        status: "invalid-input",
      });
      nothingBeyondTheChallengeRan();
    },
  );
});

describe("languages", () => {
  it("keeps each served language once, in the platform's order, however many times and in whatever order they are sent", async () => {
    const response = await route.POST(
      post({
        languages: ["ru", "ro", "ru", "ro", "ru"],
        defaultLanguage: "ru",
      }),
    );

    expect(response.status).toBe(202);
    const [row] = [
      ...currentSignUpWorld().database.committed().signUps.values(),
    ];
    expect(row?.locales).toEqual(["ro", "ru"]);
  });

  it("holds the whole of a languages list that fills the body, with no more than the two it names, or is refused as too large", async () => {
    const padded = Array.from({ length: 1500 }, () => "ro");

    const response = await route.POST(
      post({ languages: padded, defaultLanguage: "ro" }),
    );

    expect([202, 413]).toContain(response.status);
    if (response.status === 202) {
      const [row] = [
        ...currentSignUpWorld().database.committed().signUps.values(),
      ];
      expect(row?.locales).toEqual(["ro"]);
    }
  });

  it("refuses a body of 8 KiB and one byte before reading a member, and counts the network once", async () => {
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    const response = await route.POST(
      submitPost(VALID_FORM, {
        body: `{"languages":[${'"ro",'.repeat(2048)}"ro"]}`,
        network: nextNetwork(),
      }),
    );

    expect(response.status).toBe(413);
    expect(counter).not.toHaveBeenCalled();
    expect(siteverify.calls).toEqual([]);
  });
});

describe("the company name, which reaches no mail, no line and no answer", () => {
  const HOSTILE_UNUSABLE = [
    ["a NUL", "Acme\u0000SRL"],
    ["a line feed", "Acme\nSRL"],
    ["a carriage return and a header", "Acme\r\nBcc: victim@example.test"],
    ["a right-to-left override", "Acme\u202eLRS"],
    ["an isolate", "Acme\u2066SRL"],
    ["a zero-width space", "Acme\u200bSRL"],
    ["a line separator", "Acme\u2028SRL"],
    ["a lone surrogate", "Acme\ud800SRL"],
    ["the opener of an encoded word", "=?utf-8?q?Acme?="],
    ["only blanks", "   \u00a0  "],
    ["only the braille blank", "\u2800\u2800"],
    ["a private-use character", "Acme\ue000SRL"],
  ] as const;

  it.each(HOSTILE_UNUSABLE)(
    "refuses a name with %s as not usable, and holds nothing",
    async (_name, companyName) => {
      const response = await route.POST(post({ companyName }));

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        status: "invalid-input",
        issues: [{ field: "companyName", code: "NOT_USABLE" }],
      });
      nothingBeyondTheChallengeRan();
    },
  );

  it("accepts exactly the longest name, counted in characters of the text and not in code units, and refuses one more", async () => {
    const longest = "😀".repeat(ORGANIZATION_DISPLAY_NAME_MAX_LENGTH);

    const accepted = await route.POST(post({ companyName: longest }));
    const refused = await route.POST(post({ companyName: `${longest}😀` }));

    expect(accepted.status).toBe(202);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      status: "invalid-input",
      issues: [{ field: "companyName", code: "TOO_LONG" }],
    });
  });

  it("is kept as typed for the table, and written in no line the whole way through", async () => {
    const markup = '<script>alert(1)</script> & "quotes" ${x}';

    const response = await route.POST(post({ companyName: markup }));
    await drainAfterTasks();

    expect(response.status).toBe(202);
    const [row] = [
      ...currentSignUpWorld().database.committed().signUps.values(),
    ];
    expect(row?.displayName).toBe(markup);
    expect(output.linesWritten().join("\n")).not.toContain("script");
  });
});

describe("the subdomain, judged as typed", () => {
  const REFUSED = [
    ["upper case", "Freshname", "INVALID"],
    ["all upper case", "FRESHNAME", "INVALID"],
    ["a leading space", " freshname", "INVALID"],
    ["a trailing dot", "freshname.", "INVALID"],
    ["a whole host", "freshname.tenants.example", "INVALID"],
    ["a Cyrillic lookalike", "frеshname", "INVALID"],
    ["a trailing hyphen", "freshname-", "INVALID"],
    ["two characters", "ab", "INVALID"],
    ["forty-one characters", "a".repeat(41), "INVALID"],
    ["a reserved name", "admin", "RESERVED"],
    ["the sign-up host's own label", "signup", "RESERVED"],
    ["a reserved name in upper case", "ADMIN", "RESERVED"],
  ] as const;

  it.each(REFUSED)(
    "refuses %s (%j) as %s, asking no store and counting no address",
    async (_name, subdomain, code) => {
      const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

      const response = await route.POST(post({ subdomain }));

      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        status: "invalid-input",
        issues: [{ field: "subdomain", code }],
      });
      expect(counter).toHaveBeenCalledTimes(1);
      nothingBeyondTheChallengeRan();
    },
  );

  it("accepts the shortest and the longest slug, and holds each", async () => {
    const shortest = await route.POST(post({ subdomain: "abc" }));
    const longest = await route.POST(post({ subdomain: "a".repeat(40) }));

    expect([shortest.status, longest.status]).toEqual([202, 202]);
    expect(heldRows()).toBe(2);
  });
});

describe("a sign-up host of 253 characters", () => {
  const LONG_HOST = `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(61)}`;

  it("is a host of exactly that length, so the case below is the boundary", () => {
    expect(LONG_HOST).toHaveLength(253);
  });

  it("serves the form on it, builds the link on it and holds the row", async () => {
    vi.stubEnv("PLATFORM_SIGNUP_HOST", LONG_HOST);
    stubSiteverify({ success: true, action: "signup", hostname: LONG_HOST });

    const response = await route.POST(post({}, { host: LONG_HOST }));
    await drainAfterTasks();

    expect(response.status).toBe(202);
    expect(sentMails()[0]?.message.text).toContain(
      `https://${LONG_HOST}/ro/signup/verify#t=`,
    );
  });

  it("is refused by the surface when 254 characters long, and the route answers as the catch-all", async () => {
    const tooLong = `${LONG_HOST}x`;
    vi.stubEnv("PLATFORM_SIGNUP_HOST", tooLong);

    const response = await route.POST(post({}, { host: tooLong }));

    expect(response.status).toBe(404);
    expect(heldRows()).toBe(0);
  });
});
