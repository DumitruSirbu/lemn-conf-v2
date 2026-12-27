import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";
import { utcWindowOf } from "@/lib/server/rate-limit/utc-window";

import { GET } from "../../../../../src/app/api/cron/prune-rate-limits/route";
import {
  ACME,
  BETA,
  directoryWithFallback,
  directoryOfLemnariaAlone,
  LEMNARIA,
  SUSPENDED,
} from "../../../../lib/server/organization/directory-for-tests";
import { currentPlatformCeilingStore } from "../../../../support/platform-ceiling-store";
import { useOrganizationDirectory } from "../../../../support/request-world";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";

// This file is about the route over the REAL wiring module: the setup's fake of it is taken away, and the persistence
// package's `NeonPublicSignUpStore` is replaced by a constructor that counts and answers one delegating store, so what
// the wiring module does with the class (when it builds it, whether it keeps a failure) is real and what the store
// answers is this file's to script.
vi.unmock("@/lib/server/signup/signup-services");

interface ScriptedStore {
  pruneExpired: () => Promise<number>;
}

const world = vi.hoisted(() => ({
  constructions: 0,
  constructFailure: undefined as { readonly thrown: unknown } | undefined,
  scripted: undefined as unknown as { pruneExpired: () => Promise<number> },
  delegate: undefined as unknown as { pruneExpired: () => Promise<number> },
}));

vi.mock("@lemnaria/persistence", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("@lemnaria/persistence")>();
  const withJobStores = (
    await import("../../../../support/fake-job-rate-limit-stores")
  ).withFakeJobRateLimitStores(original);
  function ScriptedPublicSignUpStore() {
    world.constructions += 1;
    if (world.constructFailure !== undefined) {
      throw world.constructFailure.thrown;
    }
    return world.delegate;
  }
  return { ...withJobStores, NeonPublicSignUpStore: ScriptedPublicSignUpStore };
});

const persistenceAsItIs = await vi.importActual<
  typeof import("@lemnaria/persistence")
>("@lemnaria/persistence");

world.delegate = { pruneExpired: () => world.scripted.pruneExpired() };
const constructionsWhenTheRouteWasImported = world.constructions;

const CRON_SECRET = "cron-secret-for-tests-4417";
const NOW = new Date("2026-10-09T03:30:00.000Z");
const HOUR_MS = 3_600_000;
const COUNTERS_CODE = "RATE_LIMIT_PRUNE_FAILED";
const SIGNUP_CODE = "SIGNUP_PRUNE_FAILED";
const SIGNUP_ROWS_REMOVED = 3;
const MARKER = "PERSONAL-MARKER-8842";
const SIGNUP_LINE = [
  "[signup]",
  { event: "signup-prune-failed", removedAtLeast: 0 },
];

interface NightBody {
  status: string;
  errorCode?: string;
  removedAtLeast: number;
  organizations: {
    organizationId: number;
    status: string;
    removedAtLeast: number;
    failureCause?: string;
  }[];
  platform: { status: string; removedAtLeast: number };
  signUps: { status: string; removedAtLeast: number; errorCode?: string };
}

/** A rejection with any value at all: the failures under test are not all Errors. */
function rejectedWith(reason: unknown): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a store may reject with anything
    reject(reason);
  });
}

class SignUpStoreScript {
  readonly calls: unknown[][] = [];
  private answer: (...args: unknown[]) => Promise<number> = () =>
    Promise.resolve(0);

  answers(count: number): void {
    this.answer = () => Promise.resolve(count);
  }

  rejects(thrown: unknown): void {
    this.answer = () => rejectedWith(thrown);
  }

  throwsSynchronously(thrown: unknown): void {
    this.answer = () => {
      throw thrown;
    };
  }

  settlesLater(): (count: number) => void {
    let settle: (count: number) => void = () => undefined;
    this.answer = () =>
      new Promise<number>((resolve) => {
        settle = resolve;
      });
    return (count) => {
      settle(count);
    };
  }

  asStore(): ScriptedStore {
    return {
      pruneExpired: (...args: unknown[]) => {
        this.calls.push(args);
        return this.answer(...args);
      },
    };
  }
}

