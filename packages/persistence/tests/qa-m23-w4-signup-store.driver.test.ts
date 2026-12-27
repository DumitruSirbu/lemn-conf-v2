import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonPublicSignUpStore } from "../src/neon-public-sign-up-store.js";
import { SignUpStoreError } from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  FAKE_HOST,
  FAKE_MARKERS,
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";

/**
 * Adversarial QA of M23 W4 early (`NeonPublicSignUpStore`), over the REAL Neon driver and a stubbed global `fetch`:
 * what the developer's mocked-driver file cannot show is whether the driver, the opener or the retry helper sends a hold
 * twice, which URL the driver is asked to open, and what its own errors carry. No socket is ever opened: `fetch` is
 * replaced, and every host ends in `.invalid`.
 */

interface FetchCall {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

type Reply = (call: FetchCall) => Response | Promise<Response>;

const SLUG = "qa-driver-slug";
const DISPLAY_NAME = "Qa Driver Kitchens";
const ADDRESS = "visitor.driver@example.test";
const ADDRESS_NORMAL_FORM = "normal.driver@example.test";
const TOKEN_HASH = "cd".repeat(32);
const ROW_VALUES: readonly string[] = [
  SLUG,
  DISPLAY_NAME,
  ADDRESS,
  ADDRESS_NORMAL_FORM,
  TOKEN_HASH,
];
const LEAK_MARKERS: readonly string[] = [...ROW_VALUES, ...FAKE_MARKERS];
const BACKOFF_PAST_ALL_MS = 5_000;
const HOLD_STATEMENT = "insert into organization_signups";
/** The driver derives its endpoint from the connection string: `api.` and the host without its first label. */
const DRIVER_ENDPOINT_HOST = "api.invalid";

function signUp(): NewSignUp {
  return {
    id: "qaDriverSignUpId00001",
    tokenHash: TOKEN_HASH,
    slug: SLUG,
    displayName: DISPLAY_NAME,
    email: ADDRESS,
    emailNormalForm: ADDRESS_NORMAL_FORM,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
  };
}

const calls: FetchCall[] = [];
let firstHoldReply: Reply | undefined;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status });
}

function resultOf(
  columns: Record<string, { readonly oid: number; readonly text: string }>,
): unknown {
  const names = Object.keys(columns);
  return {
    fields: names.map((name) => ({
      name,
      dataTypeID: columns[name]?.oid,
    })),
    rows: [names.map((name) => columns[name]?.text)],
  };
}

const HELD_BATCH = {
  results: [
    { fields: [], rows: [] },
    resultOf({ stored: { oid: 23, text: "1" } }),
  ],
};
const NAME_IS_HELD = resultOf({ is_held: { oid: 16, text: "t" } });

function isHoldCall(call: FetchCall): boolean {
  return call.body.includes(HOLD_STATEMENT);
}

/** A success for whatever is asked: what a repeated send would meet if the store sent one. */
function successFor(call: FetchCall): Response {
  if (isHoldCall(call)) return jsonResponse(HELD_BATCH);
  if (call.body.includes("is_held")) return jsonResponse(NAME_IS_HELD);
  return jsonResponse(resultOf({ removed: { oid: 23, text: "0" } }));
}

function stubFetch(): void {
  vi.stubGlobal(
    "fetch",
    async (
      url: string | URL,
      init: { headers: Record<string, string>; body: string },
    ): Promise<Response> => {
      const call: FetchCall = {
        url: String(url),
        headers: init.headers,
        body: init.body,
      };
      const isFirstHold = isHoldCall(call) && !calls.some(isHoldCall);
      calls.push(call);
      if (isFirstHold && firstHoldReply !== undefined)
        return firstHoldReply(call);
      return successFor(call);
    },
  );
}

function stubFetchWith(handler: (call: FetchCall) => Response): void {
  vi.stubGlobal(
    "fetch",
    (url: string, init: { body: string }): Promise<Response> => {
      const call: FetchCall = { url, headers: {}, body: init.body };
      calls.push(call);
      return Promise.resolve(handler(call));
    },
  );
}

function holdCalls(): FetchCall[] {
  return calls.filter(isHoldCall);
}

async function settledAfterBackoffs<Value>(
  pending: Promise<Value>,
): Promise<Value> {
  pending.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(BACKOFF_PAST_ALL_MS);
  return pending;
}

async function rejectionOf(pending: Promise<unknown>): Promise<unknown> {
  pending.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(BACKOFF_PAST_ALL_MS);
  try {
    await pending;
  } catch (error) {
    return error;
  }
  return undefined;
}

