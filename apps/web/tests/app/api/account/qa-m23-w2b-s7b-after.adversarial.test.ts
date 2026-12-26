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
  pendingAfterTasks,
} from "../../../support/after-queue";
import { useMailReadyOrganizations } from "../../../support/mail-ready-organizations";
import { resetSettingsWorld } from "../../../support/organization-settings-world";
import {
  fakeMillisecondsToSettle,
  probe,
  settingsAnsweringAfter,
  settingsFailing,
  watchLimiterOf,
} from "../../../support/qa-m23-w2b-s7b-world";
import { watchUnhandledRejections } from "../../../support/qa-m23-w2-s3-proxy-support";
import { resetRequestWorld } from "../../../support/request-world-state";
import { serveRequestsFrom } from "../../../support/request-world";
import {
  HOST_OF_A,
  ORGANIZATION_A,
  worldOfAAndB,
} from "./two-organization-account-fixtures";

/**
 * M23 W2b S7b, adversarial: what runs after the response. The sign-in's confirmation resend, the password-changed notice
 * and the reverted-address notice now wait for the identity inside `after()`, and the mail they queue waits for the words
 * and the send. Each is held to: a job that is handed back (a dropped `return` or `await` leaves the mail unsent, and a
 * test below sees it); a failure of any kind (a rejection, a throw, a value that cannot be read, a store that never
 * answers) that reaches no handler, no response and no second line; and a response that never waits for the job.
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
vi.mock("@/lib/server/translations/effective-messages", async (original) => {
  const world = await import("../../../support/qa-m23-w2b-s7b-world");
  return world.probedMessagesModule(
    await original<
      typeof import("@/lib/server/translations/effective-messages")
    >(),
  );
});
vi.mock("next/server", async (original) => {
  const queue = await import("../../../support/after-queue");
  return queue.nextServerModule(await original<typeof import("next/server")>());
});

const { POST: registerRoute } = await import(
  "@/app/api/account/register/route"
);
const { POST: signInRoute } = await import("@/app/api/account/login/route");

const A: OrganizationId = ORGANIZATION_A.id;
const KNOWN = "known@example.test";
const OWNER = "owner@example.test";

let world: OrganizationAwareAccountWorld;
let capture: ReturnType<typeof captureConsole>;

beforeEach(async () => {
  capture = captureConsole();
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
  vi.useRealTimers();
  resetRequestWorld();
  freshAccountWorld();
  world = worldOfAAndB();
  forgetAfterTasks();
  probe.reset();
  resetSettingsWorld();
  useMailReadyOrganizations();
  watchLimiterOf(A);
  await world.storesOf(A).accounts.createUnverified({
    email: KNOWN,
    emailNormalForm: KNOWN,
    phone: undefined,
    locale: "ro",
    privacyNoticeVersion: "placeholder",
    passwordHash: await hashOf(DEFAULT_PASSWORD),
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-12-23T10:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  limiterLedger.reset();
});

function signIn(): Promise<Response> {
  serveRequestsFrom(HOST_OF_A);
  return signInRoute(
    accountRequest("/api/account/login", {
      method: "POST",
      json: { email: KNOWN, password: DEFAULT_PASSWORD },
      headers: { "x-forwarded-for": "192.0.2.10" },
    }),
  );
}

/** The job each caller leaves for `after()`, scheduled; the response, where there is one, is returned. */
const JOBS: readonly {
  readonly name: string;
  readonly schedule: () => Promise<void>;
  /** Mails the job queues when it can: each is one more job, run by the drain. */
  readonly sends: number;
}[] = [
  {
    name: "the sign-in's confirmation resend",
    sends: 1,
    schedule: async () => {
      const answer = await signIn();
      expect(answer.status).toBe(401);
    },
  },
  {
    name: "the password-changed notice",
    sends: 1,
    schedule: () => {
      schedulePasswordChangedNotice(A, { email: KNOWN, locale: "ro" });
      return Promise.resolve();
    },
  },
  {
    name: "the reverted-address notice",
    sends: 1,
    schedule: () => {
      scheduleEmailChangeRevertedNotice({
        organization: A,
        leftEmail: KNOWN,
        restoredEmail: OWNER,
        locale: "ro",
      });
      return Promise.resolve();
    },
  },
];

async function drainWithin(milliseconds: number): Promise<void> {
  const draining = drainAfterTasks();
  const progress = { isDone: false };
  void draining.then(
    () => {
      progress.isDone = true;
    },
    () => {
      progress.isDone = true;
    },
  );
  for (const step of [0, 1, 100, milliseconds]) {
    await vi.advanceTimersByTimeAsync(step);
    if (progress.isDone) break;
  }
  await draining;
}

function mailLines(): string[] {
  return capture
    .accountLines()
    .filter(({ event }) => event === "mail")
    .map(({ outcome }) => outcome);
}

