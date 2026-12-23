import { OrganizationSettingsStoreError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ACCOUNT_REGISTER_BY_BLOCK_HOUR_POLICY } from "@/lib/server/rate-limit/limit-policy";

import { drainAfterTasks } from "../../../support/after-queue";
import {
  PUBLIC_ORIGIN,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  type AccountWorld,
} from "../../../support/account-world";
import {
  ACME,
  ACME_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
} from "../../../support/organization-settings-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { serveRequestsFrom } from "../../../support/request-world";
import {
  removeSettingsRow,
  replaceSettingsRow,
  useMailReadyOrganizations,
} from "../../../support/mail-ready-organizations";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/turnstile-verification", () =>
  import("../../../support/account-world").then((world) =>
    world.turnstileModule(),
  ),
);
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});
vi.mock("@/lib/server/mail/create-customer-mail-sender", () =>
  import("../../../support/account-world").then((world) =>
    world.customerMailSenderModule(),
  ),
);
vi.mock("@/lib/server/account/breached-password", () =>
  import("../../../support/account-world").then((world) =>
    world.breachedPasswordModule(),
  ),
);

const { POST } = await import("@/app/api/account/register/route");

/**
 * `POST /api/account/register` and the language its body names: refused as an unsupported language is when
 * the organization does not offer it, after the body's shape and the limiter. Settings that cannot be read answer
 * unavailable before that, as the mail cannot be written (M23 W2b D5, D11).
 */

const ONLY_RUSSIAN = {
  ...LEMNARIA_SETTINGS,
  locales: ["ru"],
  defaultLocale: "ru",
};
const UNMAPPED_HOST = "unmapped.example";
const PASSWORD = "a registration passphrase 55";
const PLATFORM_REFUSAL = {
  status: "invalid-input",
  issues: [{ field: "locale", code: "UNKNOWN_LOCALE" }],
};

let world: AccountWorld;

beforeEach(() => {
  world = freshAccountWorld();
  captureConsole();
  useMailReadyOrganizations();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
  serveRequestsFrom(ACME_HOST);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function register(overrides: Record<string, unknown> = {}) {
  return post({
    email: "ana@example.test",
    password: PASSWORD,
    locale: "ro",
    privacyNoticeVersion: "2026-10-draft",
    ...overrides,
  });
}

function post(json: unknown) {
  return POST(
    accountRequest("/api/account/register", {
      method: "POST",
      json,
      headers: { "x-forwarded-for": "192.0.2.10", host: ACME_HOST },
    }),
  );
}

describe("a body language the organization offers", () => {
  it("is registered when it is the one language the organization offers", async () => {
    replaceSettingsRow(ACME.id, ONLY_RUSSIAN);

    const answer = await register({ locale: "ru" });
    await drainAfterTasks();

    expect(answer.status).toBe(202);
    expect(world.accounts.heldAccounts()).toHaveLength(1);
  });
});

describe("a body language the platform serves and the organization does not offer", () => {
  it("is refused with the body an unsupported language gets, and registers nothing", async () => {
    const platformAnswer = await register({ locale: "xx" });
    const platformBody = await jsonOf(platformAnswer);
    replaceSettingsRow(ACME.id, ONLY_RUSSIAN);

    const answer = await register({ locale: "ro" });
    await drainAfterTasks();

    expect(platformBody).toEqual(PLATFORM_REFUSAL);
    expect(answer.status).toBe(platformAnswer.status);
    expect(await jsonOf(answer)).toEqual(platformBody);
    expect([...answer.headers]).toEqual([...platformAnswer.headers]);
    expect(world.accounts.heldAccounts()).toHaveLength(0);
    expect(world.mail.sent).toEqual([]);
  });
});

/**
 * The mail is judged before the language (M23 W2b D11), and a mail the organization's settings cannot make is no mail
 * (D5), so a registration whose settings cannot be read answers unavailable before any row. The language is never
 * judged for it: it used to be let through here, and now nothing is registered at all.
 */
describe("settings that cannot be read", () => {
  it.each([
    [
      "an organization with no settings row",
      () => {
        removeSettingsRow(ACME.id);
      },
    ],
    [
      "a store that fails",
      () =>
        probeSettingsStore(ACME.id, () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        ),
    ],
    [
      "a row that names no language the platform serves",
      () => {
        replaceSettingsRow(ACME.id, {
          ...ONLY_RUSSIAN,
          locales: ["en"],
          defaultLocale: "en",
        });
      },
    ],
  ])(
    "answer unavailable before any row, and send nothing, for %s",
    async (_name, plant) => {
      plant();

      const answer = await register({ locale: "ro" });
      await drainAfterTasks();

      expect(answer.status).toBe(503);
      expect(world.accounts.heldAccounts()).toHaveLength(0);
      expect(world.mail.sent).toEqual([]);
    },
  );
});

describe("when the settings are read", () => {
  it.each([
    ["a body that is not an object", () => post("[]")],
    ["an address that is not one", () => register({ email: "not-an-address" })],
    [
      "a language the platform does not serve",
      () => register({ locale: "xx" }),
    ],
  ])("is never for %s", async (_name, send) => {
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(ONLY_RUSSIAN),
    );

    const answer = await send();

    expect(answer.status).toBe(400);
    expect(store.reads()).toBe(0);
  });

  it("is never for a request the limiter refuses", async () => {
    // The limiter's ledger watches Lemnaria's counters alone, so this request is Lemnaria's.
    serveRequestsFrom(UNMAPPED_HOST);
    const store = probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
      Promise.resolve(ONLY_RUSSIAN),
    );
    limiterLedger.refusing.set(ACCOUNT_REGISTER_BY_BLOCK_HOUR_POLICY.name, 1);

    const answer = await register({ locale: "ro" });

    expect(answer.status).toBe(429);
    expect(store.reads()).toBe(0);
  });

  it("is once, for an admitted request", async () => {
    const store = probeSettingsStore(ACME.id, () =>
      Promise.resolve(ONLY_RUSSIAN),
    );

    await register({ locale: "ru" });
    await drainAfterTasks();

    expect(store.reads()).toBe(1);
  });
});
