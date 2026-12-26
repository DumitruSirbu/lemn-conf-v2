import {
  FakeOrganizationDirectory,
  type FakeDomain,
  type HostDirectory,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import {
  THE_PLATFORM,
  type CheckScope,
  type VisitorHost,
} from "@/lib/server/account/account-log";
import { refusalOfChallenge } from "@/lib/server/account/account-request";
import {
  SECRET_MISSING_LINE,
  TURNSTILE_SECRET_KEY_VARIABLE,
  VISITOR_HOST_MISSING_LINE,
  verifyTurnstile,
} from "@/lib/server/account/turnstile-verification";
import { FAKE_MAIL_FLAG } from "@/lib/server/mail/fake-mail-flag";
import { readVisitorHost } from "@/lib/server/organization/organization-mail-identity";
import { HOST_DIRECTORY_SNAPSHOT_KEY } from "@/lib/server/organization/snapshot-organization-directory";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  LEMNARIA_SETTINGS,
  SETTINGS_SLOT,
  probeSettingsStore,
  seedSettings,
  type ProbedSettingsStore,
} from "../../../support/organization-settings-world";
import {
  serveRequestsFrom,
  setRequestHeaders,
} from "../../../support/request-world";
import { ACME_ORGANIZATION } from "../../../support/test-organizations";
import { ACME, LEMNARIA } from "../organization/directory-for-tests";

// W5-S1 adversarial pass (plan 3 D10, 7 "W5-S1", 12, 14). The directory is the real snapshot over a counting source, so
// its 5 s deadline is the real one; the settings store is probed, so reads are counted; time is faked, so what the
// challenge adds is measured. Nothing reaches a network.

const world = vi.hoisted(() => ({
  source: undefined as unknown,
  /** When set, the organization's entry is this, past the snapshot (which never holds an unreadable one). */
  entry: undefined as unknown,
}));

vi.mock(
  "@/lib/server/organization/organization-directory-instance",
  async () => {
    const { SnapshotOrganizationDirectory } = await import(
      "@/lib/server/organization/snapshot-organization-directory"
    );
    const snapshot = () =>
      new SnapshotOrganizationDirectory(world.source as never);
    const entries = () =>
      world.entry === undefined
        ? snapshot()
        : { entryOfOrganization: () => Promise.resolve(world.entry) };
    return {
      getOrganizationDirectory: snapshot,
      getOrganizationEntries: entries,
    };
  },
);

const ORDINARY_SECRET = "a-secret-that-is-not-a-documented-test-one";
const TEST_SECRET = "1x0000000000000000000000000000000AA";
const PUBLIC_ORIGIN = "https://shop.lemnaria.example";
const LEMNARIA_HOST = "shop.lemnaria.example";
const ACME_HOST = "kitchens.acme.example";
const SIGN_UP_HOST = "signup.platform.example";
const ACTION = "login";
const SENTINEL_TOKEN = "qa-sentinel-token-7f3a91c2";

const ACME_SETTINGS: OrganizationSettings = {
  ...LEMNARIA_SETTINGS,
  displayName: "Acme",
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};

let fetchMock: MockInstance<typeof fetch>;
let errorLines: MockInstance<typeof console.error>;
let warnLines: MockInstance<typeof console.warn>;
let hostDirectoryReads = 0;

type HostDirectoryReader = () => Promise<HostDirectory>;

function useDirectory(
  directory: FakeOrganizationDirectory,
  readHostDirectory: HostDirectoryReader = () => directory.readHostDirectory(),
): void {
  hostDirectoryReads = 0;
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  world.source = {
    resolveHost: (host: string) => directory.resolveHost(host),
    listOrganizations: (filter: never) => directory.listOrganizations(filter),
    readHostDirectory: () => {
      hostDirectoryReads += 1;
      return readHostDirectory();
    },
  };
}

function directoryOf(
  acmeDomains: readonly FakeDomain[],
  acmeStatus: "active" | "suspended" = "active",
): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [LEMNARIA, { ...ACME, status: acmeStatus }],
    domains: acmeDomains,
  });
}

const ACME_CANONICAL: FakeDomain = {
  host: ACME_HOST,
  organizationId: ACME.id,
  isCanonical: true,
};

