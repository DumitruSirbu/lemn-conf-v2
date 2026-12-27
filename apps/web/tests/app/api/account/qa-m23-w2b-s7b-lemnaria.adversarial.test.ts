import { writeFileSync } from "node:fs";

import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { scheduleEmailChangeRevertedNotice } from "@/lib/server/account/email-change-reverted-notice";
import { schedulePasswordChangedNotice } from "@/lib/server/account/password-changed-notice";
import { DEPLOYMENT_MAIL_IDENTITY } from "@/lib/server/mail/mail-identity";

import {
  DEFAULT_PASSWORD,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  freshOrganizationAwareAccountWorld,
  hashOf,
  limiterLedger,
  wireOf,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import {
  drainAfterTasks,
  forgetAfterTasks,
} from "../../../support/after-queue";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { useMailReadyOrganizations } from "../../../support/mail-ready-organizations";
import { resetSettingsWorld } from "../../../support/organization-settings-world";
import {
  fakeMillisecondsToSettle,
  probe,
  settingsFailing,
} from "../../../support/qa-m23-w2b-s7b-world";
import { resetRequestWorld } from "../../../support/request-world-state";
import { serveRequestsFrom } from "../../../support/request-world";
import {
  accountRowsOf,
  aTokenValue,
  plantClient,
  plantPendingEmailChange,
  type PlantedClient,
} from "./two-organization-account-fixtures";

/**
 * M23 W2b S7b, adversarial: Lemnaria's account mail answers as the parent commit's did. Every route and job that mails,
 * on Lemnaria's own host, for each address state, under the states the parent knew (a good deployment, no origin, a
 * malformed origin, no sender), is recorded: the answer, the stores asked, the buckets counted, the lines written and the
 * mail sent. The expectations are the parent's, written out. When `S7B_RECORD` names a file, the observations are written
 * there as well, so that one run against the parent's `queue-account-mail.ts` (by alias) and one against this commit can
 * be compared line for line.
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

const L: OrganizationId = LEMNARIA_ORGANIZATION_ID;
const DEPLOYMENT_ORIGIN = "https://lemnaria.example";
const UNMAPPED_HOST = "unmapped.example";
const PASSWORD = "a registration passphrase 55";
const OWNER = "owner@example.test";
const KNOWN = "known@example.test";
const UNKNOWN = "unknown@example.test";
const MOVED = "moved@example.test";

let world: OrganizationAwareAccountWorld;
let capture: ReturnType<typeof captureConsole>;
const recorded: Record<string, unknown> = {};

beforeEach(() => {
  capture = captureConsole();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  limiterLedger.reset();
  if (process.env.S7B_RECORD !== undefined) {
    writeFileSync(process.env.S7B_RECORD, JSON.stringify(recorded, null, 1));
  }
});

interface State {
  readonly name: string;
  readonly arrange: () => void;
  readonly isMailable: boolean;
}

const STATES: readonly State[] = [
  {
    name: "a good deployment",
    arrange: () => {
      vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", DEPLOYMENT_ORIGIN);
    },
    isMailable: true,
  },
  {
    name: "no public origin",
    arrange: () => {
      vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "");
    },
    isMailable: false,
  },
  {
    name: "a malformed public origin",
    arrange: () => {
      vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "http://lemnaria.example/path");
    },
    isMailable: false,
  },
  {
    name: "no sender",
    arrange: () => {
      vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", DEPLOYMENT_ORIGIN);
      probe.senderMode = "unavailable";
    },
    isMailable: false,
  },
];

let owner: PlantedClient;
let changeToken: string;

function post(path: string, json: unknown, cookie?: string) {
  serveRequestsFrom(UNMAPPED_HOST);
  return accountRequest(path, {
    method: "POST",
    json,
    ...(cookie === undefined ? {} : { cookie }),
    headers: { "x-forwarded-for": "192.0.2.10" },
  });
}

async function plantAccount(email: string, isVerified: boolean): Promise<void> {
  if (isVerified) {
    await plantClient(world, L, email);
    return;
  }
  await world.storesOf(L).accounts.createUnverified({
    email,
    emailNormalForm: email,
    phone: undefined,
    locale: "ru",
    privacyNoticeVersion: "placeholder",
    passwordHash: await hashOf(DEFAULT_PASSWORD),
  });
}

interface Scenario {
  readonly name: string;
  readonly plant: () => Promise<void>;
  readonly run: () => Promise<Response | undefined>;
}

const REGISTER_BODY = {
  email: UNKNOWN,
  password: PASSWORD,
  locale: "ru",
  privacyNoticeVersion: "2026-10-draft",
};

const SCENARIOS: readonly Scenario[] = [
  {
    name: "register a new address in Russian",
    plant: () => Promise.resolve(),
    run: () => registerRoute(post("/api/account/register", REGISTER_BODY)),
  },
  {
    name: "register an address with a confirmed account",
    plant: () => plantAccount(UNKNOWN, true),
    run: () => registerRoute(post("/api/account/register", REGISTER_BODY)),
  },
  {
    name: "register an unconfirmed address",
    plant: () => plantAccount(UNKNOWN, false),
    run: () => registerRoute(post("/api/account/register", REGISTER_BODY)),
  },
  {
    name: "request a reset for a Russian account",
    plant: () => plantAccount(KNOWN, true),
    run: () =>
      requestResetRoute(
        post("/api/account/password-reset/request", { email: KNOWN }),
      ),
  },
  {
    name: "request a reset for an address with no account",
    plant: () => Promise.resolve(),
    run: () =>
      requestResetRoute(
        post("/api/account/password-reset/request", { email: UNKNOWN }),
      ),
  },
  {
    name: "request an address change",
    plant: async () => {
      owner = await plantClient(world, L, OWNER);
      limiterLedger.knowAccount(owner.accountId);
    },
    run: () =>
      requestChangeRoute(
        post(
          "/api/account/email-change",
          { currentPassword: DEFAULT_PASSWORD, newEmail: MOVED },
          owner.cookie,
        ),
      ),
  },
  {
    name: "confirm an address change",
    plant: async () => {
      owner = await plantClient(world, L, OWNER);
      changeToken = await plantPendingEmailChange(world, owner, MOVED);
    },
    run: () =>
      confirmChangeRoute(
        post("/api/account/email-change/confirm", { token: changeToken }),
      ),
  },
  {
    name: "sign in to an unconfirmed Russian account",
    plant: () => plantAccount(KNOWN, false),
    run: () =>
      signInRoute(
        post("/api/account/login", {
          email: KNOWN,
          password: DEFAULT_PASSWORD,
        }),
      ),
  },
  {
    name: "the password-changed notice of a Russian account",
    plant: () => Promise.resolve(),
    run: () => {
      schedulePasswordChangedNotice(L, { email: KNOWN, locale: "ru" });
      return Promise.resolve(undefined);
    },
  },
  {
    name: "the reverted-address notice of a Russian account",
    plant: () => Promise.resolve(),
    run: () => {
      scheduleEmailChangeRevertedNotice({
        organization: L,
        leftEmail: KNOWN,
        restoredEmail: OWNER,
        locale: "ru",
      });
      return Promise.resolve(undefined);
    },
  },
];

/** Tokens are random per run: what they make of a link or a key is masked, and nothing else is. */
function masked(text: string): string {
  return text
    .replace(/#t=[A-Za-z0-9_-]{43}/g, "#t=<token>")
    .replace(/account-mail\/([a-z-]+)\/[0-9a-f]+/g, "account-mail/$1/<suffix>");
}

async function observe(scenario: Scenario, state: State) {
  vi.useRealTimers();
  resetRequestWorld();
  freshAccountWorld();
  world = freshOrganizationAwareAccountWorld([L]);
  forgetAfterTasks();
  probe.reset();
  resetSettingsWorld();
  useMailReadyOrganizations();
  state.arrange();
  await scenario.plant();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
  probe.events.length = 0;
  limiterLedger.counted.length = 0;
  const linesBefore = capture.accountLines().length;
  const pending = scenario.run();
  await fakeMillisecondsToSettle(pending);
  const answer = await pending;
  await fakeMillisecondsToSettle(drainAfterTasks());
  return {
    status: answer?.status,
    wire: answer === undefined ? undefined : await wireOf(answer),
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
    sent: probe.sent.map((message) => ({
      key: masked(message.key),
      recipient: message.recipient,
      subject: message.subject,
      text: masked(message.text),
      html: masked(message.html ?? ""),
    })),
    identities: [...probe.identities],
  };
}

describe.each(SCENARIOS)("$name", (scenario) => {
  it.each(STATES)("on Lemnaria's host, under $name", async (state) => {
    const observation = await observe(scenario, state);
    recorded[`${scenario.name} / ${state.name}`] = observation;

    if (state.isMailable) {
      expect(observation.identities).toEqual([DEPLOYMENT_MAIL_IDENTITY]);
      for (const message of observation.sent) {
        expect(message.text).not.toMatch(/sentinel/i);
        for (const origin of message.text.matchAll(
          /https?:\/\/[^/\s"'<>)#?]+/g,
        )) {
          expect(origin[0]).toBe(DEPLOYMENT_ORIGIN);
        }
      }
      if (observation.status !== undefined) {
        expect([200, 202, 400, 401]).toContain(observation.status);
      }
    } else {
      expect(observation.sent).toEqual([]);
      if (
        observation.status !== undefined &&
        !scenario.name.startsWith("sign in")
      ) {
        expect(observation.status).toBe(503);
      }
    }
  });
});

describe("Lemnaria's settings, which the parent never asked", () => {
  it("is the one place its mail now depends on a read the parent did not make: a store that fails answers 503 where the parent answered 202 (D5)", async () => {
    probe.reset();
    resetRequestWorld();
    freshAccountWorld();
    world = freshOrganizationAwareAccountWorld([L]);
    resetSettingsWorld();
    useMailReadyOrganizations();
    vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", DEPLOYMENT_ORIGIN);
    settingsFailing(L, "rejects");
    void OrganizationSettingsStoreError;
    void accountRowsOf;
    void aTokenValue;

    const answer = await registerRoute(
      post("/api/account/register", REGISTER_BODY),
    );

    expect(answer.status).toBe(503);
  });
});
