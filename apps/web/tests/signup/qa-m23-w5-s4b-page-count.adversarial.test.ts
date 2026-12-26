// M23 W5-S4b, adversarial QA: the form page's read count (plan section 5 first row, A7, the S4b "as built" note): counted
// only where `CLIENT_NETWORK_SOURCE` names a source, a counter that fails, hangs or throws never keeps the page from being
// served, a refusal is told only when its wait can be, and a line is written once for a process and holds no personal
// value. Each test starts from fresh modules, because "once for a process" is module state.
import { NextRequest } from "next/server";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import { SIGNUP_PAGE_BY_BLOCK_CEILING } from "../../src/lib/server/rate-limit/limit-policy";
import { countingDirectory } from "../lib/server/organization/directory-for-tests";
import { currentPlatformCeilingStore } from "../support/platform-ceiling-store";
import {
  APPLICATION_DATABASE_PLACEHOLDER,
  baselineDirectory,
  PROVISIONING_DATABASE_PLACEHOLDER,
  SIGNUP_HOST_VALUE,
  TENANT_APEX_VALUE,
  useBaselineDirectoryAndSettings,
} from "../support/signup-surface-baseline";

const FIGURE = SIGNUP_PAGE_BY_BLOCK_CEILING.figure;
const NETWORK = "192.0.2.77";
const FROM_NETWORK = { "x-forwarded-for": NETWORK };

type Proxy = typeof import("../../src/proxy").proxy;
let proxy: Proxy;
let platformStore: ReturnType<typeof currentPlatformCeilingStore>;
let warnings: unknown[][];
let unhandled: unknown[];
const noteUnhandled = (reason: unknown) => {
  unhandled.push(reason);
};

beforeEach(async () => {
  vi.resetModules();
  const world = await import("../support/request-world");
  useBaselineDirectoryAndSettings();
  world.useOrganizationDirectory(countingDirectory(baselineDirectory()));
  ({ proxy } = await import("../../src/proxy"));
  platformStore = currentPlatformCeilingStore();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
  vi.stubEnv("DIGEST_SECRET", "00".repeat(32));
  vi.stubEnv("PLATFORM_SIGNUP_HOST", SIGNUP_HOST_VALUE);
  vi.stubEnv("TENANT_APEX", TENANT_APEX_VALUE);
  vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE_PLACEHOLDER);
  vi.stubEnv("PROVISIONING_DATABASE_URL", PROVISIONING_DATABASE_PLACEHOLDER);
  warnings = [];
  for (const method of ["warn", "error", "info", "log"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      warnings.push(args);
    });
  }
  unhandled = [];
  process.on("unhandledRejection", noteUnhandled);
});

