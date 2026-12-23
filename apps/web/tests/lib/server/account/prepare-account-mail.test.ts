import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  AccountMailPreparation,
  AccountMailReadiness,
} from "@/lib/server/account/queue-account-mail";
import type { CustomerMailMessage } from "@/lib/server/mail/customer-mail";
import {
  DEPLOYMENT_MAIL_IDENTITY,
  type MailSenderIdentity,
} from "@/lib/server/mail/mail-identity";

import { buildAccountMailFromFiles } from "../../../support/account-mail-from-files";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  removeSettingsRow,
  replaceSettingsRow,
  useAcmeNamed,
  useOrganizationsWithoutCanonicalHost,
  useMailReadyOrganizations,
} from "../../../support/mail-ready-organizations";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import { replaceSettingsStore } from "../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../support/request-world";
import { ACME, BETA } from "../organization/directory-for-tests";

// M23 W2b S7b (D8, D9, D11, §4.1): what `prepareAccountMail` resolves, from the organization's own rows, before any row
// of an account changes; and what the mail it readies is written in and sent as.

const sent = vi.hoisted(() => [] as CustomerMailMessage[]);
const afterTasks = vi.hoisted(() => [] as (() => unknown)[]);
const factoryCalls = vi.hoisted(
  () =>
    [] as { environment: unknown; identity: MailSenderIdentity | undefined }[],
);

vi.mock("@/lib/server/mail/create-customer-mail-sender", () => ({
  createCustomerMailSender: (
    environment: unknown,
    identity: MailSenderIdentity,
  ) => {
    factoryCalls.push({ environment, identity });
    return {
      kind: "sender" as const,
      sender: {
        audience: "customer" as const,
        send: (message: CustomerMailMessage) => {
          sent.push(message);
          return Promise.resolve({ ok: true as const });
        },
      },
    };
  },
}));
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    afterTasks.push(task);
  },
}));

async function drainAfterTasks(): Promise<void> {
  for (const task of afterTasks.splice(0)) await task();
}

const DEPLOYMENT_ORIGIN = "https://lemnaria.example";
const ACME_ORIGIN = "https://acme.example";
const ONLY_ROMANIAN = {
  ...settingsWithOwnAddress(),
  locales: ["ro"],
  defaultLocale: "ro",
};
const MISSING_ORIGIN_EVENT = "account-mail-origin-missing";

let warnings: unknown[][];
let prepareAccountMail: (
  organization: OrganizationId,
) => Promise<AccountMailPreparation>;
let queueAccountMail: typeof import("@/lib/server/account/queue-account-mail").queueAccountMail;

