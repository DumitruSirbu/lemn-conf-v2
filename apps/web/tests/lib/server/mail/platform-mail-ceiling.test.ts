import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  guardedByPlatformMailCeiling,
  MAIL_REFUSED_BY_PLATFORM_CEILING,
  PLATFORM_MAIL_CEILING_DEADLINE_MS,
} from "@/lib/server/mail/platform-mail-ceiling";
import type { MailMessage, MailOutcome } from "@/lib/server/mail/mail-sender";
import {
  ALL_LIMIT_POLICIES,
  E2E_MAIL_SENT_CEILING,
  MAIL_SENT_CEILING,
  PLATFORM_CEILINGS,
} from "@/lib/server/rate-limit/limit-policy";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import { currentPlatformCeilingStore } from "../../../support/platform-ceiling-store";
import { readSource } from "../server-source-support";

const judge = vi.hoisted(() => ({
  override: undefined as (() => Promise<never>) | undefined,
}));

// The real judge, unless a test makes it reject: the judge can throw on a request it was handed malformed, and the
// decorator must let the mail through when it does.
vi.mock(
  "@/lib/server/rate-limit/enforce-platform-ceiling",
  async (original) => {
    const actual =
      await original<
        typeof import("@/lib/server/rate-limit/enforce-platform-ceiling")
      >();
    return {
      ...actual,
      enforcePlatformCeiling: (
        ...args: Parameters<typeof actual.enforcePlatformCeiling>
      ) => judge.override?.() ?? actual.enforcePlatformCeiling(...args),
    };
  },
);

const NOON = new Date("2026-07-15T12:00:00Z");
const DIGEST_SECRET = "00".repeat(32);
const ENVIRONMENT = { DIGEST_SECRET };
const MESSAGE: MailMessage = {
  key: "lead/ref-1",
  subject: "A new request",
  text: "plain text",
  html: "<p>html</p>",
};
const ACCEPTED: MailOutcome = { ok: true };
const PROVIDER_REFUSAL: MailOutcome = { ok: false, kind: "busy", status: 503 };

function spiesOnTheConsole() {
  return {
    warn: vi.spyOn(console, "warn").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
    info: vi.spyOn(console, "info").mockImplementation(() => undefined),
    log: vi.spyOn(console, "log").mockImplementation(() => undefined),
  };
}

function innerSender(outcome: MailOutcome = ACCEPTED) {
  return vi.fn<(message: MailMessage) => Promise<MailOutcome>>(() =>
    Promise.resolve(outcome),
  );
}

function linesOf(console_: ReturnType<typeof spiesOnTheConsole>): unknown[] {
  return [
    ...console_.warn.mock.calls,
    ...console_.error.mock.calls,
    ...console_.info.mock.calls,
    ...console_.log.mock.calls,
  ].map((call: unknown[]) => call[1]);
}

async function sendTimes(
  times: number,
  send: (message: MailMessage) => Promise<MailOutcome>,
): Promise<MailOutcome[]> {
  const outcomes: MailOutcome[] = [];
  for (let sent = 0; sent < times; sent += 1)
    outcomes.push(await send(MESSAGE));
  return outcomes;
}