afterEach(() => {
  process.off("unhandledRejection", noteUnhandled);
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function read(
  path = "/ro/signup",
  {
    method = "GET",
    headers = FROM_NETWORK,
    host = SIGNUP_HOST_VALUE,
  }: { method?: string; headers?: Record<string, string>; host?: string } = {},
) {
  return proxy(
    new NextRequest(`https://${host}${path}`, {
      method,
      headers: { host, ...headers },
    }),
  );
}

const signUpLines = () => warnings.filter(([label]) => label === "[signup]");
const everythingWritten = () => JSON.stringify(warnings);

describe("counted only where a network source is named", () => {
  it("answers with the response itself, not a promise, and counts nothing, when no source is named", () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", undefined);
    const recorded = vi.spyOn(platformStore, "recordHits");

    const answer = read();

    expect(answer).not.toBeInstanceOf(Promise);
    expect((answer as Response).status).toBe(200);
    expect(recorded).not.toHaveBeenCalled();
  });

  it.each(["", "cloudflare", "VERCEL", "x-forwarded-for", "1"])(
    "serves the page and never refuses it when the source is misconfigured as %j, with one line and no value in it",
    async (value) => {
      vi.stubEnv("CLIENT_NETWORK_SOURCE", value);

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const answer = await read();
        expect(answer.status).toBe(200);
      }

      expect(signUpLines().length).toBeLessThanOrEqual(1);
      expect(everythingWritten()).not.toContain(NETWORK);
      expect(everythingWritten()).not.toContain(SIGNUP_HOST_VALUE);
    },
  );

  it("counts one hit for each served read of the form, whatever the method or the router's headers, and none for anything else", async () => {
    const recorded = vi.spyOn(platformStore, "recordHits");
    const served: [string, Record<string, string>][] = [
      ["GET", {}],
      ["HEAD", {}],
      ["POST", {}],
      ["OPTIONS", {}],
      ["GET", { rsc: "1" }],
      ["GET", { rsc: "1", "next-router-prefetch": "1" }],
      ["GET", { purpose: "prefetch" }],
    ];
    for (const [method, headers] of served) {
      await read("/ro/signup", {
        method,
        headers: { ...FROM_NETWORK, ...headers },
      });
    }
    expect(recorded).toHaveBeenCalledTimes(served.length);
    recorded.mockClear();

    await read("/ru/signup");
    await read("/ro/signup/verify/x");
    await read("/ro/signup/");
    await read("/api/signup/availability", { method: "POST" });
    await read("/ro/signup", { host: "acme.tenants.example" });

    expect(recorded).not.toHaveBeenCalled();
  });

  it("keeps the count to the network block: addresses of one /24 share it, another block does not", async () => {
    const same = ["192.0.2.1", "192.0.2.200", "192.0.2.77"];
    for (let attempt = 0; attempt < FIGURE; attempt += 1) {
      await read("/ro/signup", {
        headers: { "x-forwarded-for": same[attempt % 3] ?? "" },
      });
    }

    const refused = await read("/ro/signup", {
      headers: { "x-forwarded-for": "192.0.2.5" },
    });
    const other = await read("/ro/signup", {
      headers: { "x-forwarded-for": "198.51.100.5" },
    });

    expect(refused.status).toBe(429);
    expect(other.status).toBe(200);
  });

  it.each([
    ["no address", {}],
    ["an empty address", { "x-forwarded-for": "" }],
    ["text", { "x-forwarded-for": "not-an-address" }],
    ["an impossible address", { "x-forwarded-for": "999.999.999.999" }],
    ["a list", { "x-forwarded-for": "198.51.100.1, 203.0.113.9" }],
    ["an IPv6 address", { "x-forwarded-for": "2001:db8::1" }],
    ["a long header", { "x-forwarded-for": "9".repeat(5000) }],
  ])(
    "serves the page for %s, counted somewhere and never a 500",
    async (_label, headers) => {
      const answer = await read("/ro/signup", { headers });

      expect(answer.status).toBe(200);
      expect(answer.headers.get("x-middleware-next")).toBe("1");
    },
  );
});