function siteverifyAnswers(body: unknown): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify(body), { status: 200 })),
  );
}

function answerFor(hostname: unknown, overrides = {}) {
  return { success: true, action: ACTION, hostname, ...overrides };
}

function everythingWritten(): string {
  return [errorLines, warnLines]
    .flatMap((spy) => spy.mock.calls)
    .map((call) => JSON.stringify(call))
    .join("\n");
}

const NEVER = () => new Promise<never>(() => undefined);

async function settle<T>(
  pending: Promise<T>,
): Promise<{ readonly value: T; readonly elapsedMs: number }> {
  const STEP_MS = 50;
  const GIVE_UP_MS = 30_000;
  let outcome: { value: T } | undefined;
  void pending.then((value) => {
    outcome = { value };
  });
  let elapsedMs = 0;
  await vi.advanceTimersByTimeAsync(0);
  while (outcome === undefined && elapsedMs < GIVE_UP_MS) {
    await vi.advanceTimersByTimeAsync(STEP_MS);
    elapsedMs += STEP_MS;
  }
  if (outcome === undefined) throw new Error("never settled");
  return { value: outcome.value, elapsedMs };
}

async function challengeStatus(
  organization: typeof ACME_ORGANIZATION,
  body: Record<string, unknown> = { turnstileToken: SENTINEL_TOKEN },
) {
  const { value, elapsedMs } = await settle(
    refusalOfChallenge({ organization, body, expectedAction: ACTION }),
  );
  return { status: value?.status, elapsedMs };
}