beforeEach(() => {
  judge.override = undefined;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("guardedByPlatformMailCeiling below the ceiling (M-1: Lemnaria's mail is unchanged)", () => {
  it("hands the inner sender the very message it was given, and answers the inner sender's outcome as it came", async () => {
    const console_ = spiesOnTheConsole();
    const inner = innerSender(PROVIDER_REFUSAL);

    const outcome = await guardedByPlatformMailCeiling(
      inner,
      ENVIRONMENT,
    )(MESSAGE);

    expect(inner).toHaveBeenCalledTimes(1);
    expect(inner.mock.calls[0]?.[0]).toBe(MESSAGE);
    expect(outcome).toBe(PROVIDER_REFUSAL);
    expect(linesOf(console_)).toEqual([]);
  });

  it("answers an acceptance the same way, and counts one hit in the platform's one mail bucket", async () => {
    spiesOnTheConsole();
    const inner = innerSender();

    const outcome = await guardedByPlatformMailCeiling(
      inner,
      ENVIRONMENT,
    )(MESSAGE);

    expect(outcome).toBe(ACCEPTED);
    const day = utcWindowOf(NOON, 1440);
    expect(await currentPlatformCeilingStore().totalsOfWindow(day, 0)).toEqual({
      buckets: 1,
      aboveFigure: 1,
      largestCount: 1,
    });
  });

  it("allows 400 mails in a UTC day, and the whole 400 reach the inner sender", async () => {
    spiesOnTheConsole();
    const inner = innerSender();

    const outcomes = await sendTimes(
      400,
      guardedByPlatformMailCeiling(inner, ENVIRONMENT),
    );

    expect(outcomes.every((outcome) => outcome === ACCEPTED)).toBe(true);
    expect(inner).toHaveBeenCalledTimes(400);
  });
});

describe("guardedByPlatformMailCeiling past the ceiling (D7, D9)", () => {
  async function sendPastTheCeiling() {
    const console_ = spiesOnTheConsole();
    const inner = innerSender();
    const send = guardedByPlatformMailCeiling(inner, ENVIRONMENT);
    await sendTimes(400, send);
    inner.mockClear();
    console_.warn.mockClear();
    return { console_, inner, send };
  }

  it("refuses the 401st mail as a spent quota, never calling the inner sender", async () => {
    const { inner, send } = await sendPastTheCeiling();

    const outcome = await send(MESSAGE);

    expect(outcome).toBe(MAIL_REFUSED_BY_PLATFORM_CEILING);
    expect(outcome).toEqual({ ok: false, kind: "quota-spent" });
    expect(inner).not.toHaveBeenCalled();
  });

  it("writes one line for a refusal, naming the ceiling and nothing else", async () => {
    const { console_, send } = await sendPastTheCeiling();

    await send(MESSAGE);

    expect(console_.warn).toHaveBeenCalledTimes(1);
    expect(linesOf(console_)).toEqual([
      { event: "platform-ceiling-refused", ceiling: MAIL_SENT_CEILING.name },
    ]);
  });

  it("keeps refusing for the rest of the UTC day, and counts anew in the next", async () => {
    const { inner, send } = await sendPastTheCeiling();

    expect(await send(MESSAGE)).toBe(MAIL_REFUSED_BY_PLATFORM_CEILING);
    expect(await send(MESSAGE)).toBe(MAIL_REFUSED_BY_PLATFORM_CEILING);
    vi.setSystemTime(new Date("2026-07-16T00:00:00Z"));
    expect(await send(MESSAGE)).toBe(ACCEPTED);
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it("counts the e2e twin's far higher figure under the flag as the suite sets it", async () => {
    spiesOnTheConsole();
    const inner = innerSender();
    const send = guardedByPlatformMailCeiling(inner, {
      ...ENVIRONMENT,
      LEMNARIA_E2E_RATE_LIMIT_POLICY: "1",
    });

    const outcomes = await sendTimes(401, send);

    expect(outcomes.at(-1)).toBe(ACCEPTED);
    expect(E2E_MAIL_SENT_CEILING.figure).toBeGreaterThan(401);
  });
});

describe("guardedByPlatformMailCeiling when the counter cannot answer (D8, W3-6)", () => {
  it("sends the mail when the counter rejects, with one line naming the ceiling and a closed cause and nothing of the failure", async () => {
    const console_ = spiesOnTheConsole();
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockRejectedValue(
      new Error("COUNTER-MARKER-6612 for lead@example.test"),
    );
    const inner = innerSender();

    const outcome = await guardedByPlatformMailCeiling(
      inner,
      ENVIRONMENT,
    )(MESSAGE);

    expect(outcome).toBe(ACCEPTED);
    expect(inner.mock.calls[0]?.[0]).toBe(MESSAGE);
    expect(console_.error).toHaveBeenCalledTimes(1);
    expect(linesOf(console_)).toEqual([
      {
        event: "platform-ceiling-unavailable",
        ceiling: MAIL_SENT_CEILING.name,
        cause: "store-failed",
      },
    ]);
    expect(JSON.stringify(linesOf(console_))).not.toMatch(
      /MARKER|example\.test/,
    );
  });

  it("sends the mail when the counter never answers, at the deadline and not before it", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOON);
    const console_ = spiesOnTheConsole();
    vi.spyOn(currentPlatformCeilingStore(), "recordHits").mockReturnValue(
      new Promise(() => undefined),
    );
    const inner = innerSender();

    const pending = guardedByPlatformMailCeiling(inner, ENVIRONMENT)(MESSAGE);
    await vi.advanceTimersByTimeAsync(PLATFORM_MAIL_CEILING_DEADLINE_MS - 1);
    expect(inner).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(await pending).toBe(ACCEPTED);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(PLATFORM_MAIL_CEILING_DEADLINE_MS).toBe(1000);
    expect(linesOf(console_)).toEqual([
      {
        event: "platform-ceiling-unavailable",
        ceiling: MAIL_SENT_CEILING.name,
        cause: "deadline-passed",
      },
    ]);
  });

  it("sends the mail when the judge itself rejects, however it came to", async () => {
    const console_ = spiesOnTheConsole();
    judge.override = () => Promise.reject(new Error("JUDGE-MARKER-0041"));
    const inner = innerSender();

    const outcome = await guardedByPlatformMailCeiling(
      inner,
      ENVIRONMENT,
    )(MESSAGE);

    expect(outcome).toBe(ACCEPTED);
    expect(linesOf(console_)).toEqual([
      {
        event: "platform-ceiling-unavailable",
        ceiling: MAIL_SENT_CEILING.name,
        cause: "judgement-failed",
      },
    ]);
    expect(JSON.stringify(linesOf(console_))).not.toContain("MARKER");
  });

  it("sends the mail when the judge throws before it returns a promise", async () => {
    spiesOnTheConsole();
    judge.override = () => {
      throw new Error("JUDGE-MARKER-0042");
    };
    const inner = innerSender();

    expect(
      await guardedByPlatformMailCeiling(inner, ENVIRONMENT)(MESSAGE),
    ).toBe(ACCEPTED);
  });

  it("sends the mail when there is no digest secret, naming the cause", async () => {
    const console_ = spiesOnTheConsole();
    const inner = innerSender();

    const outcome = await guardedByPlatformMailCeiling(inner, {})(MESSAGE);

    expect(outcome).toBe(ACCEPTED);
    expect(linesOf(console_)).toEqual([
      {
        event: "platform-ceiling-unavailable",
        ceiling: MAIL_SENT_CEILING.name,
        cause: "digester-unusable",
      },
    ]);
  });

  it("sends the mail when the e2e flag stands beside CLIENT_NETWORK_SOURCE, since no ceiling can be chosen, and counts nothing", async () => {
    const console_ = spiesOnTheConsole();
    const inner = innerSender();
    const send = guardedByPlatformMailCeiling(inner, {
      ...ENVIRONMENT,
      LEMNARIA_E2E_RATE_LIMIT_POLICY: "1",
      CLIENT_NETWORK_SOURCE: "vercel",
    });

    const outcomes = await sendTimes(401, send);

    expect(outcomes.every((outcome) => outcome === ACCEPTED)).toBe(true);
    expect(linesOf(console_)[0]).toEqual({
      event: "platform-ceiling-unavailable",
      ceiling: "none",
      cause: "policy-misconfigured",
    });
    expect(
      await currentPlatformCeilingStore().totalsOfWindow(
        utcWindowOf(NOON, 1440),
        0,
      ),
    ).toEqual({ buckets: 0, aboveFigure: 0, largestCount: 0 });
  });

  it("sends the mail when reading the environment itself throws", async () => {
    const console_ = spiesOnTheConsole();
    const hostile = new Proxy(
      {},
      {
        has: () => {
          throw new Error("ENVIRONMENT-MARKER-3");
        },
        getOwnPropertyDescriptor: () => {
          throw new Error("ENVIRONMENT-MARKER-3");
        },
        get: () => {
          throw new Error("ENVIRONMENT-MARKER-3");
        },
      },
    );
    const inner = innerSender();

    const outcome = await guardedByPlatformMailCeiling(inner, hostile)(MESSAGE);

    expect(outcome).toBe(ACCEPTED);
    expect(linesOf(console_)).toEqual([
      {
        event: "platform-ceiling-unavailable",
        ceiling: "none",
        cause: "judgement-failed",
      },
    ]);
  });

  it("still sends the mail when the console itself throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("the transport is down");
    });
    const inner = innerSender();

    expect(await guardedByPlatformMailCeiling(inner, {})(MESSAGE)).toBe(
      ACCEPTED,
    );
  });
});

