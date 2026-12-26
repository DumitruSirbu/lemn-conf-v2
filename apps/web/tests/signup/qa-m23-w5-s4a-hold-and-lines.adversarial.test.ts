import { createHash } from "node:crypto";

import { SignUpStoreError } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  reportAvailabilityUnanswerable,
  reportSubmissionFailure,
  SIGNUP_LOG_LABEL,
  writeSignUpLine,
  type SignUpLine,
} from "@/lib/server/signup/signup-log";
import { SIGN_UP_HOLD_DEADLINE_MS } from "@/lib/server/signup/signup-hold";

import {
  drainAfterTasks,
  forgetAfterTasks,
  pendingAfterTasks,
} from "../support/after-queue";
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
  VALID_FORM,
  wholeOf,
  type ConsoleCapture,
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
const faults = vi.hoisted(() => ({
  beforeMint: undefined as (() => void) | undefined,
}));
vi.mock("@/lib/server/account/email-token", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  const wrapped = mocks.emailTokenModule(
    await original<typeof import("@/lib/server/account/email-token")>(),
  );
  return {
    ...wrapped,
    mintEmailToken: () => {
      faults.beforeMint?.();
      return wrapped.mintEmailToken();
    },
  };
});

const route = await import("@/app/api/signup/submit/route");

/**
 * M23 W5-S4a (QA), plan D17, SU-8, SU-10 and section 4.2: the lost-reply rule at its edges, a late reply after the
 * deadline, and every `[signup]` line written with errors that lie about their name, message, code and cause.
 */

let output: ConsoleCapture;
let unhandledRejections: unknown[] = [];
const noteRejection = (reason: unknown) => {
  unhandledRejections.push(reason);
};

beforeEach(() => {
  stubSubmitEnvironment();
  stubSiteverify();
  output = captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
  unhandledRejections = [];
  faults.beforeMint = undefined;
  process.on("unhandledRejection", noteRejection);
});