beforeEach(() => {
  world.entry = undefined;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  errorLines = vi.spyOn(console, "error").mockImplementation(() => undefined);
  warnLines = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, ORDINARY_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, PUBLIC_ORIGIN);
  vi.stubEnv(FAKE_MAIL_FLAG, "");
  seedSettings(ACME_ORGANIZATION, ACME_SETTINGS);
  useDirectory(directoryOf([ACME_CANONICAL]));
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------------------------------
// Hostnames siteverify can report

const SCOPES: readonly (readonly [
  string,
  () => Promise<{
    readonly scope: CheckScope;
    readonly expectedHost: VisitorHost;
    readonly hostname: string;
  }>,
])[] = [
  [
    "an organization on its own host",
    async () => {
      const { value } = await settle(readVisitorHost(ACME_ORGANIZATION));
      return {
        scope: ACME_ORGANIZATION,
        expectedHost: value,
        hostname: ACME_HOST,
      };
    },
  ],
  [
    "the platform's sign-up on the host its caller names",
    () =>
      Promise.resolve({
        scope: THE_PLATFORM,
        expectedHost: { kind: "host", hostname: SIGN_UP_HOST } as const,
        hostname: SIGN_UP_HOST,
      }),
  ],
  [
    "Lemnaria on the deployment's public origin",
    () =>
      Promise.resolve({
        scope: LEMNARIA_ORGANIZATION_ID,
        expectedHost: { kind: "public-origin" } as const,
        hostname: LEMNARIA_HOST,
      }),
  ],
];

function hostnameVariantsOf(expected: string): readonly string[] {
  const [first = "", ...rest] = expected.split(".");
  return [
    `${expected}:443`,
    `${expected}:4330`,
    `${expected}.`,
    ` ${expected}`,
    `${expected} `,
    `www.${expected}`,
    `${expected}.evil.example`,
    `evil-${expected}`,
    `${first}.${rest.join(".")}x`,
    `${first}${rest.length > 0 ? "." : ""}${rest.join(".")}\u0000`,
    "",
    "localhost",
    LEMNARIA_HOST,
    ACME_HOST,
    SIGN_UP_HOST,
    "xn--bcher-kva.example",
    "bücher.example",
    expected.replace(/[a-z]/, (letter) => `${letter}\u0307`),
  ].filter((variant) => variant.toLowerCase() !== expected);
}

describe.each(SCOPES)("siteverify's hostname, for %s", (_name, makeScope) => {
  async function verdictFor(
    hostname: unknown,
  ): Promise<{ outcome: string; fetches: number }> {
    const { scope, expectedHost } = await makeScope();
    siteverifyAnswers(answerFor(hostname));
    fetchMock.mockClear();
    const outcome = await verifyTurnstile({
      scope,
      expectedHost,
      token: SENTINEL_TOKEN,
      expectedAction: ACTION,
    });
    return { outcome, fetches: fetchMock.mock.calls.length };
  }

  it("precondition: the expected host is a host the test can name, not the deployment's fallback", async () => {
    const { scope, expectedHost, hostname } = await makeScope();

    expect([scope, expectedHost.kind]).toEqual([
      scope,
      scope === LEMNARIA_ORGANIZATION_ID ? "public-origin" : "host",
    ]);
    expect(hostname).not.toBe("");
  });

  it("passes the answer for the host in any ASCII letter case, and only that", async () => {
    const { hostname } = await makeScope();

    const verdicts = [];
    for (const candidate of [
      hostname,
      hostname.toUpperCase(),
      hostname.replace(/^./, "X"),
    ]) {
      verdicts.push((await verdictFor(candidate)).outcome);
    }

    expect(verdicts).toEqual(["passed", "passed", "failed"]);
  });

  it("refuses every misspelling of the host: port, trailing dot, padding, prefix, suffix, other hosts, IDN forms", async () => {
    const { hostname } = await makeScope();

    const accepted = [];
    for (const variant of hostnameVariantsOf(hostname)) {
      if ((await verdictFor(variant)).outcome !== "failed") {
        accepted.push(variant);
      }
    }

    expect(accepted).toEqual([]);
  });

  it.each([
    ["missing", undefined],
    ["null", null],
    ["empty", ""],
    ["a number", 443],
    ["an array holding the host", ["x"]],
    ["an object", { hostname: "x" }],
    ["true", true],
  ])("refuses a hostname that is %s", async (_label, hostname) => {
    expect((await verdictFor(hostname)).outcome).toBe("failed");
  });

  it("never lets any string but the host in some letter case pass (property)", async () => {
    const { hostname } = await makeScope();
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string({ maxLength: 40 }),
          fc.constantFrom(...hostnameVariantsOf(hostname)),
          fc
            .array(fc.boolean(), {
              minLength: hostname.length,
              maxLength: hostname.length,
            })
            .map((flags) =>
              Array.from(hostname)
                .map((char, index) =>
                  flags[index] === true ? char.toUpperCase() : char,
                )
                .join(""),
            ),
        ),
        async (candidate) => {
          const { outcome } = await verdictFor(candidate);
          const isTheHost = candidate.toLowerCase() === hostname;
          return outcome === (isTheHost ? "passed" : "failed");
        },
      ),
      { numRuns: 300 },
    );
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Organization states, through the account routes' own call and the real snapshot

describe("an organization with no host of its own to expect is refused without asking siteverify", () => {
  beforeEach(() => {
    siteverifyAnswers(answerFor(LEMNARIA_HOST));
  });

  const ACME_ENTRY = {
    organization: { ...ACME },
    hosts: [ACME_HOST],
    isFallbackForUnmappedHosts: false,
  };
  const MALFORMED_ENTRIES: readonly (readonly [string, unknown])[] = [
    [
      "marked unreadable",
      {
        ...ACME_ENTRY,
        organization: "unreadable",
        canonical: { kind: "none" },
      },
    ],
    [
      "canonical on a host it does not hold",
      { ...ACME_ENTRY, canonical: { kind: "host", host: "elsewhere.example" } },
    ],
    ["canonical with no host", { ...ACME_ENTRY, canonical: { kind: "host" } }],
    [
      "canonical of an unknown kind",
      { ...ACME_ENTRY, canonical: { kind: "two" } },
    ],
    ["canonical missing", ACME_ENTRY],
    [
      "holding no organization of this id",
      {
        ...ACME_ENTRY,
        organization: { ...ACME, id: 99 },
        canonical: { kind: "host", host: ACME_HOST },
      },
    ],
  ];

  const STATES: readonly (readonly [string, () => void])[] = [
    [
      "no canonical host",
      () => {
        useDirectory(directoryOf([{ ...ACME_CANONICAL, isCanonical: false }]));
      },
    ],
    ...MALFORMED_ENTRIES.map(
      ([name, entry]) =>
        [
          `a directory entry that is ${name}`,
          () => {
            useDirectory(directoryOf([ACME_CANONICAL]), () =>
              Promise.resolve([entry] as unknown as HostDirectory),
            );
          },
        ] as const,
    ),
    ...[
      "acme.localhost",
      "localhost",
      "single",
      "192.0.2.7",
      "Upper.Acme.Example",
      "acme.example.",
      "acme.example:8443",
      "bücher.acme.example",
      "-bad.acme.example",
      "a..b.example",
    ].map(
      (host) =>
        [
          `an unusable canonical host (${host})`,
          () => {
            useDirectory(
              directoryOf([
                { host, organizationId: ACME.id, isCanonical: true },
              ]),
            );
          },
        ] as const,
    ),
    [
      "the organization absent from the directory",
      () => {
        useDirectory(
          new FakeOrganizationDirectory({
            organizations: [LEMNARIA],
            domains: [],
          }),
        );
      },
    ],
    [
      "a directory that rejects",
      () => {
        useDirectory(directoryOf([ACME_CANONICAL]), () =>
          Promise.reject(new Error("directory down: kitchens.acme.example")),
        );
      },
    ],
  ];

  it.each(STATES)(
    "%s: 503, no siteverify, one read of each, a constant line without the host",
    async (_name, arrange) => {
      const settings = probeSettingsStore(ACME_ORGANIZATION, () =>
        Promise.resolve(ACME_SETTINGS),
      );
      arrange();

      const { status } = await challengeStatus(ACME_ORGANIZATION);

      expect(status).toBe(503);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(settings.reads()).toBe(1);
      expect(hostDirectoryReads).toBe(1);
      expect(errorLines.mock.calls[0]).toEqual([
        VISITOR_HOST_MISSING_LINE,
        { organizationId: ACME_ORGANIZATION },
      ]);
      expect(everythingWritten()).not.toContain("acme.example");
      expect(everythingWritten()).not.toContain(SENTINEL_TOKEN);
    },
  );

  it("a directory that never answers: 503 after the snapshot's 5 s, plus the settings read, and no siteverify", async () => {
    useDirectory(directoryOf([ACME_CANONICAL]), NEVER);

    const { status, elapsedMs } = await challengeStatus(ACME_ORGANIZATION);

    expect([status, fetchMock.mock.calls.length]).toEqual([503, 0]);
    expect(elapsedMs).toBeGreaterThanOrEqual(5_000);
    expect(elapsedMs).toBeLessThanOrEqual(5_100);
  });

  it("settings that answer at the last moment, then a directory that never answers: the waits add up to at most 6 s, then 503", async () => {
    probeSettingsStore(
      ACME_ORGANIZATION,
      () =>
        new Promise<OrganizationSettings>((resolve) => {
          setTimeout(() => {
            resolve(ACME_SETTINGS);
          }, 950);
        }),
    );
    useDirectory(directoryOf([ACME_CANONICAL]), NEVER);

    const { status, elapsedMs } = await challengeStatus(ACME_ORGANIZATION);

    expect([status, fetchMock.mock.calls.length]).toEqual([503, 0]);
    expect(elapsedMs).toBeLessThanOrEqual(6_100);
  });

  it("settings that never answer: the deployment's host after 1 s (the ruled limit), not 503, and no directory read", async () => {
    probeSettingsStore(ACME_ORGANIZATION, NEVER);

    const { status, elapsedMs } = await challengeStatus(ACME_ORGANIZATION);

    expect(status).toBeUndefined();
    expect(elapsedMs).toBeLessThanOrEqual(1_100);
    expect(hostDirectoryReads).toBe(0);
  });

  it("a suspended organization keeps its own host as the one to expect: its host passes this check, Lemnaria's does not", async () => {
    useDirectory(directoryOf([ACME_CANONICAL], "suspended"));
    siteverifyAnswers(answerFor(ACME_HOST));
    const own = await challengeStatus(ACME_ORGANIZATION);
    siteverifyAnswers(answerFor(LEMNARIA_HOST));
    const lemnarias = await challengeStatus(ACME_ORGANIZATION);

    expect([own.status, lemnarias.status]).toEqual([undefined, 403]);
  });
});

describe("an organization that has its own host accepts no other organization's token, nor the deployment's", () => {
  it.each([
    ["the deployment's host", LEMNARIA_HOST],
    ["another organization's host", "kitchens.beta.example"],
    ["the sign-up host", SIGN_UP_HOST],
    ["its host with a port", `${ACME_HOST}:443`],
    ["its host with a trailing dot", `${ACME_HOST}.`],
    ["its host as a subdomain", `x.${ACME_HOST}`],
  ])("%s", async (_name, hostname) => {
    siteverifyAnswers(answerFor(hostname));

    const { status } = await challengeStatus(ACME_ORGANIZATION);

    expect(status).toBe(403);
  });

  it("holds when the deployment has no public origin at all", async () => {
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "");
    siteverifyAnswers(answerFor(LEMNARIA_HOST));
    const foreign = await challengeStatus(ACME_ORGANIZATION);
    siteverifyAnswers(answerFor(ACME_HOST));
    const own = await challengeStatus(ACME_ORGANIZATION);

    expect([foreign.status, own.status]).toEqual([403, undefined]);
  });
});

describe("an entry the directory could not read is never a host to expect", () => {
  it("is none even when the unreadable entry carries a canonical host, and the challenge is refused 503 without siteverify", async () => {
    world.entry = {
      organization: "unreadable",
      hosts: [ACME_HOST],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "host", host: ACME_HOST },
    };
    siteverifyAnswers(answerFor(ACME_HOST));

    const { status } = await challengeStatus(ACME_ORGANIZATION);

    expect([status, fetchMock.mock.calls.length]).toEqual([503, 0]);
  });
});