describe("what the two lines name", () => {
  it("is a ceiling of PLATFORM_CEILINGS or none, never a policy's name, whichever way the line came about", async () => {
    const console_ = spiesOnTheConsole();
    const scenarios = [
      guardedByPlatformMailCeiling(innerSender(), {}),
      guardedByPlatformMailCeiling(innerSender(), {
        ...ENVIRONMENT,
        LEMNARIA_E2E_RATE_LIMIT_POLICY: "1",
        CLIENT_NETWORK_SOURCE: "vercel",
      }),
    ];
    const full = guardedByPlatformMailCeiling(innerSender(), ENVIRONMENT);
    await sendTimes(401, full);
    for (const send of scenarios) await send(MESSAGE);

    const lines = linesOf(console_) as { ceiling: string }[];
    const allowedNames = new Set([
      "none",
      ...PLATFORM_CEILINGS.map(({ name }) => name),
    ]);
    const policyNames = new Set(ALL_LIMIT_POLICIES.map(({ name }) => name));
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const { ceiling } of lines) {
      expect(allowedNames.has(ceiling)).toBe(true);
      expect(policyNames.has(ceiling)).toBe(false);
    }
  });

  it("holds no organization, recipient, key, subject or text, only an event, a ceiling and a closed cause", async () => {
    const console_ = spiesOnTheConsole();
    const customerMessage = {
      ...MESSAGE,
      recipient: "customer@example.test",
    };
    const send = guardedByPlatformMailCeiling(innerSender(), ENVIRONMENT);
    await sendTimes(400, send);
    await send(customerMessage);
    await guardedByPlatformMailCeiling(innerSender(), {})(customerMessage);

    const lines = linesOf(console_) as Record<string, unknown>[];
    expect(lines.map((line) => Object.keys(line).sort())).toEqual([
      ["ceiling", "event"],
      ["cause", "ceiling", "event"],
    ]);
    expect(JSON.stringify(lines)).not.toMatch(
      /organization|customer@|lead\/ref|A new request|plain text/i,
    );
  });
});