let signUpStore: SignUpStoreScript;

function nightRequest(): NextRequest {
  return new NextRequest(
    "https://deployment.example/api/cron/prune-rate-limits",
    { headers: { authorization: `Bearer ${CRON_SECRET}` } },
  );
}

function spiesOnTheConsole() {
  return {
    info: vi.spyOn(console, "info").mockImplementation(() => undefined),
    error: vi.spyOn(console, "error").mockImplementation(() => undefined),
  };
}

function signUpLinesOf(error: { mock: { calls: unknown[][] } }): unknown[][] {
  return error.mock.calls.filter(([label]) => label === "[signup]");
}

async function plantExpiredHoursAgo(
  store: { recordHits: (buckets: never) => Promise<unknown> },
  hoursAgo: number,
): Promise<void> {
  const window = utcWindowOf(new Date(NOW.getTime() - hoursAgo * HOUR_MS), 60);
  await store.recordHits([{ key: "b".repeat(64), window }] as never);
}

async function plantOneExpiredCounterEach(): Promise<void> {
  await plantExpiredHoursAgo(currentPlatformCeilingStore(), 40);
  await plantExpiredHoursAgo(getRateLimitStore(LEMNARIA.id), 40);
}

async function bodyOf(response: Response): Promise<NightBody> {
  return (await response.json()) as NightBody;
}

beforeEach(() => {
  signUpStore = new SignUpStoreScript();
  world.scripted = signUpStore.asStore();
  world.constructFailure = undefined;
  useOrganizationDirectory(directoryWithFallback());
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the route over the real wiring module", () => {
  // Order matters to this one test alone: the wiring module keeps its store for the life of the process, so the
  // construction it watches has to be the first this file makes. It is the first test of the file.
  it("makes no store at import or on an unauthorized night, does not keep a construction that threw, and builds once after", async () => {
    const console_ = spiesOnTheConsole();
    expect(constructionsWhenTheRouteWasImported).toBe(0);

    const unauthorized = [
      new NextRequest("https://deployment.example/api/cron/prune-rate-limits"),
      new NextRequest("https://deployment.example/api/cron/prune-rate-limits", {
        headers: { authorization: "Bearer not-the-secret" },
      }),
    ];
    for (const request of unauthorized) {
      expect((await GET(request)).status).toBe(401);
    }
    expect(world.constructions).toBe(0);
    expect(signUpStore.calls).toEqual([]);

    world.constructFailure = { thrown: new Error(MARKER) };
    const failed = await GET(nightRequest());
    const failedBody = await bodyOf(failed);

    expect(failed.status).toBe(503);
    expect(failedBody.errorCode).toBe(SIGNUP_CODE);
    expect(failedBody.signUps).toEqual({
      status: "failed",
      removedAtLeast: 0,
      errorCode: SIGNUP_CODE,
    });
    expect(world.constructions).toBe(1);
    expect(signUpLinesOf(console_.error)).toEqual([SIGNUP_LINE]);
    expect(
      JSON.stringify([failedBody, console_.error.mock.calls]),
    ).not.toContain(MARKER);

    world.constructFailure = undefined;
    useOrganizationDirectory(directoryOfLemnariaAlone());
    await plantOneExpiredCounterEach();
    signUpStore.answers(SIGNUP_ROWS_REMOVED);
    const recovered = await GET(nightRequest());

    expect(recovered.status).toBe(200);
    expect((await bodyOf(recovered)).signUps).toEqual({
      status: "pruned",
      removedAtLeast: SIGNUP_ROWS_REMOVED,
    });
    expect(world.constructions).toBe(2);

    await GET(nightRequest());
    await GET(nightRequest());
    expect(world.constructions).toBe(2);
    expect(signUpStore.calls).toHaveLength(3);
  });

  it("answers the step's own failure, with one line and no variable name, when the real store has no DATABASE_URL, the counters still pruned", async () => {
    const console_ = spiesOnTheConsole();
    vi.stubEnv("DATABASE_URL", "");
    world.scripted = new persistenceAsItIs.NeonPublicSignUpStore();
    useOrganizationDirectory(directoryOfLemnariaAlone());
    await plantOneExpiredCounterEach();

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const body = await bodyOf(response);
    expect(body.errorCode).toBe(SIGNUP_CODE);
    expect(body.platform).toEqual({ status: "pruned", removedAtLeast: 1 });
    expect(body.removedAtLeast).toBe(2);
    expect(body.signUps).toEqual({
      status: "failed",
      removedAtLeast: 0,
      errorCode: SIGNUP_CODE,
    });
    expect(signUpLinesOf(console_.error)).toEqual([SIGNUP_LINE]);
    const everything = JSON.stringify([body, console_.error.mock.calls]);
    expect(everything).not.toMatch(/DATABASE_URL|environment variable|\.env/i);
  });
});

