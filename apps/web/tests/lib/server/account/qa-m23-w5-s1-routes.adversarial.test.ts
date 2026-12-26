import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import { TURNSTILE_SECRET_KEY_VARIABLE } from "@/lib/server/account/turnstile-verification";
import { FAKE_MAIL_FLAG } from "@/lib/server/mail/fake-mail-flag";

import { ACME, ACME_HOST } from "../organization/directory-for-tests";
import {
  drainAfterTasks,
  forgetAfterTasks,
} from "../../../support/after-queue";
import {
  PUBLIC_ORIGIN,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  freshOrganizationAwareAccountWorld,
  wireOf,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import { useMailReadyOrganizations } from "../../../support/mail-ready-organizations";
import {
  SETTINGS_SLOT,
  settingsStoreOfTest,
  replaceSettingsStore,
} from "../../../support/organization-settings-world";
import {
  currentOrganizationDirectory,
  serveRequestsFrom,
} from "../../../support/request-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountKitchenStoreModule(),
  ),
);
vi.mock("@/lib/server/contact/sent-mark-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSentMarkStoreModule(),
  ),
);
vi.mock("@/lib/server/account/breached-password", () =>
  import("../../../support/account-world").then((world) =>
    world.breachedPasswordModule(),
  ),
);
vi.mock("@/lib/server/mail/create-customer-mail-sender", () =>
  import("../../../support/account-world").then((world) =>
    world.customerMailSenderModule(),
  ),
);
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});

const { POST: signInRoute } = await import("@/app/api/account/login/route");
const { POST: registerRoute } = await import(
  "@/app/api/account/register/route"
);
const { POST: requestResetRoute } = await import(
  "@/app/api/account/password-reset/request/route"
);

// W5-S1 adversarial pass, through the three real account routes with the real verifyTurnstile (a stubbed network): the
// challenge's reads, answers and refusals must not depend on whether an address is known, and a challenge that is
// refused reaches no account store. The routes' ordinary behaviour is in the neighbouring suites.

const ORDINARY_SECRET = "a-secret-that-is-not-a-documented-test-one";
const LEMNARIA_PUBLIC_HOST = new URL(PUBLIC_ORIGIN).hostname;
const KNOWN_ADDRESS = "known.visitor@example.test";
const UNKNOWN_ADDRESS = "nobody.at.all@example.test";
const PASSWORD = "a registration passphrase 55";
/** Not the known account's: the right one, on an address not yet confirmed, also sends its confirmation again. */
const WRONG_PASSWORD = "another passphrase altogether 66";
const NETWORK = { "x-forwarded-for": "192.0.2.10" };

type Home = "acme" | "lemnaria";
const HOMES: readonly (readonly [
  Home,
  string | undefined,
  string,
  OrganizationId,
])[] = [
  ["acme", ACME_HOST, ACME_HOST, ACME.id],
  ["lemnaria", undefined, LEMNARIA_PUBLIC_HOST, LEMNARIA_ORGANIZATION_ID],
];

let organizationWorld: OrganizationAwareAccountWorld;
let fetchMock: MockInstance<typeof fetch>;
let console_: ReturnType<typeof captureConsole>;
let settingsReads: Map<OrganizationId, number>;
let hostDirectoryReads: number;

function countSettingsReadsOf(organization: OrganizationId): void {
  const inner = settingsStoreOfTest(organization);
  replaceSettingsStore(organization, {
    read: () => {
      settingsReads.set(
        organization,
        (settingsReads.get(organization) ?? 0) + 1,
      );
      return inner.read();
    },
  });
}

