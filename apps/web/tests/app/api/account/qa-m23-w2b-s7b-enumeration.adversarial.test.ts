import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACCOUNT_REGISTER_MAIL_BY_ADDRESS_POLICY,
  ACCOUNT_RESET_MAIL_BY_ADDRESS_POLICY,
} from "@/lib/server/rate-limit/limit-policy";

import {
  EMAIL_CHANGE_MAIL_POLICY_NAME,
  DEFAULT_PASSWORD,
  PUBLIC_ORIGIN,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  hashOf,
  limiterLedger,
  wireOf,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import {
  drainAfterTasks,
  forgetAfterTasks,
} from "../../../support/after-queue";
import {
  LEMNARIA_DISPLAY_NAME,
  replaceSettingsRow,
  useAcmeNamed,
  useMailReadyOrganizations,
  useOrganizationsWithoutCanonicalHost,
} from "../../../support/mail-ready-organizations";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import { resetSettingsWorld } from "../../../support/organization-settings-world";
import { resetRequestWorld } from "../../../support/request-world-state";
import {
  fakeMillisecondsToSettle,
  probe,
  settingsAnsweringAfter,
  settingsFailing,
  watchLimiterOf,
} from "../../../support/qa-m23-w2b-s7b-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  ACME,
  ACME_HOST,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import {
  HOST_OF_A,
  ORGANIZATION_A,
  plantClient,
  worldOfAAndB,
  type PlantedClient,
} from "./two-organization-account-fixtures";

/**
 * M23 W2b S7b, adversarial: enumeration. Registration, the reset request and the address change are asked for an address
 * with an account, one without, and one whose account is unconfirmed, and for each of them with the address's own mail
 * bucket spent, under every state the organization's identity can be in (resolved, slow, hanging, every kind of
 * unreadable, a refused name, no origin, no sender). Whatever the state, the answer, the calls before it (the store's,
 * the settings', the sender's, the limiter's), the log lines before it and the moment of it are the same for every address,
 * the real stores answering and the limiter counting for real. Nothing that tells an address from another may be seen.
 */
vi.mock("@/account/profile/email-change-enabled", () => ({
  EMAIL_CHANGE_ENABLED: true,
}));
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/qa-m23-w2b-s7b-world").then((world) =>
    world.recordingAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/qa-m23-w2b-s7b-world").then((world) =>
    world.recordingSessionStoreModule(),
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
vi.mock("@/lib/server/account/turnstile-verification", () =>
  import("../../../support/account-world").then((world) =>
    world.turnstileModule(),
  ),
);
vi.mock("@/lib/server/account/breached-password", () => ({
  isBreachedPassword: () => Promise.resolve("not-breached" as const),
}));
vi.mock("@/lib/server/account/password-hash", async (original) => {
  const actual =
    await original<typeof import("@/lib/server/account/password-hash")>();
  const world = await import("../../../support/account-world");
  return {
    ...actual,
    hashPassword: () => world.hashOf("a hash that costs nothing here"),
    checkPassword: ({ password }: { password: string }) =>
      Promise.resolve(
        password.normalize("NFKC") === world.DEFAULT_PASSWORD
          ? ("match" as const)
          : ("mismatch" as const),
      ),
  };
});
vi.mock("@/lib/server/mail/create-customer-mail-sender", () =>
  import("../../../support/qa-m23-w2b-s7b-world").then((world) =>
    world.probedSenderFactory(),
  ),
);
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});

const { POST: registerRoute } = await import(
  "@/app/api/account/register/route"
);
const { POST: requestResetRoute } = await import(
  "@/app/api/account/password-reset/request/route"
);
const { POST: requestChangeRoute } = await import(
  "@/app/api/account/email-change/route"
);

const A: OrganizationId = ORGANIZATION_A.id;
const PASSWORD = "a registration passphrase 55";
const OWNER = "owner@example.test";
const TYPED = "someone@example.test";
const MAIL_WAIT_MS = 5_000;

let world: OrganizationAwareAccountWorld;
let capture: ReturnType<typeof captureConsole>;

beforeEach(() => {
  capture = captureConsole();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  limiterLedger.reset();
});

function startWorld(): void {
  vi.useRealTimers();
  resetRequestWorld();
  freshAccountWorld();
  world = worldOfAAndB();
  forgetAfterTasks();
  probe.reset();
  resetSettingsWorld();
  useMailReadyOrganizations();
  watchLimiterOf(A);
}

// ---------------------------------------------------------------------------------------------------------------------
// The states of the identity

interface IdentityState {
  readonly name: string;
  readonly arrange: () => void;
  /** `undefined`: the organization's mail can be written. Otherwise, the fake milliseconds the answer waits. */
  readonly unavailableAt?: number;
  /** For a resolved state, when its answer comes. */
  readonly readyAt?: number;
}

const OWN_ROW = settingsWithOwnAddress();