type OrganizationsCase =
  | "all pruned"
  | "one fails"
  | "none listed"
  | "listing rejects";
type SignUpCase = "prunes three rows" | "rejects" | "throws synchronously";

const ORGANIZATION_CASES: readonly OrganizationsCase[] = [
  "all pruned",
  "one fails",
  "none listed",
  "listing rejects",
];
const SIGN_UP_CASES: readonly SignUpCase[] = [
  "prunes three rows",
  "rejects",
  "throws synchronously",
];

function arrangeOrganizations(organizations: OrganizationsCase): void {
  if (organizations === "none listed") {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({ organizations: [], domains: [] }),
    );
  }
  if (organizations === "listing rejects") {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("not asked")),
      listOrganizations: () => Promise.reject(new Error("the directory")),
    });
  }
  if (organizations === "one fails") {
    vi.spyOn(getRateLimitStore(ACME.id), "pruneExpired").mockRejectedValue(
      new Error("one organization is down"),
    );
  }
}

function arrangeSignUps(signUps: SignUpCase): void {
  if (signUps === "prunes three rows") signUpStore.answers(SIGNUP_ROWS_REMOVED);
  if (signUps === "rejects") signUpStore.rejects(new Error(MARKER));
  if (signUps === "throws synchronously") {
    signUpStore.throwsSynchronously(new Error(MARKER));
  }
}

function expectedOrganizations(organizations: OrganizationsCase) {
  const listed = [LEMNARIA, ACME, BETA, SUSPENDED].map(({ id }) => ({
    organizationId: id,
    status: "pruned",
    removedAtLeast: id === LEMNARIA.id ? 1 : 0,
  }));
  if (organizations === "all pruned") return listed;
  if (organizations === "one fails") {
    return listed.map((result) =>
      result.organizationId === ACME.id
        ? { ...result, status: "failed" }
        : result,
    );
  }
  return [];
}

describe("every combination of the organizations, the platform's counter and the sign-up step", () => {
  const combinations = ORGANIZATION_CASES.flatMap((organizations) =>
    [false, true].flatMap((platformFails) =>
      SIGN_UP_CASES.map(
        (signUps) => [organizations, platformFails, signUps] as const,
      ),
    ),
  );

  it.each(combinations)(
    "organizations: %s, platform fails: %s, sign-ups: %s answers each step as it fared, the counters' own code first, and one call to the sign-up store",
    async (organizations, platformFails, signUps) => {
      const console_ = spiesOnTheConsole();
      await plantOneExpiredCounterEach();
      arrangeOrganizations(organizations);
      if (platformFails) {
        vi.spyOn(
          currentPlatformCeilingStore(),
          "pruneExpired",
        ).mockRejectedValue(new Error("platform is down"));
      }
      arrangeSignUps(signUps);

      const response = await GET(nightRequest());
      const body = await bodyOf(response);

      const countersFailed = organizations !== "all pruned" || platformFails;
      const signUpFailed = signUps !== "prunes three rows";
      const expectedCode = countersFailed
        ? COUNTERS_CODE
        : signUpFailed
          ? SIGNUP_CODE
          : undefined;
      expect(response.status).toBe(expectedCode === undefined ? 200 : 503);
      expect(body.errorCode).toBe(expectedCode);
      expect(body.status).toBe(expectedCode === undefined ? "ok" : "failed");
      expect(Object.keys(body).sort()).toEqual(
        [
          "organizations",
          "platform",
          "removedAtLeast",
          "signUps",
          "status",
          ...(expectedCode === undefined ? [] : ["errorCode"]),
        ].sort(),
      );
      expect(body.organizations).toEqual(expectedOrganizations(organizations));
      expect(body.platform).toEqual({
        status: platformFails ? "failed" : "pruned",
        removedAtLeast: platformFails ? 0 : 1,
      });
      const countersRemoved =
        (organizations === "none listed" || organizations === "listing rejects"
          ? 0
          : 1) + (platformFails ? 0 : 1);
      expect(body.removedAtLeast).toBe(countersRemoved);
      expect(body.signUps).toEqual(
        signUpFailed
          ? { status: "failed", removedAtLeast: 0, errorCode: SIGNUP_CODE }
          : { status: "pruned", removedAtLeast: SIGNUP_ROWS_REMOVED },
      );
      expect(signUpStore.calls).toEqual([[]]);
      expect(signUpLinesOf(console_.error)).toEqual(
        signUpFailed ? [SIGNUP_LINE] : [],
      );
      expect(JSON.stringify([body, console_.error.mock.calls])).not.toContain(
        MARKER,
      );
    },
  );
});