beforeEach(() => {
  organizationWorld = freshOrganizationAwareAccountWorld([
    LEMNARIA_ORGANIZATION_ID,
    ACME.id,
  ]);
  freshAccountWorld();
  forgetAfterTasks();
  console_ = captureConsole();
  useMailReadyOrganizations();
  settingsReads = new Map();
  hostDirectoryReads = 0;
  countSettingsReadsOf(ACME.id);
  countSettingsReadsOf(LEMNARIA_ORGANIZATION_ID);
  const directory = currentOrganizationDirectory() as unknown as {
    readHostDirectory: () => Promise<unknown>;
  };
  const read = directory.readHostDirectory.bind(directory);
  directory.readHostDirectory = () => {
    hostDirectoryReads += 1;
    return read();
  };
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, ORDINARY_SECRET);
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
  vi.stubEnv(FAKE_MAIL_FLAG, "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function siteverifyAnswersForHost(hostname: unknown, action: string): void {
  fetchMock.mockImplementation(() =>
    Promise.resolve(
      new Response(JSON.stringify({ success: true, action, hostname }), {
        status: 200,
      }),
    ),
  );
}

type Route = "login" | "register" | "reset";
const ROUTES: Readonly<
  Record<Route, { path: string; action: string; call: typeof signInRoute }>
> = {
  login: { path: "/api/account/login", action: "login", call: signInRoute },
  register: {
    path: "/api/account/register",
    action: "register",
    call: registerRoute,
  },
  reset: {
    path: "/api/account/password-reset/request",
    action: "reset",
    call: requestResetRoute,
  },
};

function bodyFor(route: Route, email: string) {
  const challenge = { turnstileToken: "a-token" };
  if (route === "login") {
    return { email, password: WRONG_PASSWORD, ...challenge };
  }
  if (route === "register") {
    return {
      email,
      password: PASSWORD,
      locale: "ro",
      privacyNoticeVersion: "2026-10-draft",
      ...challenge,
    };
  }
  return { email, ...challenge };
}

async function post(
  host: string | undefined,
  route: Route,
  email: string,
  turnstileHostname: string,
): Promise<Response> {
  const { path, action, call } = ROUTES[route];
  siteverifyAnswersForHost(turnstileHostname, action);
  if (host === undefined) {
    serveRequestsFrom("unmapped.fallback.example");
  } else {
    serveRequestsFrom(host);
  }
  return call(
    accountRequest(path, {
      method: "POST",
      json: bodyFor(route, email),
      headers: NETWORK,
    }),
  );
}

function statusOf(wire: string): number {
  return (JSON.parse(wire) as [number])[0];
}

interface Measured {
  readonly wire: string;
  readonly settingsReads: number;
  readonly hostDirectoryReads: number;
  readonly siteverifyCalls: number;
}

async function measured(call: () => Promise<Response>): Promise<Measured> {
  Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
  settingsReads.clear();
  hostDirectoryReads = 0;
  fetchMock.mockClear();
  const answer = await call();
  await drainAfterTasks();
  return {
    wire: await wireOf(answer),
    settingsReads: [...settingsReads.values()].reduce((sum, n) => sum + n, 0),
    hostDirectoryReads,
    siteverifyCalls: fetchMock.mock.calls.length,
  };
}

/** Asked of the store itself, so the count of what the routes asked is left alone. */
async function kindOfAccountAt(
  organization: OrganizationId,
  address: string,
): Promise<string> {
  const { accounts } = organizationWorld.storesOf(organization);
  return (await accounts.findByNormalForm(address)).kind;
}

describe.each(HOMES)(
  "on the %s host, what the challenge does does not depend on whether an address is known",
  (_home, host, ownHostname, organization) => {
    it.each(["login", "register", "reset"] as const)(
      "%s: a known and an unknown address are answered alike, with the same reads and the same siteverify calls",
      async (route) => {
        await measured(() =>
          post(host, "register", KNOWN_ADDRESS, ownHostname),
        );
        expect(await kindOfAccountAt(organization, KNOWN_ADDRESS)).toBe(
          "found",
        );
        expect(await kindOfAccountAt(organization, UNKNOWN_ADDRESS)).not.toBe(
          "found",
        );
        const known = await measured(() =>
          post(host, route, KNOWN_ADDRESS, ownHostname),
        );
        const unknown = await measured(() =>
          post(host, route, UNKNOWN_ADDRESS, ownHostname),
        );

        expect(known).toEqual(unknown);
        expect(known.siteverifyCalls).toBe(1);
      },
    );

    it.each(["login", "register", "reset"] as const)(
      "%s: a challenge answered for another host is refused 403 alike for both, and no account store is asked",
      async (route) => {
        const foreign = "somebody-elses.example";
        const asked = organizationWorld.asked;

        const known = await measured(() =>
          post(host, route, KNOWN_ADDRESS, foreign),
        );
        const unknown = await measured(() =>
          post(host, route, UNKNOWN_ADDRESS, foreign),
        );

        expect(statusOf(known.wire)).toBe(403);
        expect(known).toEqual(unknown);
        expect(asked.accounts).toEqual([]);
        expect(asked.sessions).toEqual([]);
        expect(console_.everything()).not.toContain(KNOWN_ADDRESS);
      },
    );
  },
);

describe("a token passed on one organization's host is not accepted on the other's, through the routes", () => {
  it.each(["login", "register", "reset"] as const)(
    "%s: Lemnaria's token on Acme and Acme's token on Lemnaria are both 403",
    async (route) => {
      const lemnariasOnAcme = await measured(() =>
        post(ACME_HOST, route, UNKNOWN_ADDRESS, LEMNARIA_PUBLIC_HOST),
      );
      const acmesOnLemnaria = await measured(() =>
        post(undefined, route, UNKNOWN_ADDRESS, ACME_HOST),
      );

      expect([
        statusOf(lemnariasOnAcme.wire),
        statusOf(acmesOnLemnaria.wire),
      ]).toEqual([403, 403]);
    },
  );

  it("an organization with no usable host answers every route with the same 503 as a deployment with no secret, without asking siteverify", async () => {
    const directory = currentOrganizationDirectory() as unknown as {
      readHostDirectory: () => Promise<unknown[]>;
    };
    const read = directory.readHostDirectory.bind(directory);
    directory.readHostDirectory = async () =>
      (await read()).map((entry) => {
        const held = entry as { organization: { id: number } };
        return held.organization.id === ACME.id
          ? { ...held, canonical: { kind: "none" } }
          : entry;
      });

    for (const route of ["login", "register", "reset"] as const) {
      const withoutHost = await measured(() =>
        post(ACME_HOST, route, UNKNOWN_ADDRESS, ACME_HOST),
      );
      vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, "");
      const withoutSecret = await measured(() =>
        post(ACME_HOST, route, UNKNOWN_ADDRESS, ACME_HOST),
      );
      vi.stubEnv(TURNSTILE_SECRET_KEY_VARIABLE, ORDINARY_SECRET);

      expect(statusOf(withoutHost.wire)).toBe(503);
      expect(withoutHost.wire).toBe(withoutSecret.wire);
      expect(withoutHost.siteverifyCalls).toBe(0);
    }
  });
});
