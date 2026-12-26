// M23 W5-S4b, adversarial QA: the form's client half against the REAL submit and availability handlers. `fetch` is a
// dispatcher that hands each request to `route.POST` (siteverify goes to a stub), so every answer read here is one the
// server gives, read by the shipped `postJson`, `feedbackOfSubmit` and `availabilityOfAnswer`. Plan: D16, section 5,
// section 10 ("never after an attempt, where it may be false"), SU-3.
import { NextRequest } from "next/server";
import fc from "fast-check";
import { SignUpStoreError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SIGN_UP_HOLD_DEADLINE_MS } from "@/lib/server/signup/signup-hold";
import { judgeSignUp } from "@/signup/signup-form-model";
import {
  feedbackOfSubmit,
  type SubmitFeedback,
} from "@/signup/signup-feedback";
import { refusalOfIssue, refusalOfWire } from "@/signup/signup-refusals";
import {
  availabilityOfAnswer,
  AVAILABILITY_PATH,
  postJson,
  SUBMIT_PATH,
  type Answer,
} from "@/signup/signup-wire";

import { forgetAfterTasks } from "../support/after-queue";
import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import {
  forgetMintedTokens,
  forgetSenders,
  scheduling,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  SITEVERIFY_URL,
  stubSiteverify,
  stubSubmitEnvironment,
  VALID_FORM,
  WIDGET_TOKEN,
} from "../support/signup-submit-world";
import { SIGNUP_HOST } from "../support/signup-surface-world";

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

const submitRoute = await import("@/app/api/signup/submit/route");
const availabilityRoute = await import("@/app/api/signup/availability/route");

const NOW_MS = 1_800_000_000_000;

interface Wire {
  network: string;
  headers: Record<string, string>;
}
let wire: Wire;