describe("a night whose counters failed, answered whole", () => {
  it("answers a night that lists no organization exactly as the night before the sign-up step did, plus `signUps`", async () => {
    spiesOnTheConsole();
    useOrganizationDirectory(
      new FakeOrganizationDirectory({ organizations: [], domains: [] }),
    );
    signUpStore.answers(SIGNUP_ROWS_REMOVED);

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const { signUps, ...answerOfTheNightBefore } = await bodyOf(response);
    expect(answerOfTheNightBefore).toEqual({
      status: "failed",
      errorCode: COUNTERS_CODE,
      removedAtLeast: 0,
      organizations: [],
      platform: { status: "pruned", removedAtLeast: 0 },
    });
    expect(signUps).toEqual({
      status: "pruned",
      removedAtLeast: SIGNUP_ROWS_REMOVED,
    });
  });

  it("answers a failed platform step beside one organization exactly as the night before did, whatever the sign-up step did", async () => {
    spiesOnTheConsole();
    useOrganizationDirectory(directoryOfLemnariaAlone());
    await plantExpiredHoursAgo(getRateLimitStore(LEMNARIA.id), 40);
    vi.spyOn(currentPlatformCeilingStore(), "pruneExpired").mockRejectedValue(
      new Error("platform is down"),
    );
    signUpStore.rejects(new Error("sign-ups are down"));

    const response = await GET(nightRequest());

    expect(response.status).toBe(503);
    const { signUps, ...answerOfTheNightBefore } = await bodyOf(response);
    expect(answerOfTheNightBefore).toEqual({
      status: "failed",
      errorCode: COUNTERS_CODE,
      removedAtLeast: 1,
      organizations: [
        { organizationId: LEMNARIA.id, status: "pruned", removedAtLeast: 1 },
      ],
      platform: { status: "failed", removedAtLeast: 0 },
    });
    expect(signUps.errorCode).toBe(SIGNUP_CODE);
  });

  it("still names an organization whose job context was refused, and writes its line, beside a sign-up step that ran", async () => {
    const console_ = spiesOnTheConsole();
    useOrganizationDirectory(directoryOfLemnariaAlone());
    vi.spyOn(getRateLimitStore(LEMNARIA.id), "pruneExpired").mockRejectedValue(
      Object.assign(new Error("guard"), {
        name: "JobContextMismatchError",
        code: "CONTEXT_MISMATCH",
      }),
    );
    signUpStore.answers(1);

    const body = await bodyOf(await GET(nightRequest()));

    expect(body.organizations[0]).toMatchObject({
      organizationId: LEMNARIA.id,
      status: "failed",
      failureCause: "context-mismatch",
    });
    expect(body.signUps).toEqual({ status: "pruned", removedAtLeast: 1 });
    expect(console_.error.mock.calls).toContainEqual([
      "[rate-limit]",
      {
        event: "rate-limit-prune-context-mismatch",
        organizationId: LEMNARIA.id,
        failureCause: "context-mismatch",
      },
    ]);
  });
});

