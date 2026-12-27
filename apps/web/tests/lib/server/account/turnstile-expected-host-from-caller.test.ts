import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeDomain,
  OrganizationDirectory,
  OrganizationSettings,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import {
  THE_PLATFORM,
  type VisitorHost,
} from "@/lib/server/account/account-log";
import { refusalOfChallenge } from "@/lib/server/account/account-request";
import { isBreachedPassword } from "@/lib/server/account/breached-password";
import {
  PUBLIC_ORIGIN_MISSING_LINE,
  SECRET_MISSING_LINE,
  TURNSTILE_SECRET_KEY_VARIABLE,
  VISITOR_HOST_MISSING_LINE,
  verifyTurnstile,
} from "@/lib/server/account/turnstile-verification";
import { FAKE_MAIL_FLAG } from "@/lib/server/mail/fake-mail-flag";
import { readVisitorHost } from "@/lib/server/organization/organization-mail-identity";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
} from "../../../support/organization-settings-world";
import {
  serveRequestsFrom,
  setRequestHeaders,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { ACME_ORGANIZATION } from "../../../support/test-organizations";
import { ACME, LEMNARIA } from "../organization/directory-for-tests";

// W5-S1 (plan 3 D10, 7): the host siteverify must report comes from the caller, never from a request header. An
// organization is judged on its own host, Lemnaria on the deployment's public origin whatever state its rows are in, and
// the platform's sign-up on a host its caller names, with lines that say "the platform". The baseline of what did not
// change is in `turnstile-breach-account-baseline.test.ts` and `turnstile-expected-hostname-baseline.test.ts`.

const ORDINARY_SECRET = "a-secret-that-is-not-a-documented-test-one";
const PUBLIC_ORIGIN = "https://shop.lemnaria.example";
const LEMNARIA_HOST = "shop.lemnaria.example";
const ACME_HOST = "shop.acme.example";
const SIGN_UP_HOST = "signup.platform.example";
const ACTION = "register";
const LONGER_THAN_ANY_READ_WAIT_MS = 10_000;
const SENTINEL_TOKEN = "a-sentinel-token";
const SENTINEL_PASSWORD = "a-sentinel-password-for-the-platform";
const SENTINEL_ADDRESS = "sentinel-visitor@platform-visitor.example";

let fetchMock: MockInstance<typeof fetch>;
let errorLines: MockInstance<typeof console.error>;
let warnLines: MockInstance<typeof console.warn>;

function siteverifyAnswers(body: unknown): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    ),
  );
}

function answerForHost(hostname: string, overrides = {}) {
  return { success: true, action: ACTION, hostname, ...overrides };
}

function everythingWritten(): string {
  return [errorLines, warnLines]
    .flatMap((spy) => spy.mock.calls)
    .map((call) => JSON.stringify(call))
    .join("\n");
}

const ACME_SETTINGS: OrganizationSettings = {
  ...LEMNARIA_SETTINGS,
  displayName: "Acme",
  usesDeploymentNotificationAddress: false,
  usesDeploymentShopPhone: false,
  usesDeploymentOrigin: false,
};

function directoryWithAcmeHosts(domains: readonly FakeDomain[]) {
  return new FakeOrganizationDirectory({
    organizations: [LEMNARIA, ACME],
    domains,
  });
}

