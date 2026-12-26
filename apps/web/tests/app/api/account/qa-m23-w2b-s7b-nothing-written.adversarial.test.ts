import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { scheduleEmailChangeRevertedNotice } from "@/lib/server/account/email-change-reverted-notice";
import { schedulePasswordChangedNotice } from "@/lib/server/account/password-changed-notice";

import {
  DEFAULT_PASSWORD,
  PUBLIC_ORIGIN,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  hashOf,
  limiterLedger,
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
import {
  fakeMillisecondsToSettle,
  probe,
  settingsAnsweringAfter,
  settingsFailing,
  watchLimiterOf,
} from "../../../support/qa-m23-w2b-s7b-world";
import { resetRequestWorld } from "../../../support/request-world-state";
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
  accountRowsOf,
  plantClient,
  plantPendingEmailChange,
  worldOfAAndB,
  type PlantedClient,
} from "./two-organization-account-fixtures";

/**
 * M23 W2b S7b, adversarial: nothing is written when no mail could be sent. For each of the seven callers of
 * `prepareAccountMail`, under every state of the identity that leaves no mail to send (and the one the parent commit had,
 * a missing sender), the accounts, tokens and sessions held afterwards, the stores asked, the limiter's buckets counted,
 * the lines written and the mail sent are the same as the parent's: no account, token, session or row is written, and no
 * limiter bucket is spent beyond what the parent commit spent before it knew.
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
const { POST: confirmChangeRoute } = await import(
  "@/app/api/account/email-change/confirm/route"
);
const { POST: signInRoute } = await import("@/app/api/account/login/route");

const A: OrganizationId = ORGANIZATION_A.id;
const PASSWORD = "a registration passphrase 55";
const OWNER = "owner@example.test";
const KNOWN = "known@example.test";
const UNKNOWN = "unknown@example.test";
const MOVED = "moved@example.test";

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

function postToA(path: string, json: unknown, cookie?: string) {
  serveRequestsFrom(HOST_OF_A);
  return accountRequest(path, {
    method: "POST",
    json,
    ...(cookie === undefined ? {} : { cookie }),
    headers: { "x-forwarded-for": "192.0.2.10" },
  });
}

async function plantUnconfirmed(email: string): Promise<void> {
  await world.storesOf(A).accounts.createUnverified({
    email,
    emailNormalForm: email,
    phone: undefined,
    locale: "ro",
    privacyNoticeVersion: "placeholder",
    passwordHash: await hashOf(DEFAULT_PASSWORD),
  });
}

// ---------------------------------------------------------------------------------------------------------------------

/** A state of the organization in which its mail cannot be written. */
interface Unavailable {
  readonly name: string;
  readonly arrange: () => void;
}

const OWN_ROW = settingsWithOwnAddress();

const UNAVAILABLE_STATES: readonly Unavailable[] = [
  {
    name: "no sender (the parent's own case)",
    arrange: () => void (probe.senderMode = "unavailable"),
  },
  {
    name: "settings that hang",
    arrange: () => {
      settingsFailing(A, "hangs");
    },
  },
  {
    name: "settings that reject",
    arrange: () => {
      settingsFailing(A, "rejects");
    },
  },
  {
    name: "settings read that throws",
    arrange: () => {
      settingsFailing(A, "throws");
    },
  },
  {
    name: "no settings row",
    arrange: () => {
      settingsFailing(A, "no-row");
    },
  },
  {
    name: "a settings value that cannot be read",
    arrange: () => {
      settingsFailing(A, "hostile-value");
    },
  },
  {
    name: "settings that answer at 5,001 ms",
    arrange: () => {
      settingsAnsweringAfter(A, 5_001);
    },
  },
  {
    name: "a row that offers no language",
    arrange: () => {
      replaceSettingsRow(A, {
        ...OWN_ROW,
        locales: ["en"],
        defaultLocale: "en",
      });
    },
  },
  {
    name: "a name a sender cannot carry",
    arrange: () => {
      useAcmeNamed("Ac\ue000me");
    },
  },
  { name: "no canonical host", arrange: useOrganizationsWithoutCanonicalHost },
  {
    name: "a canonical host with one label",
    arrange: () => {
      useOrganizationDirectory(
        new FakeOrganizationDirectory({
          organizations: [
            { ...LEMNARIA, displayName: LEMNARIA_DISPLAY_NAME },
            ACME,
          ],
          domains: [
            { host: ACME_HOST, organizationId: ACME.id },
            { host: "shop", organizationId: ACME.id, isCanonical: true },
          ],
        }),
      );
      replaceSettingsRow(A, OWN_ROW);
    },
  },
  {
    name: "a deployment with no origin, for an organization that uses it",
    arrange: () => {
      useMailReadyOrganizations();
      replaceSettingsRow(A, { ...OWN_ROW, usesDeploymentOrigin: true });
      vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "");
    },
  },
];

const PARENT_STATE: Unavailable = (() => {
  const [first] = UNAVAILABLE_STATES;
  if (first === undefined) throw new Error("no state");
  return first;
})();

interface Caller {
  readonly name: string;
  /** What is planted before the request, and the call that makes it; resolves to its answer's status, if it has one. */
  readonly run: () => Promise<number | undefined>;
  readonly plant: () => Promise<void>;
}