const IDENTITY_STATES: readonly IdentityState[] = [
  {
    name: "resolved",
    arrange: () => {
      settingsAnsweringAfter(A, 0);
    },
    readyAt: 0,
  },
  {
    name: "resolved with no address of its own",
    arrange: () => {
      settingsAnsweringAfter(A, 0, settingsWithOwnAddress(null));
    },
    readyAt: 0,
  },
  {
    name: "slow, answering at 4,999 ms",
    arrange: () => {
      settingsAnsweringAfter(A, MAIL_WAIT_MS - 1);
    },
    readyAt: MAIL_WAIT_MS - 1,
  },
  {
    name: "slow, answering at 5,001 ms",
    arrange: () => {
      settingsAnsweringAfter(A, MAIL_WAIT_MS + 1);
    },
    unavailableAt: MAIL_WAIT_MS,
  },
  {
    name: "hanging",
    arrange: () => {
      settingsFailing(A, "hangs");
    },
    unavailableAt: MAIL_WAIT_MS,
  },
  {
    name: "rejecting",
    arrange: () => {
      settingsFailing(A, "rejects");
    },
    unavailableAt: 0,
  },
  {
    name: "throwing",
    arrange: () => {
      settingsFailing(A, "throws");
    },
    unavailableAt: 0,
  },
  {
    name: "no row",
    arrange: () => {
      settingsFailing(A, "no-row");
    },
    unavailableAt: 0,
  },
  {
    name: "answering with a value that cannot be read",
    arrange: () => {
      settingsFailing(A, "hostile-value");
    },
    unavailableAt: 0,
  },
  {
    name: "a row that offers no language the platform serves",
    arrange: () => {
      replaceSettingsRow(A, {
        ...OWN_ROW,
        locales: ["en"],
        defaultLocale: "en",
      });
    },
    unavailableAt: 0,
  },
  {
    name: "a name that cannot stand as a sender's",
    arrange: () => {
      useAcmeNamed("Ac\u202eme");
    },
    unavailableAt: 0,
  },
  {
    name: "no canonical host",
    arrange: useOrganizationsWithoutCanonicalHost,
    unavailableAt: 0,
  },
  {
    name: "a canonical host that is no public name (a.localhost)",
    arrange: () => {
      useOrganizationDirectory(
        new FakeOrganizationDirectory({
          organizations: [
            { ...LEMNARIA, displayName: LEMNARIA_DISPLAY_NAME },
            ACME,
          ],
          domains: [
            { host: ACME_HOST, organizationId: ACME.id },
            { host: "a.localhost", organizationId: ACME.id, isCanonical: true },
          ],
        }),
      );
      replaceSettingsRow(A, OWN_ROW);
    },
    unavailableAt: 0,
  },
  {
    name: "no sender to be built",
    arrange: () => {
      probe.senderMode = "unavailable";
    },
    unavailableAt: 0,
  },
];

// ---------------------------------------------------------------------------------------------------------------------
// The paths, and the states of an address

type AddressState = "unknown" | "with an account" | "unconfirmed";

interface Path {
  readonly name: string;
  readonly spentPolicy: string;
  /** Registration's statements differ by name between a free address and a held one, by design (L4a). */
  readonly statementsDifferByName: boolean;
  readonly plant: (state: AddressState) => Promise<void>;
  readonly send: () => Promise<Response>;
}

function postToA(path: string, json: unknown, cookie?: string) {
  serveRequestsFrom(HOST_OF_A);
  return accountRequest(path, {
    method: "POST",
    json,
    ...(cookie === undefined ? {} : { cookie }),
    headers: { "x-forwarded-for": "192.0.2.10" },
  });
}

async function plantAccountOfA(
  state: AddressState,
  email: string,
): Promise<void> {
  if (state === "unknown") return;
  if (state === "with an account") {
    await plantClient(world, A, email);
    return;
  }
  await world.storesOf(A).accounts.createUnverified({
    email,
    emailNormalForm: email,
    phone: undefined,
    locale: "ro",
    privacyNoticeVersion: "placeholder",
    passwordHash: await hashOf(DEFAULT_PASSWORD),
  });
}

let owner: PlantedClient;

const PATHS: readonly Path[] = [
  {
    name: "registration",
    spentPolicy: ACCOUNT_REGISTER_MAIL_BY_ADDRESS_POLICY.name,
    statementsDifferByName: true,
    plant: (state) => plantAccountOfA(state, TYPED),
    send: () =>
      registerRoute(
        postToA("/api/account/register", {
          email: TYPED,
          password: PASSWORD,
          locale: "ro",
          privacyNoticeVersion: "2026-10-draft",
        }),
      ),
  },
  {
    name: "the reset request",
    spentPolicy: ACCOUNT_RESET_MAIL_BY_ADDRESS_POLICY.name,
    statementsDifferByName: false,
    plant: (state) => plantAccountOfA(state, TYPED),
    send: () =>
      requestResetRoute(
        postToA("/api/account/password-reset/request", { email: TYPED }),
      ),
  },
  {
    name: "the address change request",
    spentPolicy: EMAIL_CHANGE_MAIL_POLICY_NAME,
    statementsDifferByName: false,
    plant: async (state) => {
      owner = await plantClient(world, A, OWNER);
      limiterLedger.knowAccount(owner.accountId);
      await plantAccountOfA(state, TYPED);
    },
    send: () =>
      requestChangeRoute(
        postToA(
          "/api/account/email-change",
          { currentPassword: DEFAULT_PASSWORD, newEmail: TYPED },
          owner.cookie,
        ),
      ),
  },
];