describe("a counter that fails", () => {
  const FAILURES: readonly [
    string,
    (store: typeof platformStore) => MockInstance,
  ][] = [
    [
      "rejects",
      (store) =>
        vi
          .spyOn(store, "recordHits")
          .mockRejectedValue(new Error("secret quoted: 192.0.2.77")),
    ],
    [
      "throws before it returns",
      (store) =>
        vi.spyOn(store, "recordHits").mockImplementation(() => {
          throw new Error("secret quoted: 192.0.2.77");
        }),
    ],
    [
      "answers nothing for the bucket",
      (store) => vi.spyOn(store, "recordHits").mockResolvedValue([]),
    ],
    [
      "answers a count that is not a number",
      (store) => vi.spyOn(store, "recordHits").mockResolvedValue([Number.NaN]),
    ],
    [
      "answers a negative count",
      (store) => vi.spyOn(store, "recordHits").mockResolvedValue([-1]),
    ],
    [
      "answers a count of the wrong type",
      (store) =>
        vi
          .spyOn(store, "recordHits")
          .mockResolvedValue(["many"] as unknown as number[]),
    ],
  ];

  it.each(FAILURES)(
    "serves the page every time when it %s, writes each line once, and quotes nothing",
    async (_label, fail) => {
      const counter = fail(platformStore);

      for (let attempt = 0; attempt < 25; attempt += 1) {
        const answer = await read();
        expect(answer.status, `read ${String(attempt)}`).toBe(200);
        expect(answer.headers.get("x-middleware-next")).toBe("1");
      }

      expect(counter).toHaveBeenCalled();
      const lines = signUpLines();
      const events = lines.map(
        ([, fields]) => (fields as { event: string }).event,
      );
      expect(new Set(events).size).toBe(events.length);
      expect(everythingWritten()).not.toContain("secret quoted");
      expect(everythingWritten()).not.toContain(NETWORK);
      expect(everythingWritten()).not.toContain(SIGNUP_HOST_VALUE);
      expect(unhandled).toEqual([]);
    },
  );

  it("serves the page, within the read deadline, when the counter never answers, and leaks no rejection later", async () => {
    // The counter's module is loaded by the first read, in real time; the deadline starts once it is loaded.
    await read();
    vi.useFakeTimers();
    vi.spyOn(platformStore, "recordHits").mockImplementation(
      () => new Promise(() => undefined),
    );

    const pending = read();
    await vi.advanceTimersByTimeAsync(299);
    let isDone = false;
    void Promise.resolve(pending).then(() => {
      isDone = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(isDone).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    const answer = await pending;
    await vi.advanceTimersByTimeAsync(10_000);

    expect(answer.status).toBe(200);
    expect(answer.headers.get("x-middleware-next")).toBe("1");
    expect(signUpLines().length).toBeLessThanOrEqual(2);
    expect(everythingWritten()).not.toContain(NETWORK);
    expect(unhandled).toEqual([]);
  });

  it("serves the page when the digest key is missing, with no key or address in a line", async () => {
    vi.stubEnv("DIGEST_SECRET", undefined);

    const answer = await read();

    expect(answer.status).toBe(200);
    expect(everythingWritten()).not.toContain(NETWORK);
  });

  it("serves the page when the counter's module cannot be loaded and when it throws on the call itself, forgetting a failed import", async () => {
    vi.doMock("@/lib/server/rate-limit/signup-page-count", () => {
      throw new SyntaxError("cannot load");
    });
    const first = await (
      await import("../../src/proxy")
    ).proxy(
      new NextRequest(`https://${SIGNUP_HOST_VALUE}/ro/signup`, {
        headers: { host: SIGNUP_HOST_VALUE, ...FROM_NETWORK },
      }),
    );
    vi.resetModules();
    vi.doMock("@/lib/server/rate-limit/signup-page-count", () => ({
      refusalOfSignUpPageRead: () => {
        throw new RangeError("synchronous");
      },
    }));
    const second = await (
      await import("../../src/proxy")
    ).proxy(
      new NextRequest(`https://${SIGNUP_HOST_VALUE}/ro/signup`, {
        headers: { host: SIGNUP_HOST_VALUE, ...FROM_NETWORK },
      }),
    );
    vi.doUnmock("@/lib/server/rate-limit/signup-page-count");

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(unhandled).toEqual([]);
  });
});

describe("a refusal", () => {
  async function useUpTheAllowance(): Promise<void> {
    for (let attempt = 0; attempt < FIGURE; attempt += 1) await read();
  }

  it("is the 429 page with a Retry-After that is a whole number inside the window, the form's own headers and no echo of the request", async () => {
    await useUpTheAllowance();

    const refused = await read();

    expect(refused.status).toBe(429);
    expect(refused.headers.get("x-middleware-next")).toBeNull();
    const wait = refused.headers.get("retry-after") ?? "";
    expect(wait).toMatch(/^\d+$/);
    expect(Number(wait)).toBeGreaterThanOrEqual(1);
    expect(Number(wait)).toBeLessThanOrEqual(3600);
    expect(refused.headers.get("cache-control")).toContain("no-store");
    expect(refused.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    const body = await refused.text();
    expect(body).not.toContain(NETWORK);
    expect(body).not.toContain(SIGNUP_HOST_VALUE);
  });

  it("does not turn a refusal of one block into a refusal of the next read of a block that is not past its figure", async () => {
    await useUpTheAllowance();
    await read();

    const other = await read("/ro/signup", {
      headers: { "x-forwarded-for": "198.51.100.5" },
    });

    expect(other.status).toBe(200);
  });

  it("is not given to the Russian twin's redirect, to a handler or to a path that is not listed", async () => {
    await useUpTheAllowance();

    expect((await read("/ru/signup")).status).toBe(307);
    expect((await read("/api/signup/submit", { method: "POST" })).status).toBe(
      200,
    );
    expect((await read("/ro/signup/x")).status).toBe(404);
  });
});