let owner: PlantedClient;
let changeToken: string;

const CALLERS: readonly Caller[] = [
  {
    name: "register-account (a new address)",
    plant: () => Promise.resolve(),
    run: async () => {
      const pending = registerRoute(
        postToA("/api/account/register", {
          email: UNKNOWN,
          password: PASSWORD,
          locale: "ro",
          privacyNoticeVersion: "2026-10-draft",
        }),
      );
      await fakeMillisecondsToSettle(pending);
      return (await pending).status;
    },
  },
  {
    name: "reset-password (an address with an account)",
    plant: async () => void (await plantClient(world, A, KNOWN)),
    run: async () => {
      const pending = requestResetRoute(
        postToA("/api/account/password-reset/request", { email: KNOWN }),
      );
      await fakeMillisecondsToSettle(pending);
      return (await pending).status;
    },
  },
  {
    name: "change-email (a request for a new address)",
    plant: async () => {
      owner = await plantClient(world, A, OWNER);
      limiterLedger.knowAccount(owner.accountId);
    },
    run: async () => {
      const pending = requestChangeRoute(
        postToA(
          "/api/account/email-change",
          { currentPassword: DEFAULT_PASSWORD, newEmail: MOVED },
          owner.cookie,
        ),
      );
      await fakeMillisecondsToSettle(pending);
      return (await pending).status;
    },
  },
  {
    name: "confirm-email-change (a live token)",
    plant: async () => {
      owner = await plantClient(world, A, OWNER);
      changeToken = await plantPendingEmailChange(world, owner, MOVED);
    },
    run: async () => {
      const pending = confirmChangeRoute(
        postToA("/api/account/email-change/confirm", { token: changeToken }),
      );
      await fakeMillisecondsToSettle(pending);
      return (await pending).status;
    },
  },
  {
    name: "sign-in (the confirmation resend of an unconfirmed account)",
    plant: () => plantUnconfirmed(KNOWN),
    run: async () => {
      const answer = await signInRoute(
        postToA("/api/account/login", {
          email: KNOWN,
          password: DEFAULT_PASSWORD,
        }),
      );
      await fakeMillisecondsToSettle(drainAfterTasks());
      return answer.status;
    },
  },
  {
    name: "password-changed-notice",
    plant: () => plantUnconfirmed(KNOWN),
    run: async () => {
      schedulePasswordChangedNotice(A, { email: KNOWN, locale: "ro" });
      await fakeMillisecondsToSettle(drainAfterTasks());
      return undefined;
    },
  },
  {
    name: "email-change-reverted-notice",
    plant: () => plantUnconfirmed(KNOWN),
    run: async () => {
      scheduleEmailChangeRevertedNotice({
        organization: A,
        leftEmail: KNOWN,
        restoredEmail: OWNER,
        locale: "ro",
      });
      await fakeMillisecondsToSettle(drainAfterTasks());
      return undefined;
    },
  },
];

interface Outcome {
  readonly status: number | undefined;
  readonly storeCalls: string[];
  readonly counted: string[];
  readonly lines: string[];
  readonly sent: number;
}

async function outcomeOf(caller: Caller, state: Unavailable): Promise<Outcome> {
  startWorld();
  await caller.plant();
  state.arrange();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
  const rowsBefore = accountRowsOf(world.storesOf(A));
  probe.events.length = 0;
  limiterLedger.counted.length = 0;
  const linesBefore = capture.accountLines().length;
  const status = await caller.run();
  const rows = accountRowsOf(world.storesOf(A));
  expect(rows, "a row was written").toBe(rowsBefore);
  return {
    status,
    storeCalls: probe.events.filter((event) =>
      /^(accounts|sessions)\./.test(event),
    ),
    counted: [...limiterLedger.counted],
    lines: capture
      .accountLines()
      .slice(linesBefore)
      .map(
        ({ event, outcome, policy }) => `${event}/${outcome}/${policy ?? ""}`,
      ),
    sent: probe.sent.length,
  };
}

describe.each(CALLERS)("$name", (caller) => {
  it.each(UNAVAILABLE_STATES.slice(1))(
    "writes no row, asks the stores and spends the limiter's buckets as the parent did, and sends nothing, for $name",
    async (state) => {
      const parent = await outcomeOf(caller, PARENT_STATE);
      const now = await outcomeOf(caller, state);

      expect(now).toEqual(parent);
      expect(now.sent).toBe(0);
    },
  );
});

describe("the baseline is itself the parent's unavailable answer", () => {
  it.each(CALLERS)("$name", async (caller) => {
    const parent = await outcomeOf(caller, PARENT_STATE);

    expect(parent.sent).toBe(0);
    if (caller.name.startsWith("sign-in")) {
      expect(parent.status).toBe(401);
      expect(parent.lines).toContain("mail/unavailable/");
    } else if (parent.status !== undefined) {
      expect(parent.status).toBe(503);
    }
    expect(
      parent.storeCalls.filter((call) =>
        /create|issue|confirm|revoke/.test(call),
      ),
    ).toEqual([]);
  });
});
