import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DEFAULT_PASSWORD,
  PUBLIC_ORIGIN,
  accountRequest,
  captureConsole,
  freshAccountWorld,
  limiterLedger,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import { forgetAfterTasks } from "../../../support/after-queue";
import {
  useAcmeNamed,
  useMailReadyOrganizations,
  useOrganizationsWithoutCanonicalHost,
} from "../../../support/mail-ready-organizations";
import { resetSettingsWorld } from "../../../support/organization-settings-world";
import {
  fakeMillisecondsToSettle,
  probe,
  settingsFailing,
  watchLimiterOf,
} from "../../../support/qa-m23-w2b-s7b-world";
import { resetRequestWorld } from "../../../support/request-world-state";
import { serveRequestsFrom } from "../../../support/request-world";
import {
  HOST_OF_A,
  ORGANIZATION_A,
  plantClient,
  worldOfAAndB,
} from "./two-organization-account-fixtures";

/**
 * M23 W2b mutation sweep: the email-change request asks whether its mail can be written before it spends the limiter's
 * password-check bucket, as the parent did. `qa-m23-w2b-s7b-nothing-written` compares each unavailable state with the
 * parent's own state run through the same code, so it cannot see an order that is wrong in both; this file asserts the
 * buckets absolutely.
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

const { POST: requestChangeRoute } = await import(
  "@/app/api/account/email-change/route"
);

const A: OrganizationId = ORGANIZATION_A.id;
const OWNER = "owner@example.test";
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

async function askForAChange(arrange: () => void): Promise<{
  readonly status: number;
  readonly counted: string[];
}> {
  vi.useRealTimers();
  resetRequestWorld();
  freshAccountWorld();
  world = worldOfAAndB();
  forgetAfterTasks();
  probe.reset();
  resetSettingsWorld();
  useMailReadyOrganizations();
  watchLimiterOf(A);
  const owner = await plantClient(world, A, OWNER);
  limiterLedger.knowAccount(owner.accountId);
  arrange();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
  limiterLedger.counted.length = 0;
  serveRequestsFrom(HOST_OF_A);
  const pending = requestChangeRoute(
    accountRequest("/api/account/email-change", {
      method: "POST",
      json: { currentPassword: DEFAULT_PASSWORD, newEmail: MOVED },
      cookie: owner.cookie,
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
  );
  await fakeMillisecondsToSettle(pending);
  const { status } = await pending;
  return { status, counted: [...limiterLedger.counted] };
}

describe("an email-change request whose organization cannot write its mail", () => {
  it.each([
    ["no canonical host", useOrganizationsWithoutCanonicalHost],
    [
      "a name no sender can carry",
      () => {
        useAcmeNamed("Ac\ue000me");
      },
    ],
    [
      "settings that reject",
      () => {
        settingsFailing(A, "rejects");
      },
    ],
    [
      "settings that hang",
      () => {
        settingsFailing(A, "hangs");
      },
    ],
    [
      "no sender",
      () => {
        probe.senderMode = "unavailable";
      },
    ],
  ])(
    "answers 503 and spends no bucket of the limiter, for %s",
    async (_name, arrange) => {
      const { status, counted } = await askForAChange(arrange);

      expect(status).toBe(503);
      expect(counted).toEqual([]);
      expect(
        capture.accountLines().filter(({ outcome }) => outcome === "limited"),
      ).toEqual([]);
    },
  );

  it("spends the buckets when its mail can be written, so the empty ledger above says something", async () => {
    const { status, counted } = await askForAChange(() => undefined);

    expect(status).toBeLessThan(500);
    expect(counted.length).toBeGreaterThan(0);
  });
});