beforeEach(async () => {
  vi.resetModules();
  sent.length = 0;
  afterTasks.length = 0;
  factoryCalls.length = 0;
  warnings = [];
  vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
    warnings.push(args);
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", DEPLOYMENT_ORIGIN);
  ({ prepareAccountMail, queueAccountMail } = await import(
    "@/lib/server/account/queue-account-mail"
  ));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function readinessOf(
  organization: OrganizationId,
): Promise<AccountMailReadiness> {
  const preparation = await prepareAccountMail(organization);
  if (preparation.kind !== "ready") throw new Error("expected a readiness");
  return preparation.readiness;
}

function organizationLines(): Record<string, unknown>[] {
  return warnings
    .filter(([label]) => label === "[organization]")
    .map(([, line]) => line as Record<string, unknown>);
}

function accountMailLines(): Record<string, unknown>[] {
  return organizationLines().filter(
    (line) => line.event === MISSING_ORIGIN_EVENT,
  );
}

describe("Lemnaria's account mail", () => {
  beforeEach(useMailReadyOrganizations);

  it("is sent as the deployment, on the deployment's origin, in both languages with the default Romanian", async () => {
    const readiness = await readinessOf(LEMNARIA_ORGANIZATION_ID);

    expect(factoryCalls).toEqual([
      { environment: process.env, identity: DEPLOYMENT_MAIL_IDENTITY },
    ]);
    expect(readiness.origin).toBe(DEPLOYMENT_ORIGIN);
    expect(readiness.locales).toEqual({
      locales: ["ro", "ru"],
      defaultLocale: "ro",
    });
    expect(readiness.displayName).toBe("Lemnaria");
  });

  it.each([
    ["ro", "password-changed"],
    ["ru", "password-changed"],
    ["ro", "reset-password"],
    ["ru", "email-change-reverted"],
  ] as const)(
    "writes the mail the files alone write, to the character, for a %s account's %s mail",
    async (locale, kind) => {
      const readiness = await readinessOf(LEMNARIA_ORGANIZATION_ID);
      const token = "A".repeat(43);

      queueAccountMail(
        readiness,
        kind === "reset-password"
          ? { kind, recipient: "ana@example.test", locale, token }
          : { kind, recipient: "ana@example.test", locale },
      );
      await drainAfterTasks();

      const expected = buildAccountMailFromFiles(
        kind === "reset-password"
          ? {
              kind,
              locale,
              link: { origin: readiness.origin, token },
            }
          : { kind, locale },
      );
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({
        recipient: "ana@example.test",
        subject: expected.subject,
        text: expected.text,
        html: expected.html,
      });
    },
  );

  it("is unavailable when the deployment has no origin, and builds no sender", async () => {
    vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "");

    expect(await prepareAccountMail(LEMNARIA_ORGANIZATION_ID)).toEqual({
      kind: "unavailable",
    });
    expect(factoryCalls).toEqual([]);
  });
});

describe("another organization's account mail", () => {
  beforeEach(useMailReadyOrganizations);

  it("is sent as the organization, from its canonical host, under its own name and with its address to answer", async () => {
    const readiness = await readinessOf(ACME.id);

    expect(readiness.origin).toBe(ACME_ORIGIN);
    expect(readiness.displayName).toBe("acme");
    expect(factoryCalls).toHaveLength(1);
    expect(factoryCalls[0]?.identity).toEqual({
      kind: "organization",
      displayName: "acme",
      replyTo: "shop@acme.md",
    });
  });

  it("is written in the account's language when the organization offers it, and in its default when it does not", async () => {
    replaceSettingsRow(ACME.id, ONLY_ROMANIAN);
    const readiness = await readinessOf(ACME.id);
    const token = "B".repeat(43);

    for (const locale of ["ru", "ro", "xx"]) {
      queueAccountMail(readiness, {
        kind: "reset-password",
        recipient: "ana@example.test",
        locale,
        token,
      });
    }
    await drainAfterTasks();

    const romanian = buildAccountMailFromFiles({
      kind: "reset-password",
      locale: "ro",
      link: { origin: readiness.origin, token },
    });
    expect(sent).toHaveLength(3);
    for (const message of sent) {
      expect(message.text).toContain(
        `${ACME_ORIGIN}/ro/account/reset-password`,
      );
      expect(message.text).not.toContain("/ru/");
      expect(message.text).not.toContain(DEPLOYMENT_ORIGIN);
      expect(message.subject).toBe(
        romanian.subject.replaceAll("Lemnaria", "acme"),
      );
    }
  });

  it("is written in Russian for a Russian account when the organization offers both", async () => {
    const readiness = await readinessOf(ACME.id);

    queueAccountMail(readiness, {
      kind: "reset-password",
      recipient: "ana@example.test",
      locale: "ru",
      token: "C".repeat(43),
    });
    await drainAfterTasks();

    expect(sent[0]?.text).toContain(`${ACME_ORIGIN}/ru/account/reset-password`);
  });

  it("names the organization where the files name Lemnaria, in the subject and the body", async () => {
    const readiness = await readinessOf(BETA.id);

    queueAccountMail(readiness, {
      kind: "password-changed",
      recipient: "ana@example.test",
      locale: "ro",
    });
    await drainAfterTasks();

    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0])).not.toMatch(/lemnaria/i);
    expect(sent[0]?.subject).toContain("beta");
  });
});