describe("the expected host does not move with anything the request carries", () => {
  const HEADER_NAMES = [
    "host",
    "x-forwarded-host",
    "x-vercel-forwarded-host",
    "x-original-host",
    "forwarded",
    "x-real-host",
    "x-host",
    "origin",
    "referer",
  ] as const;

  it("is the same host for any forged header set and any trusted host source, for an organization and for Lemnaria (property)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.dictionary(
          fc.constantFrom(...HEADER_NAMES),
          fc.constantFrom(
            LEMNARIA_HOST,
            ACME_HOST,
            SIGN_UP_HOST,
            `${ACME_HOST}:443`,
            "attacker.example",
          ),
        ),
        fc.constantFrom("host", "x-forwarded-host", "x-real-host", undefined),
        async (headers, source) => {
          if (source === undefined) {
            vi.stubEnv("TRUSTED_HOST_SOURCE", "");
            setRequestHeaders(headers);
          } else {
            vi.stubEnv("TRUSTED_HOST_SOURCE", source);
            setRequestHeaders(headers);
          }
          Reflect.deleteProperty(globalThis, HOST_DIRECTORY_SNAPSHOT_KEY);
          const acme = (await settle(readVisitorHost(ACME_ORGANIZATION))).value;
          const lemnaria = (
            await settle(readVisitorHost(LEMNARIA_ORGANIZATION_ID))
          ).value;
          return (
            acme.kind === "host" &&
            acme.hostname === ACME_HOST &&
            lemnaria.kind === "public-origin"
          );
        },
      ),
      { numRuns: 60 },
    );
  });

  it("serving requests from the sign-up host moves nothing either", async () => {
    serveRequestsFrom(SIGN_UP_HOST);
    siteverifyAnswers(answerFor(SIGN_UP_HOST));

    const acme = await challengeStatus(ACME_ORGANIZATION);
    const lemnaria = await challengeStatus(LEMNARIA_ORGANIZATION_ID);

    expect([acme.status, lemnaria.status]).toEqual([403, 403]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Reads and time: what the challenge costs

describe("what the host's reader costs", () => {
  it("reads nothing when the secret is missing", async () => {
    vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, "");
    const settings = probeSettingsStore(ACME_ORGANIZATION, () =>
      Promise.resolve(ACME_SETTINGS),
    );

    const { status } = await challengeStatus(ACME_ORGANIZATION);

    expect([status, settings.reads(), hostDirectoryReads]).toEqual([503, 0, 0]);
    expect(errorLines.mock.calls[0]?.[0]).toBe(SECRET_MISSING_LINE);
  });

  it("reads nothing under a documented test secret in the loopback e2e environment", async () => {
    vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, TEST_SECRET);
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "http://localhost:3000");
    vi.stubEnv(FAKE_MAIL_FLAG, "1");
    siteverifyAnswers({ success: true });
    const settings = probeSettingsStore(ACME_ORGANIZATION, () =>
      Promise.resolve(ACME_SETTINGS),
    );

    const { status } = await challengeStatus(ACME_ORGANIZATION);

    expect([status, settings.reads(), hostDirectoryReads]).toEqual([
      undefined,
      0,
      0,
    ]);
  });

  it.each([
    ["absent", {}],
    ["empty", { turnstileToken: "" }],
    ["not text", { turnstileToken: 7 }],
    ["longer than any token", { turnstileToken: "t".repeat(5_000) }],
  ])(
    "reads nothing for a token that is %s, which fails without asking anyone about a host",
    async (_name, body) => {
      const settings = probeSettingsStore(ACME_ORGANIZATION, () =>
        Promise.resolve(ACME_SETTINGS),
      );

      const { status } = await challengeStatus(ACME_ORGANIZATION, body);

      expect(status).toBe(403);
      expect([settings.reads(), hostDirectoryReads]).toEqual([0, 0]);
    },
  );

  it("reads settings once and the directory once for a judged challenge, and for Lemnaria the settings once and no directory", async () => {
    const acmeSettings = probeSettingsStore(ACME_ORGANIZATION, () =>
      Promise.resolve(ACME_SETTINGS),
    );
    const lemnariaSettings = probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
      Promise.resolve(LEMNARIA_SETTINGS),
    );
    siteverifyAnswers(answerFor(ACME_HOST));
    await challengeStatus(ACME_ORGANIZATION);
    const directoryReadsForAcme = hostDirectoryReads;
    siteverifyAnswers(answerFor(LEMNARIA_HOST));
    await challengeStatus(LEMNARIA_ORGANIZATION_ID);

    expect([
      acmeSettings.reads(),
      directoryReadsForAcme,
      lemnariaSettings.reads(),
      hostDirectoryReads,
    ]).toEqual([1, 1, 1, 1]);
  });
});

