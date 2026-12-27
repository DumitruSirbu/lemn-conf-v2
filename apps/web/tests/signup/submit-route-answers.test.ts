import { SignUpStoreError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as unmatched from "@/app/api/[...unmatched]/route";
import { SIGN_UP_HOLD_DEADLINE_MS } from "@/lib/server/signup/signup-hold";

import {
  drainAfterTasks,
  forgetAfterTasks,
  pendingAfterTasks,
} from "../support/after-queue";
import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import { plantSignUpRow, HOUR_MS } from "../support/signup-rows";
import {
  forgetMintedTokens,
  forgetSenders,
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
  VALID_NORMAL_FORM,
  wholeOf,
  type ConsoleCapture,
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

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a, plan section 5, SU-3 and SU-10: the answers that must not differ, the challenge, and a hold whose reply is
 * lost. A known address, an unknown one, one whose mail fails and one whose hold's reply was lost answer with the
 * same status, headers and body; one past its ceiling is told so, `429`, the same for every one of them; a name that is
 * taken is answered the same for every address.
 */

const CHECK_INBOX = { status: "check-inbox" };

let output: ConsoleCapture;

beforeEach(() => {
  stubSubmitEnvironment();
  stubSiteverify();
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

function heldRows() {
  return [...currentSignUpWorld().database.committed().signUps.values()];
}

/** A sign-up for this address that is live, or consumed into an organization (an account somewhere holds the address). */
function plantOwnerOf(address: string, id: string, isConsumed: boolean): void {
  const { database } = currentSignUpWorld();
  plantSignUpRow(database, id, {
    expiresAtMs: Date.now() + HOUR_MS,
    consumedAtMs: isConsumed ? Date.now() - HOUR_MS : null,
  });
  const row = database.committed().signUps.get(id);
  if (row === undefined) throw new Error("the row was not planted");
  row.email = address;
  row.emailNormalForm = address.toLowerCase();
}

/** Nothing of the visitor, the row or the driver's message is in any line written, whatever the failure. */
function expectNoValueInTheLines(): void {
  const everything = output.linesWritten().join("\n");
  for (const value of [
    "Owner",
    "acme-mobila",
    "Mobila",
    "freshname",
    "a message that quotes the row",
    SIGNUP_HOST,
  ]) {
    expect(everything).not.toContain(value);
  }
}

function spendTheAddressCeiling(): void {
  const store = currentPlatformCeilingStore();
  const real = store.recordHits.bind(store);
  let calls = 0;
  vi.spyOn(store, "recordHits").mockImplementation((buckets) => {
    calls += 1;
    return calls === 2
      ? Promise.resolve(buckets.map(() => 1_000_000))
      : real(buckets);
  });
}

/** What a driver's error of `name` and `code` looks like once the store has reduced it to its cause. */
function holdFailedWith(name: string, code?: string): SignUpStoreError {
  const driverError = Object.assign(
    new Error("a message that quotes the row"),
    {
      name,
      ...(code === undefined ? {} : { code }),
    },
  );
  return new SignUpStoreError("hold a name", driverError);
}

describe("the answer does not tell whose address it is", () => {
  const SCENARIOS: readonly (readonly [string, () => void])[] = [
    ["an address nobody has used", () => undefined],
    [
      "an address with a pending sign-up of its own",
      () => {
        plantOwnerOf(VALID_FORM.email, "pend1", false);
      },
    ],
    [
      "an address whose sign-up was consumed into an organization",
      () => {
        plantOwnerOf(VALID_FORM.email, "done1", true);
      },
    ],
    [
      "an address whose mail the sender refuses",
      () => senders.scriptedOutcomes.push({ ok: false, kind: "refused" }),
    ],
    [
      "an address whose mail the sender cannot reach",
      () => senders.scriptedOutcomes.push({ ok: false, kind: "unreachable" }),
    ],
    [
      "an address whose mail cannot be queued",
      () => {
        scheduling.isRefused = true;
      },
    ],
    [
      "an address whose hold's reply was lost",
      () =>
        vi
          .spyOn(currentSignUpWorld().store, "holdName")
          .mockRejectedValue(holdFailedWith("NeonDbError")),
    ],
  ];

  it.each(SCENARIOS)(
    "answers %s with the same status, headers and body",
    async (_name, arrange) => {
      arrange();

      const response = await route.POST(submitPost());
      await drainAfterTasks();

      expect(await wholeOf(response)).toEqual({
        status: 202,
        headers: [
          ["cache-control", "private, no-store"],
          ["content-type", "application/json"],
        ],
        body: JSON.stringify(CHECK_INBOX),
      });
    },
  );

  it("tells an address past its ceiling 429 with the wait, the same whether nobody, a pending sign-up or an organization holds it", async () => {
    const answers: unknown[] = [];
    const states: readonly (() => void)[] = [
      () => undefined,
      () => {
        plantOwnerOf(VALID_FORM.email, "pend2", false);
      },
      () => {
        plantOwnerOf(VALID_FORM.email, "done2", true);
      },
    ];
    for (const [index, arrange] of states.entries()) {
      arrange();
      spendTheAddressCeiling();
      const response = await route.POST(
        submitPost(VALID_FORM, { network: `10.7.0.${String(index)}` }),
      );
      const whole = await wholeOf(response);
      answers.push({
        ...whole,
        headers: whole.headers.filter(([name]) => name !== "retry-after"),
        retryAfter: Number(response.headers.get("retry-after")),
      });
      vi.restoreAllMocks();
    }

    for (const answer of answers) {
      expect(answer).toMatchObject({
        status: 429,
        headers: [
          ["cache-control", "private, no-store"],
          ["content-type", "application/json"],
        ],
        body: JSON.stringify({ status: "rate-limited" }),
      });
      const { retryAfter } = answer as { retryAfter: number };
      expect(Number.isInteger(retryAfter)).toBe(true);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(86_400);
    }
    expect(sentMails()).toEqual([]);
    expect(heldRows()).toHaveLength(2);
  });

  it("answers a name that is taken the same for every address, whoever holds it: a live sign-up of another address, or an organization", async () => {
    const answers: unknown[] = [];
    for (const [index, arrange] of [
      () => {
        plantOwnerOf("someone@else.example.test", "held1", false);
      },
      () => {
        currentSignUpWorld().liveNames.slugs.add("held2");
      },
    ].entries()) {
      arrange();
      const name = index === 0 ? "marker-slug-4471-held1" : "held2";
      for (const email of [
        "Owner@Acme-Mobila.example.test",
        "x@y.example.test",
      ]) {
        answers.push(
          await wholeOf(
            await route.POST(
              submitPost(
                { ...VALID_FORM, subdomain: name, email },
                { network: `10.0.${String(index)}.${String(answers.length)}` },
              ),
            ),
          ),
        );
      }
    }

    expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(
      1,
    );
    expect(answers[0]).toMatchObject({
      status: 409,
      body: JSON.stringify({ status: "taken" }),
    });
  });

  it("answers a name that is taken between the check and the hold as `taken` too, and sends nothing", async () => {
    vi.spyOn(currentSignUpWorld().store, "holdName").mockResolvedValue(
      "already-held",
    );

    const response = await route.POST(submitPost());
    await drainAfterTasks();

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ status: "taken" });
    expect(sentMails()).toEqual([]);
  });
});

describe("a hold whose reply is lost (plan D17, SU-10)", () => {
  const LOST_REPLIES: readonly (readonly [string, () => SignUpStoreError])[] = [
    [
      "an empty or misshapen reply, which has no cause",
      () => new SignUpStoreError("hold a name"),
    ],
    [
      "a connection that dropped (the driver's own error, with no code)",
      () => holdFailedWith("NeonDbError"),
    ],
    ["a reply that was cut off", () => holdFailedWith("TypeError")],
    ["a reply with an empty body", () => holdFailedWith("SyntaxError")],
    ["a connection that ran out of time", () => holdFailedWith("TimeoutError")],
    [
      "a Node error that is five letters and no SQLSTATE",
      () => holdFailedWith("NeonDbError", "EPIPE"),
    ],
  ];

  it.each(LOST_REPLIES)(
    "counts as held after %s: the visitor is told to check the inbox, the mail is sent, and one line says so",
    async (_name, failure) => {
      const hold = vi
        .spyOn(currentSignUpWorld().store, "holdName")
        .mockRejectedValue(failure());

      const response = await route.POST(submitPost());
      await drainAfterTasks();

      expect(response.status).toBe(202);
      expect(await response.json()).toEqual(CHECK_INBOX);
      expect(hold).toHaveBeenCalledTimes(1);
      expect(sentMails()).toHaveLength(1);
      expect(output.signUpLines()).toEqual([{ event: "hold-reply-lost" }]);
      expectNoValueInTheLines();
    },
  );

  it("counts a reply that never comes as lost too, at the deadline: the request is answered, the mail is sent, and the hold was sent once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const hold = vi
        .spyOn(currentSignUpWorld().store, "holdName")
        .mockImplementation(() => new Promise(() => undefined));

      const pending = route.POST(submitPost());
      await vi.advanceTimersByTimeAsync(SIGN_UP_HOLD_DEADLINE_MS - 1);
      const isStillWaiting = await Promise.race([
        pending.then(() => false),
        Promise.resolve(true),
      ]);
      await vi.advanceTimersByTimeAsync(1);
      const response = await pending;
      await drainAfterTasks();

      expect(isStillWaiting).toBe(true);
      expect(response.status).toBe(202);
      expect(await response.json()).toEqual(CHECK_INBOX);
      expect(hold).toHaveBeenCalledTimes(1);
      expect(sentMails()).toHaveLength(1);
      expect(output.signUpLines()).toEqual([{ event: "hold-reply-lost" }]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves no timer behind when the hold answers in time", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const response = await route.POST(submitPost());

      expect(response.status).toBe(202);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  /** Each refusal has a type name of its own, since a failure is written once for the process and for each of them. */
  const REFUSALS: readonly (readonly [
    string,
    () => unknown,
    { errorType: string; sqlState: string | null },
  ])[] = [
    [
      "a check the table refused (SQLSTATE 23514)",
      () => holdFailedWith("NeonDbError", "23514"),
      { errorType: "NeonDbError", sqlState: "23514" },
    ],
    [
      "a privilege the role lacks (SQLSTATE 42501)",
      () => holdFailedWith("NeonDbError", "42501"),
      { errorType: "NeonDbError", sqlState: "42501" },
    ],
    [
      "a row of ours that broke a rule",
      () => holdFailedWith("RangeError"),
      { errorType: "RangeError", sqlState: null },
    ],
    [
      "a connection string that was refused before any send",
      () => holdFailedWith("InvalidConnectionUrlError"),
      { errorType: "InvalidConnectionUrlError", sqlState: null },
    ],
    [
      "a missing setting",
      () => holdFailedWith("Error"),
      { errorType: "Error", sqlState: null },
    ],
    [
      "a failure that is not the store's own",
      () => Object.assign(new Error("boom"), { name: "BoomError" }),
      { errorType: "BoomError", sqlState: null },
    ],
  ];

  it.each(REFUSALS)(
    "answers 503 after %s, with nothing sent, nothing queued, one line of where it stopped and no line about a lost reply",
    async (_name, failure, facts) => {
      const hold = vi
        .spyOn(currentSignUpWorld().store, "holdName")
        .mockRejectedValue(failure());

      const response = await route.POST(submitPost());
      await drainAfterTasks();

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: "unavailable" });
      expect(hold).toHaveBeenCalledTimes(1);
      expect(sentMails()).toEqual([]);
      expect(pendingAfterTasks()).toBe(0);
      expect(output.signUpLines()).toEqual([
        { event: "submission-failed", stage: "hold", ...facts },
      ]);
      expectNoValueInTheLines();
    },
  );

  it("answers 503 and sends nothing when the store cannot be made at the hold, which no send has followed", async () => {
    const { store, liveNames } = currentSignUpWorld();
    const services = await import("@/lib/server/signup/signup-services");
    let reads = 0;
    vi.spyOn(services, "getSignUpServices").mockImplementation(() => ({
      get signUps() {
        reads += 1;
        if (reads > 1) {
          throw Object.assign(new Error("the store could not be made"), {
            name: "StoreUnmadeError",
          });
        }
        return store;
      },
      liveNames,
      get provisioning(): never {
        throw new Error("none");
      },
    }));

    const response = await route.POST(submitPost());
    await drainAfterTasks();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(heldRows()).toEqual([]);
    expect(sentMails()).toEqual([]);
    expect(output.signUpLines()).toEqual([
      {
        event: "submission-failed",
        stage: "hold",
        errorType: "StoreUnmadeError",
        sqlState: null,
      },
    ]);
  });
});

describe("the challenge", () => {
  it("is the platform's, for the configured sign-up host and the sign-up action, with the token the form carried", async () => {
    const siteverify = stubSiteverify();

    await route.POST(submitPost());

    expect(siteverify.calls).toEqual([
      {
        url: "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        body: { secret: TURNSTILE_SECRET, response: VALID_FORM.turnstileToken },
      },
    ]);
  });

  it.each([
    ["a token Cloudflare says is not valid", { success: false }, 403],
    [
      "a token made for another host, a shop's among them",
      { success: true, action: "signup", hostname: TENANT_HOST },
      403,
    ],
    [
      "a token made for the form's other widget",
      { success: true, action: "register", hostname: SIGNUP_HOST },
      403,
    ],
    ["an answer with no hostname", { success: true, action: "signup" }, 403],
  ])(
    "refuses %s: 403 and a code, with nothing held or sent",
    async (_name, answer, status) => {
      stubSiteverify(answer);

      const response = await route.POST(submitPost());
      await drainAfterTasks();

      expect(response.status).toBe(status);
      expect(await response.json()).toEqual({ status: "challenge-failed" });
      expect(heldRows()).toEqual([]);
      expect(sentMails()).toEqual([]);
      expect(output.accountLines()).toEqual([
        {
          organizationId: "the platform",
          event: "turnstile",
          outcome: "refused",
        },
      ]);
    },
  );

  it("never expects the host the request names: a request that claims another host through a header is judged against the configured one", async () => {
    stubSiteverify({
      success: true,
      action: "signup",
      hostname: "evil.example.test",
    });

    const response = await route.POST(
      submitPost(VALID_FORM, {
        headers: {
          "x-forwarded-host": "evil.example.test",
          origin: "https://evil.example.test",
        },
      }),
    );

    expect(response.status).toBe(403);
  });

  it.each([
    ["no token", { ...VALID_FORM, turnstileToken: undefined }],
    ["an empty token", { ...VALID_FORM, turnstileToken: "" }],
    ["a token that is not text", { ...VALID_FORM, turnstileToken: 7 }],
  ])(
    "refuses %s without asking Cloudflare, so leaving it out skips nothing",
    async (_name, form) => {
      const siteverify = stubSiteverify();

      const response = await route.POST(submitPost(form));

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ status: "challenge-failed" });
      expect(siteverify.calls).toEqual([]);
    },
  );

  it("is not configured without a secret, or with a documented test secret outside the loopback environment: 503 and nothing held", async () => {
    for (const secret of [undefined, "1x0000000000000000000000000000000AA"]) {
      vi.stubEnv("TURNSTILE_SECRET_KEY", secret);
      stubSiteverify();

      const response = await route.POST(submitPost());

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: "unavailable" });
    }
    expect(heldRows()).toEqual([]);
  });

  it("lets a request on when Cloudflare cannot be reached, with the three ceilings still counted and the line the check writes", async () => {
    stubSiteverify("unreachable");
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");

    const response = await route.POST(submitPost());

    expect(response.status).toBe(202);
    expect(counter).toHaveBeenCalledTimes(3);
    expect(heldRows()).toHaveLength(1);
    expect(output.accountLines()).toEqual([
      {
        organizationId: "the platform",
        event: "turnstile",
        outcome: "unavailable",
      },
    ]);
  });
});