describe("an organization whose mail cannot be written", () => {
  function expectNothingMade(): void {
    expect(factoryCalls).toEqual([]);
    expect(sent).toEqual([]);
  }

  it("answers unavailable with no canonical host and no deployment flag, and builds no sender", async () => {
    useOrganizationsWithoutCanonicalHost();

    expect(await prepareAccountMail(ACME.id)).toEqual({ kind: "unavailable" });
    expectNothingMade();
  });

  it.each([
    ["a name opening an encoded word", "=?utf-8?q?Acme?="],
    ["a name of control characters alone", "\u0007\u0008"],
    ["a name with a line break in it", "Acme\nBcc: x@example.test"],
  ])("answers unavailable for %s", async (_label, displayName) => {
    useAcmeNamed(displayName);

    expect(await prepareAccountMail(ACME.id)).toEqual({ kind: "unavailable" });
    expectNothingMade();
  });

  it("answers unavailable when the settings cannot be read", async () => {
    useMailReadyOrganizations();
    replaceSettingsStore(ACME.id, {
      read: () => Promise.reject(new Error("unreadable")),
    });

    expect(await prepareAccountMail(ACME.id)).toEqual({ kind: "unavailable" });
    expectNothingMade();
  });

  it("answers unavailable for an organization with no settings row", async () => {
    useMailReadyOrganizations();
    removeSettingsRow(ACME.id);

    expect(await prepareAccountMail(ACME.id)).toEqual({ kind: "unavailable" });
    expectNothingMade();
  });

  it("answers unavailable, and throws nothing, when the directory cannot be read", async () => {
    useMailReadyOrganizations();
    useOrganizationDirectory({
      readHostDirectory: () => Promise.reject(new Error("directory down")),
    } as never);

    expect(await prepareAccountMail(ACME.id)).toEqual({ kind: "unavailable" });
    expectNothingMade();
  });

  it("answers unavailable for an organization the directory does not hold", async () => {
    useMailReadyOrganizations();

    expect(await prepareAccountMail(99 as OrganizationId)).toEqual({
      kind: "unavailable",
    });
    expectNothingMade();
  });

  it("is told by one mail event for the organization, which names no address, name, host or token", async () => {
    useOrganizationsWithoutCanonicalHost();
    const lines: unknown[][] = [];
    for (const method of ["log", "info", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        lines.push(args);
      });
    }

    await prepareAccountMail(ACME.id);

    const everything = JSON.stringify([...lines, ...warnings]);
    expect(everything).toContain(`"outcome":"unavailable"`);
    expect(everything).not.toMatch(/acme\.example|@|shop|token/i);
  });

  it("writes its missing-origin line once for an organization and a reason, however many mails ask, and again for another organization or reason", async () => {
    useOrganizationsWithoutCanonicalHost();

    await prepareAccountMail(ACME.id);
    await prepareAccountMail(ACME.id);
    await prepareAccountMail(ACME.id);
    expect(accountMailLines()).toEqual([
      {
        event: MISSING_ORIGIN_EVENT,
        organizationId: ACME.id,
        reason: "no-origin",
      },
    ]);

    await prepareAccountMail(BETA.id);
    await prepareAccountMail(BETA.id);
    vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", "");
    await prepareAccountMail(LEMNARIA_ORGANIZATION_ID);
    await prepareAccountMail(LEMNARIA_ORGANIZATION_ID);

    expect(
      accountMailLines().map(({ organizationId, reason }) => [
        organizationId,
        reason,
      ]),
    ).toEqual([
      [ACME.id, "no-origin"],
      [BETA.id, "no-origin"],
      [LEMNARIA_ORGANIZATION_ID, "deployment-origin-unset"],
    ]);
  });
});