afterEach(() => {
  process.off("unhandledRejection", noteRejection);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let sequence = 0;
function freshPost(extra: Readonly<Record<string, unknown>> = {}) {
  sequence += 1;
  return submitPost(
    {
      ...VALID_FORM,
      subdomain: `q${sequence.toString(36).padStart(5, "0")}`,
      email: `person${String(sequence)}@acme-mobila.example.test`,
      ...extra,
    },
    {
      network: `10.${String((sequence >> 8) & 255)}.${String(sequence & 255)}.9`,
    },
  );
}

function holdFailedWith(name: string, code?: string): SignUpStoreError {
  const driverError = Object.assign(new Error("message that quotes the row"), {
    name,
    ...(code === undefined ? {} : { code }),
  });
  return new SignUpStoreError("hold a name", driverError);
}

describe("which failures of the hold are a lost reply", () => {
  it.each([
    ["no cause at all", () => new SignUpStoreError("hold a name"), true],
    ["NeonDbError, no code", () => holdFailedWith("NeonDbError"), true],
    ["TypeError, no code", () => holdFailedWith("TypeError"), true],
    ["AbortError", () => holdFailedWith("AbortError"), true],
    ["TimeoutError", () => holdFailedWith("TimeoutError"), true],
    [
      "a five-letter Node code and no digit (EPIPE)",
      () => holdFailedWith("NeonDbError", "EPIPE"),
      true,
    ],
    [
      "a longer Node code (ECONNRESET)",
      () => holdFailedWith("NeonDbError", "ECONNRESET"),
      true,
    ],
    ["a name that is not in the list", () => holdFailedWith("Error"), false],
    ["the name in another case", () => holdFailedWith("neonDbError"), false],
    ["a unique violation", () => holdFailedWith("NeonDbError", "23505"), false],
    [
      "a SQLSTATE with a letter and digits (22P02)",
      () => holdFailedWith("NeonDbError", "22P02"),
      false,
    ],
    [
      "a permission refusal",
      () => holdFailedWith("NeonDbError", "42501"),
      false,
    ],
    [
      "a code of five digits and a TypeError name",
      () => holdFailedWith("TypeError", "00000"),
      false,
    ],
  ])("%s", async (_name, failure, isLost) => {
    const hold = vi
      .spyOn(currentSignUpWorld().store, "holdName")
      .mockRejectedValue(failure());

    const response = await route.POST(freshPost());
    await drainAfterTasks();

    expect(hold).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(isLost ? 202 : 503);
    expect(sentMails()).toHaveLength(isLost ? 1 : 0);
    expect(output.signUpLines().map((line) => line.event)).toEqual([
      isLost ? "hold-reply-lost" : "submission-failed",
    ]);
  });

  // D17, amended 2026-12-25: the SQLSTATEs that say the connection or the statement's outcome is unknown (class 08,
  // 40003, 57P01, 57P02, 57P03) are a lost reply; every other SQLSTATE rolled the batch back and is a refusal.
  it.each([
    "08000",
    "08003",
    "08006",
    "08007",
    "08P01",
    "40003",
    "57P01",
    "57P02",
    "57P03",
  ])(
    "a database that says %s, where the outcome is unknown, counts as held: 202, one mail, the hold sent once, one lost-reply line",
    async (sqlState) => {
      const hold = vi
        .spyOn(currentSignUpWorld().store, "holdName")
        .mockRejectedValue(holdFailedWith("NeonDbError", sqlState));

      const response = await route.POST(freshPost());
      await drainAfterTasks();

      expect(response.status).toBe(202);
      expect(hold).toHaveBeenCalledTimes(1);
      expect(sentMails()).toHaveLength(1);
      expect(output.signUpLines()).toEqual([{ event: "hold-reply-lost" }]);
    },
  );

  it.each([
    "09000",
    "0A000",
    "40000",
    "40001",
    "40002",
    "40P01",
    "57000",
    "57014",
    "57P04",
    "58000",
    "25P02",
  ])(
    "a database that says %s, next to those states and not one of them, is told as 503 with nothing sent and the hold sent once",
    async (sqlState) => {
      const hold = vi
        .spyOn(currentSignUpWorld().store, "holdName")
        .mockRejectedValue(holdFailedWith("NeonDbError", sqlState));

      const response = await route.POST(freshPost());
      await drainAfterTasks();

      expect(response.status).toBe(503);
      expect(hold).toHaveBeenCalledTimes(1);
      expect(sentMails()).toEqual([]);
      expect(output.signUpLines().map((line) => line.event)).toEqual([
        "submission-failed",
      ]);
    },
  );

  it("a failure that is not the store's own is a refusal, whatever its text says", async () => {
    vi.spyOn(currentSignUpWorld().store, "holdName").mockRejectedValue(
      new Error("08006 connection failure"),
    );

    const response = await route.POST(freshPost());

    expect(response.status).toBe(503);
  });
});

describe("a reply that arrives after the deadline", () => {
  async function postWhoseHoldIsLate() {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let settle!: {
      resolve: (outcome: string) => void;
      reject: (failure: unknown) => void;
    };
    const hold = vi
      .spyOn(currentSignUpWorld().store, "holdName")
      .mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            settle = { resolve: resolve as never, reject };
          }),
      );
    const pending = route.POST(freshPost());
    await vi.advanceTimersByTimeAsync(SIGN_UP_HOLD_DEADLINE_MS + 1);
    const response = await pending;
    await drainAfterTasks();
    return { response, settle, hold };
  }

  async function afterTheLateReply(late: () => void): Promise<void> {
    late();
    await new Promise<void>((resolve) => setImmediate(resolve));
    await new Promise<void>((resolve) => setImmediate(resolve));
  }

  it.each([
    [
      "held",
      (settle: { resolve: (o: string) => void }) => {
        settle.resolve("held");
      },
    ],
    [
      "already-held",
      (settle: { resolve: (o: string) => void }) => {
        settle.resolve("already-held");
      },
    ],
  ])(
    "answering %s changes nothing: one hold, one mail, one line, no second answer and no rejection nobody handles",
    async (_name, answer) => {
      const { response, settle, hold } = await postWhoseHoldIsLate();

      await afterTheLateReply(() => {
        answer(settle);
      });
      await drainAfterTasks();

      expect(response.status).toBe(202);
      expect(hold).toHaveBeenCalledTimes(1);
      expect(sentMails()).toHaveLength(1);
      expect(output.signUpLines()).toEqual([{ event: "hold-reply-lost" }]);
      expect(unhandledRejections).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it.each([
    ["a SQLSTATE refusal", () => holdFailedWith("NeonDbError", "23514")],
    ["a plain error", () => new Error("late and plain")],
    ["a thrown text", () => "late text"],
  ])(
    "rejecting with %s is neither written nor unhandled: the visitor was answered and one line says the reply was lost",
    async (_name, failure) => {
      const { response, settle } = await postWhoseHoldIsLate();

      await afterTheLateReply(() => {
        settle.reject(failure());
      });

      expect(response.status).toBe(202);
      expect(output.signUpLines()).toEqual([{ event: "hold-reply-lost" }]);
      expect(sentMails()).toHaveLength(1);
      expect(unhandledRejections).toEqual([]);
    },
  );

  it("answers at the deadline and not a millisecond before, however late the request began its hold", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    vi.spyOn(currentSignUpWorld().store, "holdName").mockImplementation(
      () => new Promise(() => undefined),
    );

    const pending = route.POST(freshPost());
    let answered = false;
    void pending.then(() => {
      answered = true;
    });
    await vi.advanceTimersByTimeAsync(SIGN_UP_HOLD_DEADLINE_MS - 1);
    const answeredBefore = answered;
    await vi.advanceTimersByTimeAsync(1);
    await pending;

    expect(answeredBefore).toBe(false);
    expect(answered).toBe(true);
  });

  it("clears its timer when the hold rejects at once, when it throws before it returns, and when it answers", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const store = currentSignUpWorld().store;
    const real = store.holdName.bind(store);
    const hold = vi.spyOn(store, "holdName");
    hold.mockRejectedValueOnce(holdFailedWith("NeonDbError", "23514"));
    hold.mockImplementationOnce(() => {
      throw new Error("threw");
    });
    hold.mockImplementationOnce((row) => real(row));

    for (let attempt = 0; attempt < 3; attempt += 1) {
      await route.POST(freshPost());
      expect(vi.getTimerCount()).toBe(0);
    }
  });
});