function store(): NeonPublicSignUpStore {
  return new NeonPublicSignUpStore(WELL_FORMED_UNREACHABLE_VALUE);
}

beforeEach(() => {
  calls.length = 0;
  firstHoldReply = undefined;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  stubFetch();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** A reply that echoes the request, as a driver or a proxy may: the row's values and the connection string. */
function echoOf(call: FetchCall): string {
  return `${call.body} ${call.headers["Neon-Connection-String"] ?? ""}`;
}

/** Failures after which a hold may have landed or will fail the same: none of them is repeated. */
const FAILED_FIRST_SENDS: readonly (readonly [string, Reply])[] = [
  [
    "an empty body with status 200 (the empty-reply failure)",
    () => new Response("", { status: 200 }),
  ],
  ["an empty body with status 400", () => new Response("", { status: 400 })],
  [
    "a 200 body cut mid-JSON",
    () => new Response('{"results":[{"fields":[', { status: 200 }),
  ],
  ["a 200 whose results are null", () => jsonResponse({ results: null })],
  [
    "a 400 whose body is not JSON",
    (call) => new Response(`Bad request ${echoOf(call)}`, { status: 400 }),
  ],
  [
    "a 502 gateway page that echoes the request",
    (call) => new Response(`<html>${echoOf(call)}</html>`, { status: 502 }),
  ],
  [
    "a 400 check violation that echoes the failing row",
    (call) =>
      jsonResponse(
        {
          message: `new row violates check constraint; Failing row contains (${echoOf(call)})`,
          code: "23514",
          detail: echoOf(call),
        },
        400,
      ),
  ],
  [
    "a fetch that rejects with an error echoing the body and the URL",
    (call) => {
      throw new TypeError(`fetch failed ${echoOf(call)}`, {
        cause: Object.assign(
          new Error(`connect ECONNREFUSED ${echoOf(call)}`),
          {
            code: "ECONNREFUSED",
          },
        ),
      });
    },
  ],
];

describe("a hold over the real driver is sent exactly once after any failure but a cold start", () => {
  it.each(FAILED_FIRST_SENDS)(
    "after %s: one hold POST, a typed error and no value in it",
    async (_label, reply) => {
      firstHoldReply = reply;

      const failure = await rejectionOf(store().holdName(signUp()));

      expect(holdCalls()).toHaveLength(1);
      expect(failure).toBeInstanceOf(SignUpStoreError);
      expect((failure as SignUpStoreError).operation).toBe("hold a name");
      expect(markersFoundOn(failure, LEAK_MARKERS)).toEqual([]);
      expect(JSON.stringify(failure)).not.toMatch(
        new RegExp(LEAK_MARKERS.join("|")),
      );
      expect(String(failure)).not.toMatch(new RegExp(LEAK_MARKERS.join("|")));
    },
  );

  it("sends the two statements in one POST, the delete before the insert, and nothing else", async () => {
    const outcome = await store().holdName(signUp());

    expect(outcome).toBe("held");
    expect(calls).toHaveLength(1);
    const [call] = calls;
    const { queries } = JSON.parse(call?.body ?? "{}") as {
      queries: { query: string; params: unknown[] }[];
    };
    expect(queries).toHaveLength(2);
    expect(queries[0]?.query).toMatch(/^\s*delete from organization_signups/);
    expect(queries[1]?.query).toContain(HOLD_STATEMENT);
    expect(queries[0]?.params).toEqual([SLUG]);
  });

  it("after a unique violation asks the name once as a lone read, and still sent the hold once", async () => {
    firstHoldReply = (call) =>
      jsonResponse(
        { message: `duplicate key ${echoOf(call)}`, code: "23505" },
        400,
      );

    const outcome = await settledAfterBackoffs(store().holdName(signUp()));

    expect(outcome).toBe("already-held");
    expect(holdCalls()).toHaveLength(1);
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body).toContain("is_held");
    expect(calls[1]?.body).not.toContain(TOKEN_HASH);
    expect(calls[1]?.body).not.toContain(ADDRESS);
  });

  it("after a unique violation whose name check meets a cold start, the check alone is repeated and the hold is not", async () => {
    let checkReplies = 0;
    stubFetchWith((call) => {
      if (isHoldCall(call)) {
        return jsonResponse({ message: "duplicate key", code: "23505" }, 400);
      }
      checkReplies += 1;
      return checkReplies === 1
        ? new Response('{"message":"no compute","neon:retryable":true}', {
            status: 500,
          })
        : jsonResponse(NAME_IS_HELD);
    });

    const outcome = await settledAfterBackoffs(store().holdName(signUp()));

    expect(outcome).toBe("already-held");
    expect(holdCalls()).toHaveLength(1);
    expect(calls).toHaveLength(3);
  });
});

function coldStartRefusalOf(call: FetchCall): Response {
  return new Response(
    `{"message":"Couldn't connect to compute node ${echoOf(call)}","neon:retryable":true}`,
    { status: 500 },
  );
}

describe("a hold over the real driver meets a cold start", () => {
  it("repeats the hold once, and the success after the refusal is held, in two hold POSTs", async () => {
    firstHoldReply = coldStartRefusalOf;

    const outcome = await settledAfterBackoffs(store().holdName(signUp()));

    expect(outcome).toBe("held");
    expect(holdCalls()).toHaveLength(2);
  });

  it("that never lifts is the typed error after three hold POSTs and no more, with no value in it", async () => {
    stubFetchWith((call) => coldStartRefusalOf(call));

    const failure = await rejectionOf(store().holdName(signUp()));

    expect(holdCalls()).toHaveLength(3);
    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect((failure as SignUpStoreError).operation).toBe("hold a name");
    expect(markersFoundOn(failure, LEAK_MARKERS)).toEqual([]);
  });
});

describe("the URL the real driver is asked to open", () => {
  it("is the handed-in connection string's own host, over https, at the query path, for each of the three calls", async () => {
    const instance = store();

    await instance.holdName(signUp());
    await instance.isNameHeld(SLUG);
    await instance.pruneExpired();

    expect(calls).toHaveLength(3);
    for (const call of calls) {
      const url = new URL(call.url);
      expect([url.protocol, url.hostname, url.pathname]).toEqual([
        "https:",
        DRIVER_ENDPOINT_HOST,
        "/sql",
      ]);
      expect(call.headers["Neon-Connection-String"]).toBe(
        WELL_FORMED_UNREACHABLE_VALUE,
      );
    }
  });

  it("is DATABASE_URL's value when none is handed in, and the handed-in value beats DATABASE_URL", async () => {
    const otherUrl = WELL_FORMED_UNREACHABLE_VALUE.replace(
      FAKE_HOST,
      "x.other-8b.invalid",
    );
    vi.stubEnv("DATABASE_URL", otherUrl);

    await new NeonPublicSignUpStore().isNameHeld(SLUG);
    await store().isNameHeld(SLUG);

    expect(calls.map((call) => new URL(call.url).hostname)).toEqual([
      "api.other-8b.invalid",
      DRIVER_ENDPOINT_HOST,
    ]);
    expect(calls.map((call) => call.headers["Neon-Connection-String"])).toEqual(
      [otherUrl, WELL_FORMED_UNREACHABLE_VALUE],
    );
  });

  it("is never asked when the string is refused: an empty string handed in does not fall back to DATABASE_URL", async () => {
    vi.stubEnv("DATABASE_URL", WELL_FORMED_UNREACHABLE_VALUE);

    const failure = await rejectionOf(
      new NeonPublicSignUpStore("").holdName(signUp()),
    );

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect(calls).toHaveLength(0);
  });

  it("is never asked for a string the HTTP header cannot carry, and nothing of it is in the error", async () => {
    const wrapped = WELL_FORMED_UNREACHABLE_VALUE.replace("@", "\n@");

    const failure = await rejectionOf(
      new NeonPublicSignUpStore(wrapped).isNameHeld(SLUG),
    );

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect(calls).toHaveLength(0);
    expect(markersFoundOn(failure, FAKE_MARKERS)).toEqual([]);
  });
});

describe("a read over the real driver is repeated after a transient failure, and a violation is not a transient one", () => {
  it("repeats a name check after a cold start and after an empty reply, and answers the repeat", async () => {
    let sends = 0;
    stubFetchWith(() => {
      sends += 1;
      if (sends === 1) {
        return new Response('{"message":"no compute","neon:retryable":true}', {
          status: 500,
        });
      }
      if (sends === 2) return new Response("", { status: 200 });
      return jsonResponse(NAME_IS_HELD);
    });

    const pending = store().isNameHeld(SLUG);
    await vi.advanceTimersByTimeAsync(BACKOFF_PAST_ALL_MS);

    expect(await pending).toBe(true);
    expect(calls).toHaveLength(3);
  });

  it("does not repeat a name check that Postgres refused", async () => {
    stubFetchWith(() =>
      jsonResponse({ message: "permission denied", code: "42501" }, 400),
    );

    const failure = await rejectionOf(store().isNameHeld(SLUG));

    expect(failure).toBeInstanceOf(SignUpStoreError);
    expect((failure as Error).cause).toEqual({
      name: "NeonDbError",
      code: "42501",
    });
    expect(calls).toHaveLength(1);
  });
});