/** What the browser's `fetch` becomes: a request to the real handler, on the sign-up host, from `wire.network`. */
function dispatchTo(handlers: {
  submit?: (request: NextRequest) => Promise<Response>;
  availability?: (request: NextRequest) => Promise<Response>;
}) {
  const siteverify = stubSiteverifyOr();
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    if (path === SITEVERIFY_URL) return siteverify();
    const request = new NextRequest(`https://${SIGNUP_HOST}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        host: SIGNUP_HOST,
        "x-forwarded-for": wire.network,
        ...(init?.headers as Record<string, string> | undefined),
        ...wire.headers,
      },
      ...(init?.body === undefined ? {} : { body: init.body as string }),
    });
    const handler =
      path === SUBMIT_PATH ? handlers.submit : handlers.availability;
    if (handler === undefined) throw new Error(`no handler for ${path}`);
    return handler(request);
  });
}

let siteverifyAnswer: Response | "unreachable" = Response.json({
  success: true,
  action: "signup",
  hostname: SIGNUP_HOST,
});
function stubSiteverifyOr() {
  return () =>
    siteverifyAnswer === "unreachable"
      ? Promise.reject(new Error("unreachable"))
      : Promise.resolve(siteverifyAnswer.clone());
}

beforeEach(() => {
  stubSubmitEnvironment();
  stubSiteverify();
  captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
  wire = { network: "203.0.113.9", headers: {} };
  siteverifyAnswer = Response.json({
    success: true,
    action: "signup",
    hostname: SIGNUP_HOST,
  });
  dispatchTo({
    submit: (request) => submitRoute.POST(request),
    availability: (request) => availabilityRoute.POST(request),
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const FORM_ACCEPTED = (() => {
  const judged = judgeSignUp({
    companyName: VALID_FORM.companyName,
    subdomain: VALID_FORM.subdomain,
    email: VALID_FORM.email,
    languages: [...VALID_FORM.languages],
    defaultLanguage: VALID_FORM.defaultLanguage,
  });
  if (judged.kind !== "accepted") throw new Error("the sample form is refused");
  return judged.signUp;
})();

async function submitted(
  signUp: object = FORM_ACCEPTED,
  token: string = WIDGET_TOKEN,
): Promise<{ answer: Answer | undefined; feedback: SubmitFeedback }> {
  const answer = await postJson(SUBMIT_PATH, {
    ...signUp,
    turnstileToken: token,
  });
  return {
    answer,
    feedback: feedbackOfSubmit(answer, FORM_ACCEPTED.email, NOW_MS),
  };
}

describe("every answer the real submit route gives, as the form reads it", () => {
  it("202 check-inbox is the inbox state, with the address that was sent", async () => {
    const { answer, feedback } = await submitted();

    expect(answer?.status).toBe(202);
    expect(feedback).toEqual({
      kind: "check-inbox",
      address: FORM_ACCEPTED.email,
    });
  });

  it("409 taken is the address's own refusal, for a name an organization holds", async () => {
    currentSignUpWorld().liveNames.slugs.add(FORM_ACCEPTED.subdomain);

    const { answer, feedback } = await submitted();

    expect(answer?.status).toBe(409);
    expect(feedback).toEqual({
      kind: "fields-refused",
      refusals: [{ field: "subdomain", reason: "TAKEN" }],
    });
  });

  it("403 challenge-failed is the challenge's refusal and nothing else", async () => {
    siteverifyAnswer = Response.json({ success: false });

    const { feedback } = await submitted();

    expect(feedback).toEqual({ kind: "challenge-failed" });
  });

  it("a missing token is the challenge's refusal as well", async () => {
    const { feedback } = await submitted(FORM_ACCEPTED, "");

    expect(feedback.kind).toBe("challenge-failed");
  });

  it("429 is a limit, with the wait the answer states, from the sixth submit of one network block", async () => {
    let last: Awaited<ReturnType<typeof submitted>> | undefined;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      last = await submitted({
        ...FORM_ACCEPTED,
        subdomain: `name${String(attempt)}`,
      });
    }

    expect(last?.answer?.status).toBe(429);
    expect(last?.answer?.retryAfter).not.toBeNull();
    expect(last?.feedback.kind).toBe("rate-limited");
  });

  it("503 unavailable (the counter store is down) is the one answer that says the service was not there", async () => {
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
      new Error("down"),
    );

    const { answer, feedback } = await submitted();

    expect(answer?.status).toBe(503);
    expect(feedback).toEqual({ kind: "unavailable" });
  });

  it("is told as unavailable, never as sent, when the hold is refused by the database", async () => {
    const { store } = currentSignUpWorld();
    vi.spyOn(store, "holdName").mockRejectedValue(new Error("refused"));

    const { feedback } = await submitted();

    expect(feedback.kind).not.toBe("check-inbox");
  });

  it.each([
    [
      "a cross-site request (403 cross-site)",
      { "sec-fetch-site": "cross-site" },
      403,
    ],
    ["a wrong media type (415)", { "content-type": "text/plain" }, 415],
  ])(
    "%s is a failed request, never the challenge's refusal and never a success",
    async (_label, headers, status) => {
      wire.headers = headers;

      const { answer, feedback } = await submitted();

      expect(answer?.status).toBe(status);
      expect(feedback).toEqual({ kind: "request-failed" });
    },
  );

  it("a body past the cap (413) is a failed request", async () => {
    const { answer, feedback } = await submitted({
      ...FORM_ACCEPTED,
      companyName: "x".repeat(9 * 1024),
    });

    expect(answer?.status).toBe(413);
    expect(feedback).toEqual({ kind: "request-failed" });
  });

  it("a body that is not an object (400 invalid-request) is a failed request", async () => {
    const answer = await postJson(SUBMIT_PATH, [] as unknown as object);

    expect(feedbackOfSubmit(answer, "a@b.co", NOW_MS)).toEqual({
      kind: "request-failed",
    });
  });

  it("the surface being off (the empty 404 of api/[...unmatched]) is a failed request", async () => {
    vi.stubEnv("PROVISIONING_DATABASE_URL", undefined);

    const { answer, feedback } = await submitted();

    expect(answer?.status).toBe(404);
    expect(feedback).toEqual({ kind: "request-failed" });
  });

  it("a request that never leaves is unanswered, and says nothing was lost only about what was typed", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.reject(new TypeError("Failed to fetch")),
    );

    const { answer, feedback } = await submitted();

    expect(answer).toBeUndefined();
    expect(feedback).toEqual({ kind: "unanswered" });
  });

  it("never says 'unavailable' (nothing was changed) for any answer but an exact 503 unavailable", () => {
    const statuses = [
      200, 201, 204, 301, 400, 401, 403, 404, 408, 409, 413, 415, 429, 500, 502,
      504,
    ];
    const words = [
      "unavailable",
      "taken",
      "check-inbox",
      "challenge-failed",
      "rate-limited",
      "invalid-input",
      undefined,
      "",
      7,
      null,
    ];
    for (const status of statuses) {
      for (const word of words) {
        const feedback = feedbackOfSubmit(
          {
            status,
            retryAfter: "30",
            body: word === undefined ? undefined : { status: word },
          },
          "a@b.co",
          NOW_MS,
        );
        expect(feedback.kind, `${String(status)} ${String(word)}`).not.toBe(
          "unavailable",
        );
      }
    }
  });

  it("claims success only for exactly 202 with the word check-inbox", () => {
    const statuses = [200, 201, 202, 203, 204, 400, 409, 500, 503];
    const words = [
      "check-inbox",
      "CHECK-INBOX",
      "check-inbox ",
      "taken",
      "",
      undefined,
      null,
      7,
      ["check-inbox"],
    ];
    for (const status of statuses) {
      for (const word of words) {
        const feedback = feedbackOfSubmit(
          {
            status,
            retryAfter: null,
            body: word === undefined ? undefined : { status: word },
          },
          "a@b.co",
          NOW_MS,
        );
        const isSuccess = status === 202 && word === "check-inbox";
        expect(
          feedback.kind === "check-inbox",
          `${String(status)} ${JSON.stringify(word)}`,
        ).toBe(isSuccess);
      }
    }
  });

  it.each([
    ["an array", [{ status: "check-inbox" }]],
    ["a string", "check-inbox"],
    ["a number", 202],
    ["null", null],
    ["a prototype member", Object.create({ status: "check-inbox" }) as object],
  ])(
    "does not read the word from a body that is %s, and tells the 202 an unknown outcome",
    (_label, body) => {
      const feedback = feedbackOfSubmit(
        { status: 202, retryAfter: null, body },
        "a@b.co",
        NOW_MS,
      );

      expect(feedback.kind).toBe("outcome-unknown");
    },
  );

  it("a 202 whose body is HTML (a gateway's page) is an unknown outcome, not a success and not a failure", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response("<html>ok</html>", {
          status: 202,
          headers: { "content-type": "text/html" },
        }),
      ),
    );

    const { feedback } = await submitted();

    expect(feedback.kind).toBe("outcome-unknown");
  });

  it.each([
    [undefined, "no Retry-After"],
    ["", "an empty Retry-After"],
    ["abc", "a Retry-After that is not a number"],
    ["-5", "a negative Retry-After"],
    ["0", "a zero Retry-After"],
    ["1e9", "an absurd Retry-After"],
    ["Wed, 21 Oct 2099 07:28:00 GMT", "an HTTP-date Retry-After"],
  ])(
    "a 429 with %s is still a limit and never a success or an outage",
    (retryAfter, label) => {
      const feedback = feedbackOfSubmit(
        {
          status: 429,
          retryAfter: retryAfter ?? null,
          body: { status: "rate-limited" },
        },
        "a@b.co",
        NOW_MS,
      );

      expect(feedback.kind, label).toBe("rate-limited");
    },
  );
});

describe("a hold that committed and then failed in a way the driver can produce", () => {
  const committedRows = () => [
    ...currentSignUpWorld().database.committed().signUps.values(),
  ];

  function committingThen(failure: () => Promise<never>): void {
    const { store } = currentSignUpWorld();
    const real = store.holdName.bind(store);
    vi.spyOn(store, "holdName").mockImplementation(async (row) => {
      await real(row);
      return failure();
    });
  }

  const LOST_REPLIES: readonly [string, () => Promise<never>][] = [
    [
      "a reply with no cause",
      () => Promise.reject(new SignUpStoreError("hold a name")),
    ],
    [
      "a dropped connection (NeonDbError)",
      () =>
        Promise.reject(
          new SignUpStoreError(
            "hold a name",
            Object.assign(new Error("x"), { name: "NeonDbError" }),
          ),
        ),
    ],
    [
      "a cut-off reply (SyntaxError)",
      () =>
        Promise.reject(
          new SignUpStoreError(
            "hold a name",
            Object.assign(new Error("x"), { name: "SyntaxError" }),
          ),
        ),
    ],
    [
      "an aborted request",
      () =>
        Promise.reject(
          new SignUpStoreError(
            "hold a name",
            Object.assign(new Error("x"), { name: "AbortError" }),
          ),
        ),
    ],
    [
      "a connection exception (08006)",
      () =>
        Promise.reject(
          new SignUpStoreError(
            "hold a name",
            Object.assign(new Error("x"), {
              name: "NeonDbError",
              code: "08006",
            }),
          ),
        ),
    ],
    [
      "a statement whose completion is unknown (40003)",
      () =>
        Promise.reject(
          new SignUpStoreError(
            "hold a name",
            Object.assign(new Error("x"), {
              name: "NeonDbError",
              code: "40003",
            }),
          ),
        ),
    ],
    [
      "a server shutdown (57P01)",
      () =>
        Promise.reject(
          new SignUpStoreError(
            "hold a name",
            Object.assign(new Error("x"), {
              name: "NeonDbError",
              code: "57P01",
            }),
          ),
        ),
    ],
  ];

  it.each(LOST_REPLIES)(
    "is told as received, never as 'nothing was changed', after %s",
    async (_label, failure) => {
      committingThen(failure);

      const { feedback } = await submitted();

      expect(committedRows()).toHaveLength(1);
      expect(feedback).toEqual({
        kind: "check-inbox",
        address: FORM_ACCEPTED.email,
      });
    },
  );

  it("is told as received after a reply that does not come within the hold's deadline", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      committingThen(() => new Promise<never>(() => undefined));

      const pending = submitted();
      await vi.advanceTimersByTimeAsync(SIGN_UP_HOLD_DEADLINE_MS + 1);
      const { feedback } = await pending;

      expect(committedRows()).toHaveLength(1);
      expect(feedback).toEqual({
        kind: "check-inbox",
        address: FORM_ACCEPTED.email,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(["23505", "22001", "42501", "53300"])(
    "says the service was not there, and holds nothing, for a refusal that rolled the batch back (%s)",
    async (code) => {
      const { store } = currentSignUpWorld();
      vi.spyOn(store, "holdName").mockRejectedValue(
        new SignUpStoreError(
          "hold a name",
          Object.assign(new Error("x"), { name: "NeonDbError", code }),
        ),
      );

      const { feedback } = await submitted();

      expect(committedRows()).toHaveLength(0);
      expect(feedback).toEqual({ kind: "unavailable" });
    },
  );
});

describe("every answer the real availability route gives, as the form reads it", () => {
  async function asked(name: unknown) {
    const answer = await postJson(AVAILABILITY_PATH, { subdomain: name });
    return { answer, kind: availabilityOfAnswer(answer) };
  }

  it.each([
    ["a name nobody has", "freshname", "available"],
    ["a name that breaks the shape", "A", "invalid"],
    ["a reserved word", "admin", "reserved"],
    ["the sign-up host's own name", "signup", "reserved"],
  ])("tells %s as %s", async (_label, name, kind) => {
    expect((await asked(name)).kind).toBe(kind);
  });

  it("tells a name an organization holds as taken", async () => {
    currentSignUpWorld().liveNames.slugs.add("acme");

    expect((await asked("acme")).kind).toBe("taken");
  });

  it.each([
    ["a body that is not text", 12],
    ["a missing name", undefined],
    ["an array", ["acme"]],
  ])("never says a name is free for %s", async (_label, name) => {
    expect((await asked(name)).kind).not.toBe("available");
  });

  it("says it could not ask when the counter is down, when a limit is reached and when the surface is off", async () => {
    const recordHits = vi
      .spyOn(currentPlatformCeilingStore(), "recordHits")
      .mockRejectedValue(new Error("down"));
    expect((await asked("freshname")).kind).toBe("unanswerable");
    recordHits.mockRestore();

    for (let attempt = 0; attempt < 70; attempt += 1) await asked("freshname");
    const limited = await asked("freshname");
    expect(limited.answer?.status).toBe(429);
    expect(limited.kind).toBe("unanswerable");

    vi.stubEnv("PROVISIONING_DATABASE_URL", undefined);
    expect((await asked("freshname")).kind).toBe("unanswerable");
  });

  it("claims a name is free only for exactly 200 and the word available", () => {
    for (const status of [200, 201, 202, 204, 304, 400, 429, 500, 503]) {
      for (const word of [
        "available",
        "AVAILABLE",
        "taken",
        "",
        undefined,
        1,
      ]) {
        const kind = availabilityOfAnswer({
          status,
          retryAfter: null,
          body: word === undefined ? undefined : { status: word },
        });
        expect(
          kind === "available",
          `${String(status)} ${JSON.stringify(word)}`,
        ).toBe(status === 200 && word === "available");
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// What the client accepts and what the server accepts

const COMPANY = fc.oneof(
  fc.string({ unit: "binary", maxLength: 140 }),
  fc.stringMatching(/^[A-Za-z0-9 .&'-]{0,130}$/),
  fc.constantFrom(
    "",
    " ",
    "Acme SRL",
    "a".repeat(120),
    "a".repeat(121),
    "😀".repeat(120),
    "😀".repeat(121),
    "x\u202Ey",
    "Mobila\nAcme",
    "\ud800",
    "\u0000x",
    "<b>x</b>",
  ),
);
const SUBDOMAIN = fc.oneof(
  fc.stringMatching(/^[a-z0-9-]{0,45}$/),
  fc.string({ unit: "binary", maxLength: 50 }),
  fc.constantFrom(
    "admin",
    "signup",
    "www",
    "a--b",
    "-ab",
    "ab-",
    "abc",
    "a".repeat(40),
    "a".repeat(41),
    "ACME",
    "xn--abc",
    "acme.tenants",
    " acme ",
  ),
);
const EMAIL = fc.oneof(
  fc.emailAddress(),
  fc.string({ maxLength: 60 }),
  fc.constantFrom(
    "",
    "a@b",
    "A@B.COM",
    " a@b.co ",
    "a b@c.de",
    "ü@x.com",
    "a@ü.com",
    `a@${"b".repeat(64)}.com`,
    `a@${"b".repeat(63)}.com`,
    `${"a".repeat(65)}@b.com`,
    `${"a".repeat(250)}@b.com`,
    "a@b.c\u0000",
  ),
);
const LANGUAGES = fc.oneof(
  fc.subarray(["ro", "ru"]),
  fc.constantFrom<string[]>(["xx"], ["ro", "ro"], ["ro", "xx"], [], ["RO"]),
);
const DEFAULT_LANGUAGE = fc.constantFrom("ro", "ru", "xx", "", "RO");

const ARBITRARY_FORM = fc.record({
  companyName: COMPANY,
  subdomain: SUBDOMAIN,
  email: EMAIL,
  languages: LANGUAGES,
  defaultLanguage: DEFAULT_LANGUAGE,
});

/** A form that is nearly always accepted, with the odd edge a rule has to decide: the other half of the sweep. */
const LIKELY_ACCEPTED_FORM = fc.record({
  companyName: fc.oneof(
    fc.stringMatching(/^[A-Za-z][A-Za-z0-9 .&'-]{0,40}$/),
    fc.constantFrom(
      "a".repeat(120),
      "😀".repeat(120),
      "Caf\u00e9 & Fiii SRL",
      "Mobila \u00dcn\u00fc",
    ),
  ),
  subdomain: fc.oneof(
    fc.stringMatching(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/),
    fc.constantFrom(
      "signup",
      "admin",
      "a".repeat(40),
      "abc",
      "a-b-c",
      "xn--abc",
      "api",
      "www",
    ),
  ),
  email: fc.oneof(
    fc.emailAddress(),
    fc
      .tuple(
        fc.stringMatching(/^[a-z]{1,10}$/),
        fc.integer({ min: 1, max: 70 }),
      )
      .map(([local, labelLength]) => `${local}@${"b".repeat(labelLength)}.com`),
  ),
  languages: fc.subarray(["ro", "ru"], { minLength: 1 }),
  defaultLanguage: fc.constantFrom("ro", "ru"),
});

const FORMS = fc.oneof(
  { weight: 1, arbitrary: ARBITRARY_FORM },
  { weight: 3, arbitrary: LIKELY_ACCEPTED_FORM },
);

/** Disagreements that are by design: a refusal the client's own rules cannot make, which the form still places. */
const SERVER_ONLY_REFUSALS = new Set([
  "email:MALFORMED",
  "subdomain:RESERVED",
  "subdomain:INVALID",
]);

describe("what the client accepts and what the server accepts, over generated forms", () => {
  it("normalising an accepted form changes nothing the second time (what is sent is accepted as sent)", () => {
    fc.assert(
      fc.property(FORMS, (form) => {
        const first = judgeSignUp(form);
        if (first.kind !== "accepted") return;
        const second = judgeSignUp(first.signUp);
        expect(second).toEqual({ kind: "accepted", signUp: first.signUp });
      }),
      { numRuns: 1500 },
    );
  });

  it("the server refuses a form the client refuses with the very refusals the client holds, in the same order, and each is placeable", async () => {
    let run = 0;
    await fc.assert(
      fc.asyncProperty(FORMS, async (form) => {
        const judged = judgeSignUp(form);
        if (judged.kind !== "refused") return;
        run += 1;
        wire.network = networkOf(run);
        const answer = await postJson(SUBMIT_PATH, {
          ...form,
          turnstileToken: WIDGET_TOKEN,
        });

        expect(answer?.status, JSON.stringify(form)).toBe(400);
        const issues = (answer?.body as { issues?: unknown[] }).issues ?? [];
        const placed = issues.map(refusalOfWire);
        expect(placed.every((refusal) => refusal !== undefined)).toBe(true);
        expect(placed).toEqual(judged.issues.map(refusalOfIssue));
        const feedback = feedbackOfSubmit(answer, "a@b.co", NOW_MS);
        expect(feedback.kind).toBe("fields-refused");
      }),
      { numRuns: 300 },
    );
    expect(run).toBeGreaterThan(100);
  });

  it("the server never refuses a form the client accepts, but for the three refusals only the server can make, and each is placed beside its field", async () => {
    let run = 0;
    const seenExceptions = new Set<string>();
    await fc.assert(
      fc.asyncProperty(FORMS, async (form) => {
        const judged = judgeSignUp(form);
        if (judged.kind !== "accepted") return;
        run += 1;
        wire.network = networkOf(run + 10_000);
        const answer = await postJson(SUBMIT_PATH, {
          ...judged.signUp,
          turnstileToken: WIDGET_TOKEN,
        });

        expect(answer?.status).not.toBe(413);
        expect(answer?.status).not.toBe(415);
        expect(answer?.status).not.toBe(403);
        if (answer?.status === 400) {
          const issues = (
            answer.body as { issues: { field: string; code: string }[] }
          ).issues;
          for (const { field, code } of issues) {
            const key = `${field}:${code}`;
            seenExceptions.add(key);
            expect(
              SERVER_ONLY_REFUSALS.has(key),
              `${key} for ${JSON.stringify(judged.signUp)}`,
            ).toBe(true);
          }
          expect(feedbackOfSubmit(answer, "a@b.co", NOW_MS).kind).toBe(
            "fields-refused",
          );
        } else {
          expect([202, 409, 503, 429]).toContain(answer?.status);
        }
      }),
      { numRuns: 600 },
    );
    expect(run).toBeGreaterThan(30);
    for (const exception of seenExceptions)
      expect(SERVER_ONLY_REFUSALS.has(exception)).toBe(true);
  });

  it("a domain label past 63 characters passes the form's rule and is refused by the server as the e-mail's own malformed, placed beside the e-mail", async () => {
    const form = {
      companyName: "Mobila SRL",
      subdomain: "freshname",
      email: `a@${"b".repeat(64)}.com`,
      languages: ["ro"],
      defaultLanguage: "ro",
    };
    const judged = judgeSignUp(form);
    expect(judged.kind).toBe("accepted");
    if (judged.kind !== "accepted") return;

    const answer = await postJson(SUBMIT_PATH, {
      ...judged.signUp,
      turnstileToken: WIDGET_TOKEN,
    });

    expect(answer?.status).toBe(400);
    expect(feedbackOfSubmit(answer, form.email, NOW_MS)).toEqual({
      kind: "fields-refused",
      refusals: [
        { field: "email", issue: { field: "email", code: "MALFORMED" } },
      ],
    });
  });

  it("an accepted form of the largest values the rules allow is under the server's body cap (never a 413)", async () => {
    const largest = judgeSignUp({
      companyName: "😀".repeat(120),
      subdomain: "a".repeat(40),
      email: `${"a".repeat(64)}@${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.com`,
      languages: ["ro", "ru"],
      defaultLanguage: "ru",
    });

    expect(largest.kind).toBe("accepted");
    if (largest.kind !== "accepted") return;
    wire.network = networkOf(77_777);
    const answer = await postJson(SUBMIT_PATH, {
      ...largest.signUp,
      turnstileToken: "t".repeat(2048),
    });

    expect(answer?.status).not.toBe(413);
  });
});

function networkOf(index: number): string {
  return `10.${String((index >> 8) & 255)}.${String(index & 255)}.9`;
}