function aThrowingGetterObject(): unknown {
  const hostile: Record<string, unknown> = {};
  for (const key of [
    "message",
    "name",
    "stack",
    "cause",
    "code",
    "toString",
    "valueOf",
    "toJSON",
  ]) {
    Object.defineProperty(hostile, key, {
      enumerable: true,
      get() {
        throw new Error(`${MARKER} read ${key}`);
      },
    });
  }
  return hostile;
}

function aThrowingProxy(): unknown {
  const refuse = () => {
    throw new Error(`${MARKER} trapped`);
  };
  return new Proxy(
    {},
    {
      get: refuse,
      has: refuse,
      ownKeys: refuse,
      getOwnPropertyDescriptor: refuse,
      getPrototypeOf: refuse,
    },
  );
}

const HOSTILE_FAILURES: readonly (readonly [string, () => unknown])[] = [
  ["undefined", () => undefined],
  ["null", () => null],
  ["a number", () => 503],
  ["a string holding a marker", () => MARKER],
  ["a symbol", () => Symbol(MARKER)],
  ["an object whose every getter throws", aThrowingGetterObject],
  ["a proxy whose every trap throws", aThrowingProxy],
];

describe("a failure that is not an Error, or cannot be read", () => {
  it.each(HOSTILE_FAILURES)(
    "answers the sign-up step failed with one line when the store rejects with %s, and when it throws it",
    async (_name, makeFailure) => {
      for (const way of ["rejects", "throwsSynchronously"] as const) {
        const console_ = spiesOnTheConsole();
        signUpStore = new SignUpStoreScript();
        world.scripted = signUpStore.asStore();
        signUpStore[way](makeFailure());

        const response = await GET(nightRequest());

        expect(response.status).toBe(503);
        const body = await bodyOf(response);
        expect(body.errorCode).toBe(SIGNUP_CODE);
        expect(body.signUps).toEqual({
          status: "failed",
          removedAtLeast: 0,
          errorCode: SIGNUP_CODE,
        });
        expect(signUpLinesOf(console_.error)).toEqual([SIGNUP_LINE]);
        expect(JSON.stringify([body, console_.error.mock.calls])).not.toContain(
          MARKER,
        );
        vi.restoreAllMocks();
      }
    },
  );

  // A proxy whose getPrototypeOf trap throws is left out on purpose: `directoryFailureFieldsOf` (unchanged by this slice)
  // applies `instanceof` to it and the night throws. The directory wraps every failure in its own error class, so the
  // case cannot arise from the real one.
  it.each(HOSTILE_FAILURES.filter(([name]) => !name.startsWith("a proxy")))(
    "still prunes the platform and the sign-ups when the directory's listing rejects with %s",
    async (_name, makeFailure) => {
      const console_ = spiesOnTheConsole();
      useOrganizationDirectory({
        resolveHost: () => Promise.reject(new Error("not asked")),
        listOrganizations: () => rejectedWith(makeFailure()),
      });
      await plantExpiredHoursAgo(currentPlatformCeilingStore(), 40);
      signUpStore.answers(SIGNUP_ROWS_REMOVED);

      const response = await GET(nightRequest());

      expect(response.status).toBe(503);
      const body = await bodyOf(response);
      expect(body.errorCode).toBe(COUNTERS_CODE);
      expect(body.platform).toEqual({ status: "pruned", removedAtLeast: 1 });
      expect(body.signUps).toEqual({
        status: "pruned",
        removedAtLeast: SIGNUP_ROWS_REMOVED,
      });
      expect(JSON.stringify([body, console_.error.mock.calls])).not.toContain(
        MARKER,
      );
    },
  );

  it.each(HOSTILE_FAILURES)(
    "still prunes the sign-ups when an organization's store and the platform's counter reject with %s",
    async (_name, makeFailure) => {
      const console_ = spiesOnTheConsole();
      useOrganizationDirectory(directoryOfLemnariaAlone());
      vi.spyOn(
        getRateLimitStore(LEMNARIA.id),
        "pruneExpired",
      ).mockImplementation(() => rejectedWith(makeFailure()));
      vi.spyOn(
        currentPlatformCeilingStore(),
        "pruneExpired",
      ).mockImplementation(() => rejectedWith(makeFailure()));
      signUpStore.answers(SIGNUP_ROWS_REMOVED);

      const response = await GET(nightRequest());

      expect(response.status).toBe(503);
      const body = await bodyOf(response);
      expect(body.errorCode).toBe(COUNTERS_CODE);
      expect(body.organizations[0]?.status).toBe("failed");
      expect(body.platform.status).toBe("failed");
      expect(body.signUps).toEqual({
        status: "pruned",
        removedAtLeast: SIGNUP_ROWS_REMOVED,
      });
      expect(JSON.stringify([body, console_.error.mock.calls])).not.toContain(
        MARKER,
      );
    },
  );

  it("writes no personal value of the sign-up table when the store's own error carries them in its message and cause", async () => {
    const console_ = spiesOnTheConsole();
    signUpStore.rejects(
      new Error(`${MARKER} visitor@personal.example`, {
        cause: new Error("slug-in-the-cause company-in-the-cause"),
      }),
    );

    const body = await bodyOf(await GET(nightRequest()));

    const everything = JSON.stringify([
      body,
      console_.error.mock.calls,
      console_.info.mock.calls,
    ]);
    expect(everything).not.toMatch(
      /marker|personal|slug-in-the-cause|company-in-the-cause/i,
    );
  });
});