interface Observation {
  readonly status: number;
  readonly wire: string;
  readonly settledAt: number | undefined;
  readonly calls: string[];
  readonly counted: string[];
  readonly lines: string[];
}

const FIRST_IDENTITY_STATE: IdentityState = (() => {
  const [first] = IDENTITY_STATES;
  if (first === undefined) throw new Error("no identity state");
  return first;
})();

let isWarm = false;

/** The first request of a file loads what the routes import lazily: that is not time the identity waited. */
async function warmUp(): Promise<void> {
  if (isWarm) return;
  isWarm = true;
  for (const path of PATHS) {
    await observe(path, FIRST_IDENTITY_STATE, "unknown", {
      isSpent: false,
    });
  }
}

async function observe(
  path: Path,
  identity: IdentityState,
  address: AddressState,
  { isSpent }: { isSpent: boolean },
): Promise<Observation> {
  await warmUp();
  startWorld();
  await path.plant(address);
  identity.arrange();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
  probe.events.length = 0;
  limiterLedger.counted.length = 0;
  if (isSpent) limiterLedger.refusing.set(path.spentPolicy, 1);
  const linesBefore = capture.accountLines().length;
  const pending = path.send();
  const settledAt = await fakeMillisecondsToSettle(pending);
  const answer = await pending;
  const observation: Observation = {
    status: answer.status,
    wire: await wireOf(answer),
    settledAt,
    calls: probe.events.map((event) =>
      path.statementsDifferByName && event.startsWith("accounts.")
        ? "accounts.<statement>"
        : event,
    ),
    counted: [...limiterLedger.counted],
    lines: capture
      .accountLines()
      .slice(linesBefore)
      .map(
        ({ event, outcome, policy }) => `${event}/${outcome}/${policy ?? ""}`,
      ),
  };
  await drainAfterTasks();
  limiterLedger.counted.length = 0;
  return observation;
}

describe.each(PATHS)("$name", (path) => {
  describe.each(IDENTITY_STATES)(
    "with an identity that is $name",
    (identity) => {
      it("answers, calls, counts, writes lines and takes the same for an address with an account, one without and one unconfirmed", async () => {
        const unknown = await observe(path, identity, "unknown", {
          isSpent: false,
        });
        const known = await observe(path, identity, "with an account", {
          isSpent: false,
        });
        const unconfirmed = await observe(path, identity, "unconfirmed", {
          isSpent: false,
        });

        expect(known).toEqual(unknown);
        expect(unconfirmed).toEqual(unknown);
        if (identity.unavailableAt === undefined) {
          expect(unknown.status).toBe(202);
          expect(unknown.settledAt).toBe(identity.readyAt);
          const built = unknown.calls.indexOf("sender-built");
          const askedAboutAnAddress = unknown.calls.findIndex(
            (call) =>
              call.startsWith("accounts.") || call.includes("mail-by-address"),
          );
          expect(unknown.calls.indexOf("settings-read")).toBeGreaterThanOrEqual(
            0,
          );
          expect(built).toBeGreaterThan(unknown.calls.indexOf("settings-read"));
          expect(askedAboutAnAddress).toBeGreaterThan(built);
        } else {
          expect(unknown.status).toBe(503);
          expect(unknown.settledAt).toBe(identity.unavailableAt);
          expect(
            unknown.calls.filter((call) => call.startsWith("accounts.")),
          ).toEqual([]);
          expect(unknown.calls).not.toContain("mail-sent");
        }
      });

      it("answers, calls, counts, writes lines and takes the same for an address with an account and one without when its mail bucket is spent", async () => {
        const unknown = await observe(path, identity, "unknown", {
          isSpent: true,
        });
        const known = await observe(path, identity, "with an account", {
          isSpent: true,
        });
        const unconfirmed = await observe(path, identity, "unconfirmed", {
          isSpent: true,
        });
        const notSpent = await observe(path, identity, "unknown", {
          isSpent: false,
        });

        expect(known).toEqual(unknown);
        expect(unconfirmed).toEqual(unknown);
        if (identity.unavailableAt !== undefined) {
          expect(unknown).toEqual(notSpent);
          expect(unknown.status).toBe(503);
        } else {
          expect(unknown.status).toBe(429);
          expect(unknown.settledAt).toBe(identity.readyAt);
        }
      });
    },
  );
});