describe("Lemnaria's challenge, in every state of its settings: the verdict and what it adds", () => {
  const SETTINGS_STATES: readonly (readonly [
    string,
    (() => ProbedSettingsStore) | undefined,
    number,
  ])[] = [
    ["readable", undefined, 0],
    [
      "rejecting",
      () =>
        probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
          Promise.reject(new Error("down")),
        ),
      0,
    ],
    [
      "never answering",
      () => probeSettingsStore(LEMNARIA_ORGANIZATION_ID, NEVER),
      1_000,
    ],
  ];

  it.each(SETTINGS_STATES)(
    "settings %s: the deployment's host passes, another is refused, and at most %i ms is added",
    async (_name, arrange, addedMs) => {
      arrange?.();
      siteverifyAnswers(answerFor(LEMNARIA_HOST));
      const own = await challengeStatus(LEMNARIA_ORGANIZATION_ID);
      siteverifyAnswers(answerFor(ACME_HOST));
      const foreign = await challengeStatus(LEMNARIA_ORGANIZATION_ID);

      expect([own.status, foreign.status]).toEqual([undefined, 403]);
      expect(own.elapsedMs).toBeLessThanOrEqual(addedMs + 100);
    },
  );

  it("writes exactly today's lines for Lemnaria whether its settings are readable or the directory is down; only unreadable settings add the settings reader's own first-time line", async () => {
    const REFUSED = [
      "[account]",
      {
        organizationId: LEMNARIA_ORGANIZATION_ID,
        event: "turnstile",
        outcome: "refused",
      },
    ];
    siteverifyAnswers(answerFor(ACME_HOST));
    useDirectory(directoryOf([ACME_CANONICAL]), () =>
      Promise.reject(new Error("down")),
    );
    await challengeStatus(LEMNARIA_ORGANIZATION_ID);
    const withReadableSettings = [
      ...warnLines.mock.calls,
      ...errorLines.mock.calls,
    ];

    expect(withReadableSettings).toEqual([REFUSED]);

    warnLines.mockClear();
    Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
    probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
      Promise.reject(new Error("down")),
    );
    await challengeStatus(LEMNARIA_ORGANIZATION_ID);

    // The reader writes each cause once per process, so whether it is in this run depends on the tests before it.
    const others = warnLines.mock.calls.filter(
      (call) => JSON.stringify(call) !== JSON.stringify(REFUSED),
    );
    expect(warnLines.mock.calls).toContainEqual(REFUSED);
    for (const line of others) {
      expect(line).toEqual([
        "[organization]",
        {
          event: "organization-settings-unreadable",
          organizationId: LEMNARIA_ORGANIZATION_ID,
          cause: "store-unavailable",
        },
      ]);
    }
  });

  it("a Lemnaria row that stops using the deployment's origin is judged like any organization: no canonical host, 503", async () => {
    probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
      Promise.resolve({ ...LEMNARIA_SETTINGS, usesDeploymentOrigin: false }),
    );
    siteverifyAnswers(answerFor(LEMNARIA_HOST));

    const { status } = await challengeStatus(LEMNARIA_ORGANIZATION_ID);

    expect(status).toBe(503);
  });

  it.each([
    ['the string "true"', "true"],
    ["the number 1", 1],
    ["null", null],
  ])(
    "an organization whose usesDeploymentOrigin is %s does not take the deployment's host (a flag is set only when it is exactly true)",
    async (_name, flag) => {
      probeSettingsStore(ACME_ORGANIZATION, () =>
        Promise.resolve({
          ...ACME_SETTINGS,
          usesDeploymentOrigin: flag as never,
        }),
      );
      siteverifyAnswers(answerFor(LEMNARIA_HOST));

      const { status } = await challengeStatus(ACME_ORGANIZATION);

      expect(status).toBe(403);
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------
// The caller's reader and value, handled as the untrusted input they are

describe("verifyTurnstile never rejects, whatever its caller hands it", () => {
  const BASE = {
    scope: THE_PLATFORM,
    token: SENTINEL_TOKEN,
    expectedAction: ACTION,
  } as const;

  it.each([
    [
      "a reader that throws at once",
      () => {
        throw new Error("sync");
      },
    ],
    ["a reader that rejects", () => Promise.reject(new Error("async"))],
    ["a reader that resolves to nothing", () => Promise.resolve(undefined)],
    ["a reader that resolves to null", () => Promise.resolve(null)],
    ["a reader that resolves to an empty object", () => Promise.resolve({})],
    [
      "a reader that resolves to a host with a number as its name",
      () => Promise.resolve({ kind: "host", hostname: 7 }),
    ],
  ])("%s: not-configured, no siteverify call", async (_name, reader) => {
    const outcome = await verifyTurnstile({
      ...BASE,
      expectedHost: reader as never,
    }).then(
      (value) => value,
      (failure: unknown) => `rejected: ${String(failure)}`,
    );

    expect([outcome, fetchMock.mock.calls.length]).toEqual([
      "not-configured",
      0,
    ]);
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["a host with no name", { kind: "host" }],
    ["a host named by a number", { kind: "host", hostname: 7 }],
    ["a host with an empty name", { kind: "host", hostname: "" }],
  ])(
    "a caller's value that is %s: not-configured, no siteverify call",
    async (_name, expectedHost) => {
      siteverifyAnswers({ success: true, action: ACTION });

      const outcome = await verifyTurnstile({
        ...BASE,
        expectedHost: expectedHost as never,
      }).then(
        (value) => value,
        (failure: unknown) => `rejected: ${String(failure)}`,
      );

      expect([outcome, fetchMock.mock.calls.length]).toEqual([
        "not-configured",
        0,
      ]);
    },
  );

  it("checks the secret before the host: a missing secret with no host is the secret's line", async () => {
    vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, "");

    await verifyTurnstile({ ...BASE, expectedHost: { kind: "none" } });

    expect(errorLines.mock.calls[0]).toEqual([
      SECRET_MISSING_LINE,
      { organizationId: THE_PLATFORM },
    ]);
  });
});