describe("every other method, and every other host", () => {
  it.each(["GET", "PUT", "PATCH", "DELETE", "OPTIONS"] as const)(
    "answers %s as `api/[...unmatched]` does, on the sign-up host and on a shop's",
    async (method) => {
      const handler = route[method];
      const expected = await wholeOf(unmatched[method]());

      expect(await wholeOf(handler())).toEqual(expected);
      expect(expected.status).toBe(404);
    },
  );

  it("answers a POST for a shop's host as the catch-all does, and asks nothing", async () => {
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const siteverify = stubSiteverify();

    const response = await route.POST(
      submitPost(VALID_FORM, { host: TENANT_HOST }),
    );

    expect(await wholeOf(response)).toEqual(await wholeOf(unmatched.POST()));
    expect(counter).not.toHaveBeenCalled();
    expect(siteverify.calls).toEqual([]);
    expect(heldRows()).toEqual([]);
  });
});

describe("what the answers are made of", () => {
  it("never holds a sentence: every body is a code, or a code with fields and codes, and every answer is uncached", async () => {
    const answers = [
      await route.POST(submitPost()),
      await route.POST(submitPost({ ...VALID_FORM, companyName: "" })),
      await route.POST(submitPost(VALID_FORM, { body: "[" })),
      await route.POST(
        submitPost(VALID_FORM, { headers: { "sec-fetch-site": "cross-site" } }),
      ),
    ];

    for (const response of answers) {
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      const body = (await response.json()) as { status: string };
      expect(body.status).toMatch(/^[a-z]+(?:-[a-z]+)*$/);
    }
    expect(VALID_NORMAL_FORM).toContain("@");
  });

  it.each([
    [
      "a company name with a line break",
      { companyName: "Acme\r\nBcc: x@y.test" },
    ],
    ["a company name with a direction mark", { companyName: "Acme\u202eSRL" }],
    ["a name that is 121 characters long", { companyName: "a".repeat(121) }],
    ["a name of the wrong shape", { subdomain: "Acme" }],
    ["no language", { languages: [] }],
    [
      "a default language that is not among them",
      { languages: ["ro"], defaultLanguage: "ru" },
    ],
    ["an address that is not one", { email: "not-an-address" }],
  ])(
    "refuses %s as one field and one code and holds nothing",
    async (_name, change) => {
      const response = await route.POST(
        submitPost({ ...VALID_FORM, ...change }),
      );
      const body = (await response.json()) as {
        status: string;
        issues: { field: string; code: string }[];
      };

      expect(response.status).toBe(400);
      expect(body.status).toBe("invalid-input");
      expect(body.issues.length).toBeGreaterThan(0);
      for (const issue of body.issues) {
        expect(Object.keys(issue).sort()).toEqual(["code", "field"]);
        expect(issue.code).toMatch(/^[A-Z_]+$/);
      }
      expect(JSON.stringify(body)).not.toMatch(/Bcc|Acme|not-an-address/);
      expect(heldRows()).toEqual([]);
    },
  );
});