describe("the token, its hash and the line, over every way a request can end", () => {
  const SQL_STATES = [undefined, "23514", "EPIPE"] as const;

  function hashOf(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  it.each(SQL_STATES)(
    "writes neither in a line when the hold fails with a driver whose message quotes the whole row (code %s)",
    async (code) => {
      let quoted: unknown;
      vi.spyOn(currentSignUpWorld().store, "holdName").mockImplementation(
        (row) => {
          quoted = row;
          const driver = Object.assign(new Error(JSON.stringify(row)), {
            name: "NeonDbError",
            ...(code === undefined ? {} : { code }),
          });
          return Promise.reject(new SignUpStoreError("hold a name", driver));
        },
      );

      const response = await route.POST(freshPost());
      await drainAfterTasks();

      const [token] = mintedTokens;
      const everything = JSON.stringify({
        lines: output.linesWritten(),
        response: await wholeOf(response),
      });
      if (token === undefined) throw new Error("no token was minted");
      expect(everything).not.toContain(token);
      expect(everything).not.toContain(hashOf(token));
      expect(everything).not.toContain((quoted as { email: string }).email);
      expect(everything).not.toContain((quoted as { slug: string }).slug);
      expect(everything).not.toContain("Mobila");
    },
  );

  it("builds the link on the configured host for every spelling of the request's host, and writes no part of the spelling anywhere in the mail", async () => {
    for (const host of [
      SIGNUP_HOST.toUpperCase(),
      `${SIGNUP_HOST}:8443`,
      `${SIGNUP_HOST}.`,
      `${SIGNUP_HOST}/anything?x=1#frag`,
    ]) {
      forgetSenders();
      const response = await route.POST(
        submitPost(
          {
            ...VALID_FORM,
            subdomain: `q${String(++sequence).padStart(5, "0")}`,
            email: `walker${String(sequence)}@acme-mobila.example.test`,
          },
          { headers: { host }, network: `10.1.${String(sequence)}.9` },
        ),
      );
      await drainAfterTasks();

      expect(response.status, host).toBe(202);
      const [mail] = sentMails();
      expect(mail, host).toBeDefined();
      const text = JSON.stringify(mail?.message);
      expect(text).toContain(`https://${SIGNUP_HOST}/ro/signup/verify#t=`);
      expect(text).not.toMatch(/8443|anything|frag|x=1/);
      expect(
        text
          .match(/https?:\/\/[^\s"'\\<]+/g)
          ?.every((link) => link.startsWith(`https://${SIGNUP_HOST}/`)),
      ).toBe(true);
    }
  });

  it("keeps the token out of the idempotency key, the key out of the token, and makes a different key for each send", async () => {
    const keys: string[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await route.POST(freshPost());
      await drainAfterTasks();
    }
    for (const { message } of sentMails()) keys.push(message.key);

    expect(new Set(keys).size).toBe(3);
    for (const [index, token] of mintedTokens.entries()) {
      expect(keys[index]).not.toContain(token);
      expect(keys[index]).not.toContain(hashOf(token));
      expect(keys[index]).toMatch(/^signup-verification\/[0-9a-f]{32}$/);
    }
  });
});

describe("hostile failures through the route: a 503 with a clean line, or the framework's own control flow, and never a crash", () => {
  function hostileFailures(): readonly (readonly [string, () => unknown])[] {
    return [
      ["null", () => null],
      ["undefined", () => undefined],
      ["a text", () => "boom \n[signup] forged-line"],
      ["a number", () => 7],
      [
        "an error whose name is a forged line",
        () => Object.assign(new Error("m"), { name: "X\n[signup] forged" }),
      ],
      [
        "an error whose name is 65 characters",
        () => Object.assign(new Error("m"), { name: "A".repeat(65) }),
      ],
      [
        "an error whose name is the visitor's own text",
        () => Object.assign(new Error("m"), { name: "Mobila Acme SRL" }),
      ],
      [
        "an error whose code is a long text",
        () => Object.assign(new Error("m"), { code: "not a state, at all" }),
      ],
      [
        "an error whose name getter throws",
        () =>
          Object.defineProperty(new Error("m"), "name", {
            get() {
              throw new Error("name");
            },
          }),
      ],
      [
        "an error whose code getter throws",
        () =>
          Object.defineProperty(new Error("m"), "code", {
            get() {
              throw new Error("code");
            },
          }),
      ],
      [
        "an error whose cause is a text",
        () => new Error("m", { cause: "quoted cause text" }),
      ],
    ];
  }

  it.each(hostileFailures().map(([name]) => name))(
    "the hold failing with %s",
    async (name) => {
      const failure = hostileFailures().find(([label]) => label === name)?.[1];
      vi.spyOn(currentSignUpWorld().store, "holdName").mockImplementation(() =>
        Promise.reject(failure?.() as Error),
      );

      const response = await route.POST(freshPost());
      await drainAfterTasks();

      expect(response.status).toBe(503);
      expect(sentMails()).toEqual([]);
      const written = output.linesWritten().join("\n");
      expect(written).not.toMatch(
        /forged|quoted cause|Mobila|not a state|trap/,
      );
      for (const line of output.signUpLines()) {
        expect(Object.keys(line).sort()).toEqual(
          ["errorType", "event", "sqlState", "stage"].sort(),
        );
        expect(String(line.errorType)).toMatch(/^[A-Za-z][A-Za-z0-9]{0,63}$/);
        expect(line.sqlState).toBeNull();
      }
    },
  );

  it("the name store failing with hostile errors: the availability line holds a clamped type name and nothing else", async () => {
    for (const [label, failure] of hostileFailures()) {
      vi.spyOn(currentSignUpWorld().store, "isNameHeld").mockImplementation(
        () => Promise.reject(failure() as Error),
      );

      const response = await route.POST(freshPost());

      expect(response.status, label).toBe(503);
    }
    const written = output.linesWritten().join("\n");
    expect(written).not.toMatch(/forged|quoted cause|Mobila|not a state|trap/);
    for (const line of output.signUpLines()) {
      expect(String(line.errorType)).toMatch(/^[A-Za-z][A-Za-z0-9]{0,63}$/);
    }
  });
});

describe("a failure value that breaks the net itself: the route still answers 503 and writes nothing of it", () => {
  const NET_BREAKERS: readonly (readonly [string, () => unknown])[] = [
    [
      "an error whose cause getter throws",
      () =>
        Object.defineProperty(new Error("m"), "cause", {
          get() {
            throw new Error("cause getter");
          },
        }),
    ],
    [
      "an error whose cause is itself",
      () => {
        const error = new Error("m");
        (error as { cause?: unknown }).cause = error;
        return error;
      },
    ],
    [
      "a proxy that throws on every read",
      () =>
        new Proxy(
          {},
          {
            get() {
              throw new Error("trap");
            },
            has() {
              throw new Error("trap");
            },
          },
        ),
    ],
  ];

  it.each(NET_BREAKERS.map(([name]) => name))(
    "the hold failing with %s",
    async (name) => {
      const failure = NET_BREAKERS.find(([label]) => label === name)?.[1];
      vi.spyOn(currentSignUpWorld().store, "holdName").mockImplementation(() =>
        Promise.reject(failure?.() as Error),
      );

      const response = await route.POST(freshPost());

      expect(response.status).toBe(503);
      expect(sentMails()).toEqual([]);
    },
  );

  it.each(NET_BREAKERS.map(([name]) => name))(
    "a step before the hold failing with %s",
    async (name) => {
      const failure = NET_BREAKERS.find(([label]) => label === name)?.[1];
      faults.beforeMint = () => {
        throw failure?.();
      };

      const response = await route.POST(freshPost());

      expect(response.status).toBe(503);
      expect(sentMails()).toEqual([]);
    },
  );
});

describe("the line writers, whatever they are handed", () => {
  it("writes a line field by field: a member a cast put on the object is not written, and an unknown event is not written at all", () => {
    writeSignUpLine({
      event: "hold-reply-lost",
      email: "someone@example.test",
      token: "secret-token",
    } as unknown as SignUpLine);
    writeSignUpLine({
      event: "something-else",
      email: "someone@example.test",
    } as unknown as SignUpLine);

    expect(output.signUpLines()).toEqual([{ event: "hold-reply-lost" }]);
    expect(output.linesWritten().join("")).not.toContain("someone@");
  });

  it("never throws and never writes more than the three fields, for any failure fast-check can make", () => {
    fc.assert(
      fc.property(
        fc.anything({ withNullPrototype: true, withBigInt: true }),
        fc.constantFrom("hold", "other"),
        (failure, stage) => {
          expect(() => {
            reportSubmissionFailure(stage, failure);
            reportAvailabilityUnanswerable({
              question: "sign-up-store",
              kind: "thrown",
              thrown: failure,
            });
          }).not.toThrow();
        },
      ),
      { numRuns: 200 },
    );
    for (const line of output.signUpLines()) {
      expect(Object.keys(line).length).toBeLessThanOrEqual(4);
      expect(typeof line.errorType === "string" ? line.errorType : "").toMatch(
        /^(|[A-Za-z][A-Za-z0-9]{0,63})$/,
      );
    }
    expect(SIGNUP_LOG_LABEL).toBe("[signup]");
  });

  it("holds no line about a request that was refused by a guard or a rule", async () => {
    await route.POST(freshPost({ companyName: "" }));
    await route.POST(submitPost(VALID_FORM, { body: "x".repeat(9000) }));

    expect(output.signUpLines()).toEqual([]);
    expect(pendingAfterTasks()).toBe(0);
    expect(senders.made).toEqual([]);
  });
});