const FAILING_MAIL_STEPS: readonly (readonly [string, () => void])[] = [
  ["the send rejects", () => void (probe.sendMode = "rejects")],
  [
    "the send answers with a value that cannot be read",
    () => void (probe.sendMode = "unreadable"),
  ],
  ["the words' loader rejects", () => void (probe.loaderMode = "rejects")],
  [
    "the words' loader throws at once",
    () => void (probe.loaderMode = "throws"),
  ],
  [
    "the words' loader answers with a value that cannot be read",
    () => void (probe.loaderMode = "unreadable"),
  ],
  [
    "the sender cannot be made, and throws",
    () => void (probe.senderMode = "throws"),
  ],
];

describe.each(JOBS)("$name", (job) => {
  it("sends its mail after the identity answers late, because it hands the whole job back: nothing is dropped from the chain", async () => {
    settingsAnsweringAfter(A, 4_000);

    await job.schedule();
    expect(probe.sent).toEqual([]);
    await drainWithin(5_000);

    expect(probe.sent).toHaveLength(job.sends);
    expect(mailLines()).toEqual(["succeeded"]);
  });

  it("is told by one `unavailable` line, throws nothing and is answered, when the settings never answer", async () => {
    settingsFailing(A, "hangs");
    const unhandled = watchUnhandledRejections();
    try {
      await job.schedule();
      await drainWithin(5_000);
      await vi.advanceTimersByTimeAsync(10);
      await new Promise<void>((resolve) => setImmediate(resolve));

      expect(probe.sent).toEqual([]);
      expect(mailLines()).toEqual(["unavailable"]);
      expect(unhandled.seen).toEqual([]);
    } finally {
      unhandled.stop();
    }
  });

  it.each([
    ["rejects", "rejects"],
    ["throws at once", "throws"],
    ["answers with a value that cannot be read", "hostile-value"],
    ["has no row", "no-row"],
  ] as const)(
    "is told by one `unavailable` line and throws nothing when the settings store %s",
    async (_name, how) => {
      settingsFailing(A, how);
      const unhandled = watchUnhandledRejections();
      try {
        await job.schedule();
        await expect(drainAfterTasks()).resolves.toBeUndefined();
        await new Promise<void>((resolve) => setImmediate(resolve));

        expect(probe.sent).toEqual([]);
        expect(mailLines()).toEqual(["unavailable"]);
        expect(unhandled.seen).toEqual([]);
      } finally {
        unhandled.stop();
      }
    },
  );

  it.each(FAILING_MAIL_STEPS)(
    "is told by one `unavailable` line, throws nothing and reaches no handler when %s",
    async (_name, arrange) => {
      arrange();
      settingsAnsweringAfter(A, 0);
      const unhandled = watchUnhandledRejections();
      try {
        await job.schedule();
        await expect(drainAfterTasks()).resolves.toBeUndefined();
        await new Promise<void>((resolve) => setImmediate(resolve));

        expect(mailLines()).toEqual(["unavailable"]);
        expect(unhandled.seen).toEqual([]);
        expect(capture.everything()).not.toMatch(
          /loader failure|send failure|factory failure|sync failure|known@example/,
        );
      } finally {
        unhandled.stop();
      }
    },
  );

  it("has not run when the response is given, and the response does not wait for it, whatever the identity does", async () => {
    settingsFailing(A, "hangs");

    await job.schedule();

    expect(pendingAfterTasks()).toBeGreaterThan(0);
    expect(probe.events).not.toContain("sender-built");
    expect(probe.sent).toEqual([]);
  });
});

const NEVER_ANSWERING_STEPS: readonly (readonly [string, () => void])[] = [
  ["the words' loader", () => void (probe.loaderMode = "hangs")],
  ["the send", () => void (probe.sendMode = "hangs")],
];

describe("a mail whose words or send never answer", () => {
  it.each(NEVER_ANSWERING_STEPS)(
    "leaves the response of a registration already given, and %s waits alone in the job",
    async (_name, arrange) => {
      arrange();
      settingsAnsweringAfter(A, 0);
      serveRequestsFrom(HOST_OF_A);

      const pending = registerRoute(
        accountRequest("/api/account/register", {
          method: "POST",
          json: {
            email: "fresh@example.test",
            password: "a registration passphrase 55",
            locale: "ro",
            privacyNoticeVersion: "2026-10-draft",
          },
          headers: { "x-forwarded-for": "192.0.2.10" },
        }),
      );
      const settledAt = await fakeMillisecondsToSettle(pending);
      const answer = await pending;

      expect(settledAt).toBe(0);
      expect(answer.status).toBe(202);
      expect(pendingAfterTasks()).toBe(1);
    },
  );
});