describe("the decorator is a pass-through for what is not the ceiling's business", () => {
  it("lets a message that cannot be sent reach the inner sender, which refuses it unsent as it always did", async () => {
    spiesOnTheConsole();
    const unsendable = { ...MESSAGE, key: "not sendable" };
    const inner = innerSender({ ok: false, kind: "refused" });

    const outcome = await guardedByPlatformMailCeiling(
      inner,
      ENVIRONMENT,
    )(unsendable);

    expect(inner.mock.calls[0]?.[0]).toBe(unsendable);
    expect(outcome).toEqual({ ok: false, kind: "refused" });
  });
});

describe("platform-mail-ceiling.ts, read as source", () => {
  const code = readSource("lib/server/mail/platform-mail-ceiling.ts").replace(
    /\/\*[\s\S]*?\*\/|\/\/.*$/gm,
    "",
  );

  it("reads source: writes its lines in one place, and reads no figure, no policy and no organization", () => {
    expect(code.match(/\bconsole\b/g)).toHaveLength(2);
    expect(code).not.toMatch(
      /effectiveFigureOf|ALL_LIMIT_POLICIES|isOwnPolicy|organization|\.figure\b|_FIGURE\b/i,
    );
  });

  it("reads source: names no process environment and no request", () => {
    expect(code).not.toMatch(/process\.env|NODE_ENV|headers\(/);
  });
});
