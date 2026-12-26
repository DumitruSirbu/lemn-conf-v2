import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AccountMailPreparation } from "@/lib/server/account/queue-account-mail";

import {
  DEFAULT_PASSWORD,
  PUBLIC_ORIGIN,
  accountRequest,
  freshAccountWorld,
  limiterLedger,
} from "../../../support/account-world";
import { forgetAfterTasks } from "../../../support/after-queue";
import {
  LEMNARIA_DISPLAY_NAME,
  replaceSettingsRow,
  useMailReadyOrganizations,
} from "../../../support/mail-ready-organizations";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import { resetSettingsWorld } from "../../../support/organization-settings-world";
import {
  fakeMillisecondsToSettle,
  probe,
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
  BETA,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import {
  HOST_OF_A,
  ORGANIZATION_A,
  worldOfAAndB,
} from "./two-organization-account-fixtures";

/**
 * M23 W2b S7b, adversarial: the lines. What a mail that cannot be written leaves in the log: one account line a request
 * (the organization, `mail`, `unavailable`), one line from the identity for an organization and a reason for the life of
 * the process, and, for no origin, one of account mail's own; each with its closed fields, and none with an address, a
 * name, a host, a token or a message of an error, whatever the organization is called, whatever it is hosted on and
 * whatever the store said.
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

const A: OrganizationId = ORGANIZATION_A.id;
const SENTINELS = [
  "Sentinel-Name",
  "sentinel-host",
  "sentinel-address",
  "typed-sentinel",
  "sentinel-error",
];
const TYPED = "typed-sentinel@example.test";

let seen: unknown[][] = [];

beforeEach(() => {
  seen = [];
  for (const method of [
    "debug",
    "error",
    "info",
    "log",
    "trace",
    "warn",
  ] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      seen.push(args);
    });
  }
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", PUBLIC_ORIGIN);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  limiterLedger.reset();
});

function sentinelWorld(overrides: {
  name?: string;
  canonicalHost?: string | undefined;
  address?: string | null;
  usesDeploymentOrigin?: boolean;
}): void {
  resetRequestWorld();
  freshAccountWorld();
  worldOfAAndB();
  forgetAfterTasks();
  probe.reset();
  resetSettingsWorld();
  const canonicalHost =
    "canonicalHost" in overrides
      ? overrides.canonicalHost
      : "shop.sentinel-host.example";
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [
        { ...LEMNARIA, displayName: LEMNARIA_DISPLAY_NAME },
        { ...ACME, displayName: overrides.name ?? "Sentinel-Name" },
        BETA,
      ],
      domains: [
        { host: ACME_HOST, organizationId: ACME.id },
        ...(canonicalHost === undefined
          ? []
          : [
              {
                host: canonicalHost,
                organizationId: ACME.id,
                isCanonical: true,
              },
            ]),
      ],
    }),
  );
  replaceSettingsRow(A, {
    ...settingsWithOwnAddress(
      overrides.address === undefined
        ? "sentinel-address@sentinel-host.example"
        : overrides.address,
    ),
    usesDeploymentOrigin: overrides.usesDeploymentOrigin ?? false,
  });
  watchLimiterOf(A);
}

function lines(
  label: "[account]" | "[organization]",
): Record<string, unknown>[] {
  return seen
    .filter(([first]) => first === label)
    .map(([, line]) => line as Record<string, unknown>);
}

describe("the lines of an organization whose mail cannot be written, through the routes", () => {
  const SITUATIONS: readonly [string, () => void, string | undefined][] = [
    [
      "a name no sender can carry",
      () => {
        sentinelWorld({ name: "Sentinel-Name\u202e" });
      },
      "display-name-unusable",
    ],
    [
      "no canonical host",
      () => {
        sentinelWorld({ canonicalHost: undefined });
      },
      "no-origin",
    ],
    [
      "a canonical host that is no public name",
      () => {
        sentinelWorld({ canonicalHost: "sentinel-host.localhost" });
      },
      "no-origin",
    ],
    [
      "the deployment's origin missing for an organization that uses it",
      () => {
        sentinelWorld({ usesDeploymentOrigin: true });
        vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "");
      },
      "deployment-origin-unset",
    ],
    [
      "settings that cannot be read, whose error says something",
      () => {
        sentinelWorld({});
        settingsFailing(A, "rejects");
      },
      "settings-unreadable",
    ],
  ];

  it.each(SITUATIONS)(
    "%s: a request writes its one account line and the first organization line, and no value of the organization, whichever path asks, however often",
    async (_name, arrange) => {
      arrange();
      serveRequestsFrom(HOST_OF_A);
      const before = lines("[account]").length;

      for (let request = 0; request < 3; request += 1) {
        const registering = registerRoute(
          accountRequest("/api/account/register", {
            method: "POST",
            json: {
              email: TYPED,
              password: DEFAULT_PASSWORD + "!",
              locale: "ro",
              privacyNoticeVersion: "2026-10-draft",
            },
            headers: { "x-forwarded-for": "192.0.2.10" },
          }),
        );
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        await fakeMillisecondsToSettle(registering);
        expect((await registering).status).toBe(503);
        vi.useRealTimers();
        const resetting = requestResetRoute(
          accountRequest("/api/account/password-reset/request", {
            method: "POST",
            json: { email: TYPED },
            headers: { "x-forwarded-for": "192.0.2.11" },
          }),
        );
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
        await fakeMillisecondsToSettle(resetting);
        expect((await resetting).status).toBe(503);
        vi.useRealTimers();
      }

      const accountLines = lines("[account]").slice(before);
      expect(accountLines.filter(({ event }) => event === "mail")).toHaveLength(
        6,
      );
      for (const line of accountLines) {
        expect(Object.keys(line).sort()).toEqual([
          "event",
          "organizationId",
          "outcome",
        ]);
        expect(line.organizationId).toBe(A);
      }
      const organizationLines = lines("[organization]");
      const reasons = organizationLines.map((line) => ({
        event: line.event,
        value: line.reason ?? line.cause,
      }));
      for (const line of organizationLines) {
        expect(Object.keys(line).sort()).toEqual(
          [
            "event",
            "organizationId",
            "cause" in line ? "cause" : "reason",
          ].sort(),
        );
        expect(line.organizationId).toBe(A);
      }
      const written = reasons.map(
        ({ event, value }) => `${String(event)}/${String(value)}`,
      );
      // Once for the life of the process: an earlier situation of this file may have written the same pair already, so the
      // pair is told here only by never being written twice.
      expect(new Set(written).size).toBe(written.length);
      expect(written.length).toBeLessThanOrEqual(2);
      const everything = JSON.stringify(seen);
      for (const sentinel of SENTINELS)
        expect(everything).not.toContain(sentinel);
    },
  );
});

describe("the lines of account mail itself, once for an organization and a reason", () => {
  let prepareAccountMail: (
    organization: OrganizationId,
  ) => Promise<AccountMailPreparation>;

  beforeEach(async () => {
    vi.resetModules();
    ({ prepareAccountMail } = await import(
      "@/lib/server/account/queue-account-mail"
    ));
    resetSettingsWorld();
  });

  function organizationLinesOf(event: string): Record<string, unknown>[] {
    return lines("[organization]").filter((line) => line.event === event);
  }

  it("writes the missing-origin line once for an organization however many mails ask, with its reason and nothing else", async () => {
    sentinelWorld({ canonicalHost: undefined });
    for (let ask = 0; ask < 5; ask += 1) await prepareAccountMail(A);

    expect(organizationLinesOf("account-mail-origin-missing")).toEqual([
      {
        event: "account-mail-origin-missing",
        organizationId: A,
        reason: "no-origin",
      },
    ]);
    expect(
      lines("[account]").filter(({ event }) => event === "mail"),
    ).toHaveLength(5);
  });

  it("writes it again for a second reason of the same organization, and for another organization, and not for the same ask again", async () => {
    sentinelWorld({ canonicalHost: undefined });
    await prepareAccountMail(A);
    replaceSettingsRow(A, {
      ...settingsWithOwnAddress(),
      usesDeploymentOrigin: true,
    });
    Reflect.deleteProperty(
      globalThis,
      Symbol.for("lemnaria.organizationSettingsSnapshot"),
    );
    vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "");
    await prepareAccountMail(A);
    await prepareAccountMail(A);
    replaceSettingsRow(BETA.id, settingsWithOwnAddress());
    await prepareAccountMail(BETA.id);

    expect(
      organizationLinesOf("account-mail-origin-missing").map(
        ({ organizationId, reason }) => [organizationId, reason],
      ),
    ).toEqual([
      [A, "no-origin"],
      [A, "deployment-origin-unset"],
      [BETA.id, "no-origin"],
    ]);
  });

  it("writes no origin line for a mail that could not be written for another reason first: the name is judged before the origin", async () => {
    sentinelWorld({ name: "Sentinel-Name\u202e", canonicalHost: undefined });
    await prepareAccountMail(A);

    expect(organizationLinesOf("account-mail-origin-missing")).toEqual([]);
    expect(organizationLinesOf("organization-mail-identity-unusable")).toEqual([
      {
        event: "organization-mail-identity-unusable",
        organizationId: A,
        reason: "display-name-unusable",
      },
    ]);
  });

  it("writes none for an organization whose mail can be written", async () => {
    useMailReadyOrganizations();
    await prepareAccountMail(A);

    expect(lines("[organization]")).toEqual([]);
    expect(lines("[account]")).toEqual([]);
  });
});