describe("a sign-up store that never answers", () => {
  it("has the organizations' and the platform's expired rows removed before it is asked, and the night ends when it answers", async () => {
    spiesOnTheConsole();
    await plantOneExpiredCounterEach();
    const organizationsStore = getRateLimitStore(LEMNARIA.id);
    const platformStore = currentPlatformCeilingStore();
    const settleSignUps = signUpStore.settlesLater();

    const night = GET(nightRequest());
    await vi.waitFor(() => {
      expect(signUpStore.calls).toHaveLength(1);
    });

    const window = utcWindowOf(new Date(NOW.getTime() - 40 * HOUR_MS), 60);
    expect((await organizationsStore.totalsOfWindow(window, 0)).buckets).toBe(
      0,
    );
    expect((await platformStore.totalsOfWindow(window, 0)).buckets).toBe(0);

    settleSignUps(SIGNUP_ROWS_REMOVED);
    const body = await bodyOf(await night);
    expect(body.removedAtLeast).toBe(2);
    expect(body.signUps.removedAtLeast).toBe(SIGNUP_ROWS_REMOVED);
  });

  it("is asked only after the last organization and the platform have been pruned, in that order, on every night", async () => {
    spiesOnTheConsole();
    const order: string[] = [];
    for (const { id } of [LEMNARIA, ACME, BETA, SUSPENDED]) {
      const store = getRateLimitStore(id);
      const real = store.pruneExpired.bind(store);
      vi.spyOn(store, "pruneExpired").mockImplementation((cutoff) => {
        order.push(`organization ${String(id)}`);
        return real(cutoff);
      });
    }
    const platform = currentPlatformCeilingStore();
    const realPlatform = platform.pruneExpired.bind(platform);
    vi.spyOn(platform, "pruneExpired").mockImplementation((cutoff) => {
      order.push("platform");
      return realPlatform(cutoff);
    });
    world.scripted = {
      pruneExpired: () => {
        order.push("signUps");
        return Promise.resolve(0);
      },
    };

    await GET(nightRequest());

    expect(order.at(-1)).toBe("signUps");
    expect(order.filter((step) => step === "signUps")).toHaveLength(1);
    expect(order.lastIndexOf("platform")).toBeLessThan(
      order.indexOf("signUps"),
    );
    for (const { id } of [LEMNARIA, ACME, BETA, SUSPENDED]) {
      expect(order.lastIndexOf(`organization ${String(id)}`)).toBeLessThan(
        order.indexOf("platform"),
      );
    }
  });
});