/** Acme on its own canonical host, Lemnaria the fallback. */
function useAcmeOnItsOwnHost(): void {
  seedSettings(ACME_ORGANIZATION, ACME_SETTINGS);
  useOrganizationDirectory(
    directoryWithAcmeHosts([
      { host: ACME_HOST, organizationId: ACME.id, isCanonical: true },
    ]),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  errorLines = vi.spyOn(console, "error").mockImplementation(() => undefined);
  warnLines = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, ORDINARY_SECRET);
  vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, PUBLIC_ORIGIN);
  vi.stubEnv(FAKE_MAIL_FLAG, "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------------------------------

async function visitorHostOf(
  organization: typeof ACME_ORGANIZATION,
): Promise<VisitorHost> {
  const pending = readVisitorHost(organization);
  await vi.advanceTimersByTimeAsync(LONGER_THAN_ANY_READ_WAIT_MS);
  return pending;
}

const DEPLOYMENT = { kind: "public-origin" } as const;
const NONE = { kind: "none" } as const;

describe("readVisitorHost: the host an organization's own visitors are on, from its rows", () => {
  it("is the deployment's for an organization whose settings say it uses the deployment's origin, with no entry read", async () => {
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("not asked")),
      listOrganizations: () => Promise.reject(new Error("not asked")),
      readHostDirectory: () => Promise.reject(new Error("not asked")),
    } as unknown as OrganizationDirectory);

    expect(await visitorHostOf(LEMNARIA_ORGANIZATION_ID)).toEqual(DEPLOYMENT);
  });

  it("is the organization's canonical host when its settings say it has one of its own", async () => {
    useAcmeOnItsOwnHost();

    expect(await visitorHostOf(ACME_ORGANIZATION)).toEqual({
      kind: "host",
      hostname: ACME_HOST,
    });
  });

  it("is the deployment's, as today, for settings that cannot be read: rejected or never answered", async () => {
    useAcmeOnItsOwnHost();
    probeSettingsStore(ACME_ORGANIZATION, () =>
      Promise.reject(new Error("settings down")),
    );
    const rejected = await visitorHostOf(ACME_ORGANIZATION);
    probeSettingsStore(
      ACME_ORGANIZATION,
      () => new Promise<OrganizationSettings>(() => undefined),
    );
    const hanging = await visitorHostOf(ACME_ORGANIZATION);

    expect([rejected, hanging]).toEqual([DEPLOYMENT, DEPLOYMENT]);
  });

  it.each([
    [
      "no canonical host",
      () =>
        directoryWithAcmeHosts([{ host: ACME_HOST, organizationId: ACME.id }]),
    ],
    [
      "a canonical host the origin maker refuses",
      () =>
        directoryWithAcmeHosts([
          {
            host: "acme.localhost",
            organizationId: ACME.id,
            isCanonical: true,
          },
        ]),
    ],
    [
      "no entry in the directory",
      () =>
        new FakeOrganizationDirectory({
          organizations: [LEMNARIA],
          domains: [],
        }),
    ],
    [
      "a directory that fails",
      () =>
        ({
          resolveHost: () => Promise.reject(new Error("directory down")),
          listOrganizations: () => Promise.reject(new Error("directory down")),
          readHostDirectory: () => Promise.reject(new Error("directory down")),
        }) as unknown as OrganizationDirectory,
    ],
  ])(
    "is none for an organization that has its own host to use and %s",
    async (_name, directoryOf) => {
      seedSettings(ACME_ORGANIZATION, ACME_SETTINGS);
      useOrganizationDirectory(directoryOf());

      expect(await visitorHostOf(ACME_ORGANIZATION)).toEqual(NONE);
    },
  );
});

// ---------------------------------------------------------------------------------------------------------------------

async function statusOfChallengeFor(
  organization: typeof ACME_ORGANIZATION,
): Promise<number | undefined> {
  const pending = refusalOfChallenge({
    organization,
    body: { turnstileToken: SENTINEL_TOKEN },
    expectedAction: ACTION,
  });
  await vi.advanceTimersByTimeAsync(LONGER_THAN_ANY_READ_WAIT_MS);
  return (await pending)?.status;
}

