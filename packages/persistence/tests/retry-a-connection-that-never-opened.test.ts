// The failure is taken from the installed driver and Node's own sockets wherever it can be, because the predicate reads
// a chain (`sourceError`, `cause`, `errors`, `syscall`) that no type declares.
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";

import { NeonDbError, neon, neonConfig } from "@neondatabase/serverless";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NeonRateLimitStore } from "../src/neon-rate-limit-store.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  isTransientFailure,
  retryOnTransientFailure,
} from "../src/retry-on-transient-failure.js";
import { openScopedExecutor } from "../src/scoped-executor.js";

/** Never reached over the network: every test that uses it replaces `neonConfig.fetchFunction` first. */
const TEST_CONNECTION_STRING =
  "postgresql://user:password@ep-test-123456.eu-central-1.aws.neon.tech/lemnaria";
const LONGER_THAN_EVERY_BACKOFF_MS = 60_000;
const MAX_ATTEMPTS = 3;
const BUCKET_KEY = "a".repeat(64);
const WINDOW = {
  startsAt: new Date("2026-12-23T00:00:00.000Z"),
  endsAt: new Date("2026-12-24T00:00:00.000Z"),
};

function socketError(code: string, syscall: string): Error {
  return Object.assign(new Error(`${syscall} ${code}`), { code, syscall });
}

function gathered(errors: readonly unknown[]): AggregateError {
  return Object.assign(new AggregateError(errors), { code: "ETIMEDOUT" });
}

function driverErrorOver(cause: unknown): NeonDbError {
  const error = new NeonDbError(
    "Error connecting to database: TypeError: fetch failed",
  );
  error.sourceError = new TypeError("fetch failed", { cause });
  return error;
}

/** As CI logged it: some addresses time out and others have no route. */
function everyAddressFailedToConnect(): AggregateError {
  return gathered([
    socketError("ETIMEDOUT", "connect"),
    socketError("ENETUNREACH", "connect"),
  ]);
}

async function closedLoopbackPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function rejectionOf(promise: PromiseLike<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected a rejection");
}

let previousFetchFunction: unknown;

beforeEach(() => {
  previousFetchFunction = neonConfig.fetchFunction;
});

afterEach(() => {
  neonConfig.fetchFunction = previousFetchFunction;
  vi.useRealTimers();
});

describe("which connection failures are transient", () => {
  it.each([
    ["every address failing to connect", everyAddressFailedToConnect()],
    ["the one address failing to connect", socketError("ETIMEDOUT", "connect")],
  ])("%s is", (_name, cause) => {
    expect(isTransientFailure(driverErrorOver(cause))).toBe(true);
  });

  it.each([
    ["a connection reset while reading", socketError("ECONNRESET", "read")],
    ["a read that timed out", socketError("ETIMEDOUT", "read")],
    [
      "a gathering in which one connection had opened",
      gathered([
        socketError("ETIMEDOUT", "connect"),
        socketError("ECONNRESET", "read"),
      ]),
    ],
    ["a gathering of nothing", gathered([])],
    [
      "undici's own connect timeout",
      Object.assign(new Error("Connect Timeout Error"), {
        code: "UND_ERR_CONNECT_TIMEOUT",
      }),
    ],
    ["a failure with no cause", undefined],
  ])("%s is not", (_name, cause) => {
    expect(isTransientFailure(driverErrorOver(cause))).toBe(false);
  });

  it("the same socket failure outside the driver's own error is not", () => {
    const bare = new TypeError("fetch failed", {
      cause: everyAddressFailedToConnect(),
    });

    expect(isTransientFailure(bare)).toBe(false);
  });

  it("the error the driver builds over a real refused connection is", async () => {
    const port = await closedLoopbackPort();
    neonConfig.fetchFunction = () => fetch(`http://127.0.0.1:${String(port)}/`);

    const thrown = await rejectionOf(neon(TEST_CONNECTION_STRING)`select 1`);

    expect(thrown).toBeInstanceOf(NeonDbError);
    expect(isTransientFailure(thrown)).toBe(true);
  });
});

describe("a query whose connection never opened", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("is answered by the attempt that does connect", async () => {
    const runQuery = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(driverErrorOver(everyAddressFailedToConnect()))
      .mockResolvedValueOnce("rows");

    const answer = retryOnTransientFailure(runQuery);
    await vi.advanceTimersByTimeAsync(LONGER_THAN_EVERY_BACKOFF_MS);

    await expect(answer).resolves.toBe("rows");
    expect(runQuery).toHaveBeenCalledTimes(2);
  });

  it("reaches the caller as the driver's own error once every attempt has failed", async () => {
    const failure = driverErrorOver(everyAddressFailedToConnect());
    const runQuery = vi.fn(() => Promise.reject(failure));

    const thrown = rejectionOf(retryOnTransientFailure(runQuery));
    await vi.advanceTimersByTimeAsync(LONGER_THAN_EVERY_BACKOFF_MS);

    expect(await thrown).toBe(failure);
    expect(runQuery).toHaveBeenCalledTimes(MAX_ATTEMPTS);
  });

  it("is repeated for a rate-limit hit, which nothing has counted yet", async () => {
    let requests = 0;
    neonConfig.fetchFunction = () => {
      requests += 1;
      return requests === 1
        ? Promise.reject(
            new TypeError("fetch failed", {
              cause: everyAddressFailedToConnect(),
            }),
          )
        : Promise.resolve(
            Response.json({ results: [CONTEXT_REPLY, ONE_HIT_REPLY] }),
          );
    };
    const store = new NeonRateLimitStore(
      openScopedExecutor(parseOrganizationId(3), TEST_CONNECTION_STRING),
    );

    const hits = store.recordHits([{ key: BUCKET_KEY, window: WINDOW }]);
    await vi.advanceTimersByTimeAsync(LONGER_THAN_EVERY_BACKOFF_MS);

    await expect(hits).resolves.toEqual([1]);
    expect(requests).toBe(2);
  });
});

const TEXT_TYPE = 25;
const INTEGER_TYPE = 23;
/** The executor sends its context statement first, in the same transaction. */
const CONTEXT_REPLY = {
  command: "SELECT",
  rowCount: 0,
  rowAsArray: true,
  fields: [],
  rows: [],
};
const ONE_HIT_REPLY = {
  command: "INSERT",
  rowCount: 1,
  rowAsArray: true,
  fields: [
    { name: "bucket_key", dataTypeID: TEXT_TYPE },
    { name: "window_start", dataTypeID: TEXT_TYPE },
    { name: "hits", dataTypeID: INTEGER_TYPE },
  ],
  rows: [[BUCKET_KEY, WINDOW.startsAt.toISOString(), "1"]],
};