describe("the account routes' challenge: each organization is judged on its own host", () => {
  beforeEach(useAcmeOnItsOwnHost);

  it("passes an organization's challenge answered for its own host", async () => {
    siteverifyAnswers(answerForHost(ACME_HOST));

    expect(await statusOfChallengeFor(ACME_ORGANIZATION)).toBeUndefined();
  });

  it("refuses a challenge passed on Lemnaria's host when it is used on another organization, and the reverse", async () => {
    siteverifyAnswers(answerForHost(LEMNARIA_HOST));
    const lemnariasOnAcme = await statusOfChallengeFor(ACME_ORGANIZATION);
    const lemnariasOnLemnaria = await statusOfChallengeFor(
      LEMNARIA_ORGANIZATION_ID,
    );
    siteverifyAnswers(answerForHost(ACME_HOST));
    const acmesOnLemnaria = await statusOfChallengeFor(
      LEMNARIA_ORGANIZATION_ID,
    );

    expect([lemnariasOnAcme, lemnariasOnLemnaria, acmesOnLemnaria]).toEqual([
      403,
      undefined,
      403,
    ]);
  });

  it("compares the case-insensitively written hostname of the answer with the organization's host", async () => {
    siteverifyAnswers(answerForHost(ACME_HOST.toUpperCase()));

    expect(await statusOfChallengeFor(ACME_ORGANIZATION)).toBeUndefined();
  });

  it("refuses an organization with no usable host of its own even a challenge passed on Lemnaria's host, answering 503 without asking siteverify", async () => {
    useOrganizationDirectory(
      directoryWithAcmeHosts([{ host: ACME_HOST, organizationId: ACME.id }]),
    );
    siteverifyAnswers(answerForHost(LEMNARIA_HOST));

    expect(await statusOfChallengeFor(ACME_ORGANIZATION)).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(errorLines.mock.calls[0]).toEqual([
      VISITOR_HOST_MISSING_LINE,
      { organizationId: ACME_ORGANIZATION },
    ]);
  });

  it("needs no public origin for an organization that has a host of its own", async () => {
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "");
    siteverifyAnswers(answerForHost(ACME_HOST));

    expect(await statusOfChallengeFor(ACME_ORGANIZATION)).toBeUndefined();
  });

  it.each([
    ["a Host of another organization", { host: LEMNARIA_HOST }],
    [
      "an x-forwarded-host of Lemnaria",
      { host: ACME_HOST, "x-forwarded-host": LEMNARIA_HOST },
    ],
  ])("does not move with the request's headers: %s", async (_name, headers) => {
    setRequestHeaders(headers);
    siteverifyAnswers(answerForHost(ACME_HOST));
    const forItsOwnHost = await statusOfChallengeFor(ACME_ORGANIZATION);
    siteverifyAnswers(answerForHost(LEMNARIA_HOST));
    const forTheRequestsHost = await statusOfChallengeFor(ACME_ORGANIZATION);

    expect([forItsOwnHost, forTheRequestsHost]).toEqual([undefined, 403]);
  });

  it("does not move under a trusted host source either", async () => {
    serveRequestsFrom(LEMNARIA_HOST);
    siteverifyAnswers(answerForHost(LEMNARIA_HOST));

    expect(await statusOfChallengeFor(ACME_ORGANIZATION)).toBe(403);
  });

  it("KNOWN LIMIT: while another organization's settings cannot be read, it accepts a challenge passed on Lemnaria's host, as it can today (D10), and not its own", async () => {
    probeSettingsStore(ACME_ORGANIZATION, () =>
      Promise.reject(new Error("settings down")),
    );
    siteverifyAnswers(answerForHost(LEMNARIA_HOST));
    const lemnariasHost = await statusOfChallengeFor(ACME_ORGANIZATION);
    siteverifyAnswers(answerForHost(ACME_HOST));
    const ownHost = await statusOfChallengeFor(ACME_ORGANIZATION);

    expect([lemnariasHost, ownHost]).toEqual([undefined, 403]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

const SIGN_UP_REQUEST = {
  scope: THE_PLATFORM,
  expectedHost: { kind: "host", hostname: SIGN_UP_HOST },
  token: SENTINEL_TOKEN,
  expectedAction: ACTION,
} as const;

describe("verifyTurnstile for a host the caller names", () => {
  it("passes only a challenge answered for that host, without reading LEMNARIA_PUBLIC_ORIGIN", async () => {
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "");
    siteverifyAnswers(answerForHost(SIGN_UP_HOST));
    const forTheNamedHost = await verifyTurnstile(SIGN_UP_REQUEST);
    siteverifyAnswers(answerForHost(LEMNARIA_HOST));
    const forAnotherHost = await verifyTurnstile(SIGN_UP_REQUEST);

    expect([forTheNamedHost, forAnotherHost]).toEqual(["passed", "failed"]);
  });

  it.each([
    ["an answer with no hostname", { success: true, action: ACTION }],
    ["an answer with an empty hostname", answerForHost("")],
  ])("never lets an absent expected host equal %s", async (_name, answer) => {
    siteverifyAnswers(answer);

    const outcomes = [
      await verifyTurnstile({
        ...SIGN_UP_REQUEST,
        expectedHost: { kind: "host", hostname: "" },
      }),
      await verifyTurnstile({ ...SIGN_UP_REQUEST, expectedHost: NONE }),
    ];

    expect(outcomes).toEqual(["not-configured", "not-configured"]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a caller with no host as not configured, naming the platform on the constant line and the event", async () => {
    await verifyTurnstile({ ...SIGN_UP_REQUEST, expectedHost: NONE });

    expect(errorLines.mock.calls).toEqual([
      [VISITOR_HOST_MISSING_LINE, { organizationId: THE_PLATFORM }],
      [
        "[account]",
        {
          organizationId: THE_PLATFORM,
          event: "turnstile",
          outcome: "unavailable",
        },
      ],
    ]);
  });

  it("asks a caller's reader for the host once, after the secret is known and only to judge a challenge", async () => {
    const readHost = vi.fn(() =>
      Promise.resolve<VisitorHost>({ kind: "host", hostname: SIGN_UP_HOST }),
    );
    siteverifyAnswers(answerForHost(SIGN_UP_HOST));
    const judged = await verifyTurnstile({
      ...SIGN_UP_REQUEST,
      expectedHost: readHost,
    });
    vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, "");
    const withoutSecret = await verifyTurnstile({
      ...SIGN_UP_REQUEST,
      expectedHost: readHost,
    });

    expect([judged, withoutSecret]).toEqual(["passed", "not-configured"]);
    expect(readHost).toHaveBeenCalledTimes(1);
  });

  it("reads no host under a documented test secret in the loopback e2e environment", async () => {
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "http://localhost:3000");
    vi.stubEnv(FAKE_MAIL_FLAG, "1");
    vi.stubEnv(
      TURNSTILE_SECRET_KEY_VARIABLE,
      "1x0000000000000000000000000000000AA",
    );
    const readHost = vi.fn(() => Promise.resolve<VisitorHost>(NONE));
    siteverifyAnswers({ success: true });

    const outcome = await verifyTurnstile({
      ...SIGN_UP_REQUEST,
      expectedHost: readHost,
    });

    expect(outcome).toBe("passed");
    expect(readHost).not.toHaveBeenCalled();
  });

  it("refuses as not configured, without asking siteverify, when a caller's reader throws, and writes nothing of what it threw", async () => {
    const outcome = await verifyTurnstile({
      ...SIGN_UP_REQUEST,
      expectedHost: () => Promise.reject(new Error(SENTINEL_ADDRESS)),
    });

    expect(outcome).toBe("not-configured");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(everythingWritten()).not.toContain(SENTINEL_ADDRESS);
  });

  it("keeps the deployment's own messages for the deployment's host", async () => {
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, "");
    await verifyTurnstile({ ...SIGN_UP_REQUEST, expectedHost: DEPLOYMENT });

    expect(errorLines.mock.calls[0]).toEqual([
      PUBLIC_ORIGIN_MISSING_LINE,
      { organizationId: THE_PLATFORM },
    ]);
  });
});

describe("the platform's sign-up uses both checks, and its lines name the platform and hold nothing of the visitor", () => {
  it("writes a turnstile line for each way a verdict is not a pass", async () => {
    siteverifyAnswers(answerForHost(LEMNARIA_HOST));
    await verifyTurnstile(SIGN_UP_REQUEST);
    fetchMock.mockRejectedValue(
      new Error(`boom ${SENTINEL_TOKEN} ${SENTINEL_ADDRESS}`),
    );
    await verifyTurnstile(SIGN_UP_REQUEST);
    vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, "");
    await verifyTurnstile(SIGN_UP_REQUEST);

    expect(warnLines.mock.calls).toEqual([
      [
        "[account]",
        {
          organizationId: THE_PLATFORM,
          event: "turnstile",
          outcome: "refused",
        },
      ],
    ]);
    expect(errorLines.mock.calls.map((call) => call[0] as unknown)).toEqual([
      "[account]",
      SECRET_MISSING_LINE,
      "[account]",
    ]);
    expect(everythingWritten()).toContain(THE_PLATFORM);
    expect(everythingWritten()).not.toContain(SENTINEL_TOKEN);
    expect(everythingWritten()).not.toContain(SENTINEL_ADDRESS);
    expect(everythingWritten()).not.toContain(ORDINARY_SECRET);
  });

  it("writes one breach-check line for the platform when the service is unreachable, with nothing of the password", async () => {
    fetchMock.mockRejectedValue(
      new Error(`boom ${SENTINEL_PASSWORD} ${SENTINEL_ADDRESS}`),
    );

    const outcome = await isBreachedPassword(THE_PLATFORM, SENTINEL_PASSWORD);

    expect(outcome).toBe("unknown");
    expect(errorLines.mock.calls).toEqual([
      [
        "[account]",
        {
          organizationId: THE_PLATFORM,
          event: "breach-check",
          outcome: "unavailable",
        },
      ],
    ]);
    expect(everythingWritten()).not.toContain(SENTINEL_PASSWORD);
    expect(everythingWritten()).not.toContain(SENTINEL_ADDRESS);
  });

  it("judges the breach check for the platform exactly as for an organization", async () => {
    const asked: string[] = [];
    fetchMock.mockImplementation((address) => {
      asked.push(address as string);
      return Promise.resolve(new Response("", { status: 200 }));
    });

    const forThePlatform = await isBreachedPassword(
      THE_PLATFORM,
      SENTINEL_PASSWORD,
    );
    const forAnOrganization = await isBreachedPassword(
      ACME_ORGANIZATION,
      SENTINEL_PASSWORD,
    );

    expect([forThePlatform, forAnOrganization]).toEqual([
      "not-breached",
      "not-breached",
    ]);
    expect(new Set(asked).size).toBe(1);
  });
});
