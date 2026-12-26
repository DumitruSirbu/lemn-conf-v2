import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type {
  FakeOrganization,
  HostDirectoryEntry,
  OrganizationId,
  OrganizationSettings,
} from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import { mailIdentityOf } from "@/lib/server/organization/organization-mail-identity";
import type { MailIdentityOutcome } from "@/lib/server/organization/organization-mail-identity";
import type { SettingsReading } from "@/lib/server/organization/organization-settings-reader";
import { NOT_IN_DIRECTORY } from "@/lib/server/organization/snapshot-organization-directory";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin";

import {
  probeSettingsStore,
  resetSettingsWorld,
  seedSettings,
} from "../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../support/request-world";
import { watchUnhandledRejections } from "../../../support/qa-m23-w2-s3-proxy-support";
import { ACME, BETA, LEMNARIA } from "./directory-for-tests";

/**
 * M23 W2b S2, adversarial. The rule of plan §4.1 is written here a second time, from the plan's table and from D4, D5
 * and D7, and the code is asked everything the model is: all four combinations of the two flags, each with an address
 * that is missing, malformed and valid, a canonical host that is none, valid or hostile, names the rule refuses and names
 * it keeps, settings read and not read, an entry held, absent and unreadable. Then what the table does not say: that no
 * answer for a false flag holds a deployment value, that two organizations asked at once keep their own rows, and that
 * the one line names an id and a reason and nothing else, whatever was thrown.
 */
const SWEEP_SEED = 20_261_223;
const DEPLOYMENT_ORIGIN = "https://deploy-sentinel.example";
const DEPLOYMENT_INBOX = "deploy-inbox-sentinel@deploy-sentinel.example";
const ENVIRONMENTS = {
  set: {
    [PUBLIC_ORIGIN_VARIABLE]: DEPLOYMENT_ORIGIN,
    LEAD_NOTIFICATION_ADDRESS: DEPLOYMENT_INBOX,
  },
  unset: { LEAD_NOTIFICATION_ADDRESS: DEPLOYMENT_INBOX },
  malformed: {
    [PUBLIC_ORIGIN_VARIABLE]: "http://deploy-sentinel.example/x",
    LEAD_NOTIFICATION_ADDRESS: DEPLOYMENT_INBOX,
  },
} as const;
type EnvironmentName = keyof typeof ENVIRONMENTS;

interface Name {
  readonly text: string;
  readonly isUsable: boolean;
}
/**
 * Usable or not as the plan says: D7 (control, format, line and paragraph separators, private use), §15 (blank, encoded
 * word).
 */
const NAMES: readonly Name[] = [
  { text: "Acme", isUsable: true },
  { text: "A, B <x@y.example>", isUsable: true },
  { text: '"Q" & Sons', isUsable: true },
  { text: "O'Neil", isUsable: true },
  { text: "Мебель Плюс", isUsable: true },
  { text: "Я".repeat(120), isUsable: true },
  { text: "a\u00a0b", isUsable: true },
  { text: "a\nb", isUsable: false },
  { text: "a\r\nBcc: v@x.example", isUsable: false },
  { text: "a\u0085b", isUsable: false },
  { text: "a\u2028b", isUsable: false },
  { text: "a\u2029b", isUsable: false },
  { text: "a\u0000b", isUsable: false },
  { text: "a\tb", isUsable: false },
  { text: "\u202Eevil", isUsable: false },
  { text: "x\u200Fy", isUsable: false },
  { text: "\ufeffx", isUsable: false },
  { text: "a\u200db", isUsable: false },
  { text: "", isUsable: false },
  { text: "   ", isUsable: false },
  { text: "\u3164", isUsable: false },
  { text: "\u2800", isUsable: false },
  { text: "=?utf-8?B?QQ==?=", isUsable: false },
  { text: "a\ue000b", isUsable: false },
  { text: "Lemnaria", isUsable: true },
];

interface Address {
  readonly text: string | null;
  readonly isPlainMailbox: boolean;
}
const ADDRESSES: readonly Address[] = [
  { text: null, isPlainMailbox: false },
  { text: "shop@acme.example", isPlainMailbox: true },
  { text: "a.b+c@acme.example", isPlainMailbox: true },
  { text: "", isPlainMailbox: false },
  { text: "no-at-sign", isPlainMailbox: false },
  { text: "a@b@c.example", isPlainMailbox: false },
  { text: "a@b.example, c@d.example", isPlainMailbox: false },
  { text: "shop@acme.example\n", isPlainMailbox: false },
  { text: "Shop <shop@acme.example>", isPlainMailbox: false },
  { text: " shop@acme.example", isPlainMailbox: false },
  { text: '"a b"@acme.example', isPlainMailbox: false },
];

interface Canonical {
  readonly value: HostDirectoryEntry["canonical"];
  /** The origin the plan's D3 gives it: a plain public DNS name over `https`, nothing the URL standard would rewrite. */
  readonly origin: string | undefined;
}
const CANONICALS: readonly Canonical[] = [
  { value: { kind: "none" }, origin: undefined },
  {
    value: { kind: "host", host: "shop.acme.example" },
    origin: "https://shop.acme.example",
  },
  {
    value: { kind: "host", host: "a-1.b2.example" },
    origin: "https://a-1.b2.example",
  },
  {
    value: { kind: "host", host: "xn--bcher-kva.example" },
    origin: "https://xn--bcher-kva.example",
  },
  { value: { kind: "host", host: "a.localhost" }, origin: undefined },
  { value: { kind: "host", host: "shop" }, origin: undefined },
  { value: { kind: "host", host: "localhost" }, origin: undefined },
  { value: { kind: "host", host: "127.0.0.1" }, origin: undefined },
  { value: { kind: "host", host: "UPPER.example" }, origin: undefined },
  { value: { kind: "host", host: "shop.acme.example." }, origin: undefined },
  { value: { kind: "host", host: "a_b.example" }, origin: undefined },
  { value: { kind: "host", host: "a b.example" }, origin: undefined },
  { value: { kind: "host", host: "a/b.example" }, origin: undefined },
  { value: { kind: "host", host: "a@b.example" }, origin: undefined },
  { value: { kind: "host", host: "bücher.example" }, origin: undefined },
];

function entryOf(
  name: string,
  canonical: HostDirectoryEntry["canonical"],
  id = 3,
): HostDirectoryEntry {
  return {
    organization: {
      id: id as OrganizationId,
      slug: "acme",
      kind: "manufacturer",
      displayName: name,
      status: "active",
    },
    hosts: canonical.kind === "host" ? [canonical.host] : [],
    isFallbackForUnmappedHosts: false,
    canonical,
  };
}

function readOf(overrides: Partial<OrganizationSettings>): SettingsReading {
  return {
    status: "read",
    settings: {
      locales: ["ro", "ru"],
      defaultLocale: "ru",
      displayName: "SETTINGS-NAME-NEVER-USED",
      notificationAddress: null,
      usesDeploymentNotificationAddress: false,
      usesDeploymentShopPhone: false,
      usesDeploymentOrigin: false,
      ...overrides,
    },
  };
}

interface Situation {
  readonly usesOrigin: boolean;
  readonly usesAddress: boolean;
  readonly name: Name;
  readonly address: Address;
  readonly canonical: Canonical;
  readonly settings: "read" | "unreadable" | "no-offer";
  readonly entry: "held" | "absent" | "unreadable-organization";
  readonly environment: EnvironmentName;
}

const situationArbitrary: fc.Arbitrary<Situation> = fc.record({
  usesOrigin: fc.boolean(),
  usesAddress: fc.boolean(),
  name: fc.constantFrom(...NAMES),
  address: fc.constantFrom(...ADDRESSES),
  canonical: fc.constantFrom(...CANONICALS),
  settings: fc.oneof(
    { weight: 8, arbitrary: fc.constant("read" as const) },
    { weight: 1, arbitrary: fc.constant("unreadable" as const) },
    { weight: 1, arbitrary: fc.constant("no-offer" as const) },
  ),
  entry: fc.oneof(
    { weight: 8, arbitrary: fc.constant("held" as const) },
    { weight: 1, arbitrary: fc.constant("absent" as const) },
    { weight: 1, arbitrary: fc.constant("unreadable-organization" as const) },
  ),
  environment: fc.constantFrom<EnvironmentName>("set", "unset", "malformed"),
});

function inputOf(it: Situation) {
  const settings: SettingsReading =
    it.settings === "unreadable"
      ? { status: "unreadable" }
      : readOf({
          ...(it.settings === "no-offer"
            ? { locales: ["en"], defaultLocale: "en" }
            : {}),
          usesDeploymentOrigin: it.usesOrigin,
          usesDeploymentNotificationAddress: it.usesAddress,
          notificationAddress: it.address.text,
        });
  const held = entryOf(it.name.text, it.canonical.value);
  const entry =
    it.entry === "absent"
      ? NOT_IN_DIRECTORY
      : it.entry === "unreadable-organization"
        ? { ...held, organization: "unreadable" as const }
        : held;
  return { entry, settings, environment: ENVIRONMENTS[it.environment] };
}

/** The table of §4.1, as a prediction. */
function predicted(it: Situation): unknown {
  if (it.entry !== "held") {
    return { kind: "unreadable", reason: "directory-unavailable" };
  }
  if (!it.name.isUsable) {
    return {
      kind: "refused",
      reason: "display-name-unusable",
      addressing: {
        recipient: { kind: "none" },
        identity: { kind: "deployment" },
      },
    };
  }
  if (it.settings !== "read") {
    return { kind: "unreadable", reason: "settings-unreadable" };
  }
  const origin = it.usesOrigin
    ? it.environment === "set"
      ? { status: "origin", origin: DEPLOYMENT_ORIGIN }
      : { status: "none", reason: "deployment-origin-unset" }
    : it.canonical.origin === undefined
      ? {
          status: "none",
          reason:
            it.canonical.value.kind === "host"
              ? "origin-unusable"
              : "no-origin",
        }
      : { status: "origin", origin: it.canonical.origin };
  const addressing = it.usesAddress
    ? {
        recipient: { kind: "deployment" },
        identity: { kind: "deployment" },
      }
    : it.address.isPlainMailbox
      ? {
          recipient: { kind: "address", address: it.address.text },
          identity: {
            kind: "organization",
            displayName: it.name.text,
            replyTo: it.address.text,
          },
        }
      : {
          recipient: { kind: "none" },
          identity: { kind: "organization", displayName: it.name.text },
        };
  return {
    kind: "resolved",
    identity: {
      origin,
      addressing,
      locales: { locales: ["ro", "ru"], defaultLocale: "ru" },
      displayName: it.name.text,
    },
  };
}

function plain(outcome: MailIdentityOutcome): unknown {
  return JSON.parse(JSON.stringify(outcome));
}

describe("the rule of §4.1, from a model written from the plan", () => {
  it("answers each of the four flag combinations as the table does, over every address, canonical host, name, reading, entry and environment", () => {
    fc.assert(
      fc.property(situationArbitrary, (it) => {
        expect(plain(mailIdentityOf(inputOf(it)))).toEqual(
          JSON.parse(JSON.stringify(predicted(it))),
        );
      }),
      { seed: SWEEP_SEED, numRuns: 4_000 },
    );
  });

  it("holds no deployment value in an answer whose flag is false: not its origin, not its inbox, not the deployment's sender, whatever else is wrong", () => {
    fc.assert(
      fc.property(situationArbitrary, (it) => {
        const outcome = mailIdentityOf(inputOf(it));
        const text = JSON.stringify(outcome);

        expect(text).not.toContain("deploy-inbox-sentinel");
        if (!it.usesOrigin) expect(text).not.toContain("deploy-sentinel");
        if (outcome.kind === "resolved" && !it.usesAddress) {
          expect(outcome.identity.addressing.recipient.kind).not.toBe(
            "deployment",
          );
          expect(outcome.identity.addressing.identity.kind).not.toBe(
            "deployment",
          );
        }
      }),
      { seed: SWEEP_SEED, numRuns: 4_000 },
    );
  });

  it("covers every row: a sweep that never reached a refusal, a no-origin or an own address would prove nothing", () => {
    const seen = new Set<string>();
    fc.assert(
      fc.property(situationArbitrary, (it) => {
        const outcome = mailIdentityOf(inputOf(it));
        seen.add(
          outcome.kind === "resolved"
            ? `resolved:${outcome.identity.origin.status}:${outcome.identity.addressing.recipient.kind}`
            : `${outcome.kind}:${outcome.reason}`,
        );
      }),
      { seed: SWEEP_SEED, numRuns: 4_000 },
    );

    expect([...seen].sort()).toEqual([
      "refused:display-name-unusable",
      "resolved:none:address",
      "resolved:none:deployment",
      "resolved:none:none",
      "resolved:origin:address",
      "resolved:origin:deployment",
      "resolved:origin:none",
      "unreadable:directory-unavailable",
      "unreadable:settings-unreadable",
    ]);
  });

  it("is a pure function: the same input after any other answers the same, and nothing of one organization is in the next", () => {
    fc.assert(
      fc.property(situationArbitrary, situationArbitrary, (first, second) => {
        const alone = plain(mailIdentityOf(inputOf(second)));

        mailIdentityOf(inputOf(first));

        expect(plain(mailIdentityOf(inputOf(second)))).toEqual(alone);
      }),
      { seed: SWEEP_SEED, numRuns: 1_000 },
    );
  });

  it.each(NAMES.filter(({ isUsable }) => !isUsable))(
    "an unusable name ($text) refuses the organization, whatever either flag, its canonical host and its address (ruling A2: the name is judged first, for every organization)",
    ({ text }) => {
      for (const usesOrigin of [true, false]) {
        for (const usesAddress of [true, false]) {
          const outcome = mailIdentityOf({
            entry: entryOf(text, { kind: "host", host: "shop.acme.example" }),
            settings: readOf({
              usesDeploymentOrigin: usesOrigin,
              usesDeploymentNotificationAddress: usesAddress,
              notificationAddress: "shop@acme.example",
            }),
            environment: ENVIRONMENTS.set,
          });

          expect(outcome).toEqual({
            kind: "refused",
            reason: "display-name-unusable",
            addressing: {
              recipient: { kind: "none" },
              identity: { kind: "deployment" },
            },
          });
        }
      }
    },
  );

  it("takes the name of the directory's row and never the settings row's own `displayName`", () => {
    const outcome = mailIdentityOf({
      entry: entryOf("Directory Name", { kind: "none" }),
      settings: readOf({
        displayName: "Settings Name",
        notificationAddress: "shop@acme.example",
      }),
      environment: ENVIRONMENTS.set,
    });

    expect(JSON.stringify(outcome)).toContain("Directory Name");
    expect(JSON.stringify(outcome)).not.toContain("Settings Name");
  });
});

describe("an unusable name of an organization that uses the deployment's address and not its origin", () => {
  const BIDI_ONLY_NAMES = ["\u202Eevil", "x\u200Fy", "\ufeffx", "a\u200db"];
  const LINE_BREAKING_NAMES = ["a\nb", "a\u2028b", "a\u2029b", "a\u0085b"];

  it.each([...BIDI_ONLY_NAMES, ...LINE_BREAKING_NAMES])(
    "(%j) is refused too (ruling A2): the name is the `{brand}` of every subject, even when the mail goes to the deployment's inbox",
    (name) => {
      const outcome = mailIdentityOf({
        entry: entryOf(name, { kind: "host", host: "shop.acme.example" }),
        settings: readOf({
          usesDeploymentOrigin: false,
          usesDeploymentNotificationAddress: true,
          notificationAddress: "shop@acme.example",
        }),
        environment: ENVIRONMENTS.set,
      });

      expect(outcome).toMatchObject({
        kind: "refused",
        reason: "display-name-unusable",
        addressing: { recipient: { kind: "none" } },
      });
    },
  );
});

describe("readMailIdentity, with the readers of the application", () => {
  let warn: MockInstance<typeof console.warn>;
  let unhandled: ReturnType<typeof watchUnhandledRejections>;
  let readMailIdentity: (
    organization: OrganizationId,
  ) => Promise<MailIdentityOutcome>;

  function directoryOf(): FakeOrganizationDirectory {
    const organizations: FakeOrganization[] = [LEMNARIA, ACME, BETA];
    return new FakeOrganizationDirectory({
      organizations,
      domains: [
        {
          host: "shop.acme.example",
          organizationId: ACME.id,
          isCanonical: true,
        },
        {
          host: "shop.beta.example",
          organizationId: BETA.id,
          isCanonical: true,
        },
      ],
    });
  }

  function settingsOfOwner(owner: "acme" | "beta"): OrganizationSettings {
    return {
      locales: owner === "acme" ? ["ro"] : ["ru"],
      defaultLocale: owner === "acme" ? "ro" : "ru",
      displayName: `${owner}-settings-name`,
      notificationAddress: `${owner}-inbox@${owner}.example`,
      usesDeploymentNotificationAddress: false,
      usesDeploymentShopPhone: false,
      usesDeploymentOrigin: false,
    };
  }

  beforeEach(async () => {
    // The identity's own line is written once per organization and reason for the life of a process (ruling A4), so
    // each test is a new process: the module is loaded again, before any timer is faked.
    vi.resetModules();
    ({ readMailIdentity } = await import(
      "@/lib/server/organization/organization-mail-identity"
    ));
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    resetSettingsWorld();
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, DEPLOYMENT_ORIGIN);
    useOrganizationDirectory(directoryOf());
    unhandled = watchUnhandledRejections();
  });

  afterEach(() => {
    const seen = unhandled.seen;
    unhandled.stop();
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    expect(seen).toEqual([]);
  });

  function linesOf(): Record<string, unknown>[] {
    return warn.mock.calls.map((call) => call[1] as Record<string, unknown>);
  }

  it("pairs each organization's entry with its own settings, however the two reads of two organizations interleave", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.tuple(fc.boolean(), fc.nat(1_500)), {
          minLength: 2,
          maxLength: 12,
        }),
        fc.nat(1_500),
        fc.nat(1_500),
        async (calls, acmeDelay, betaDelay) => {
          resetSettingsWorld();
          for (const [owner, id, delay] of [
            ["acme", ACME.id, acmeDelay],
            ["beta", BETA.id, betaDelay],
          ] as const) {
            probeSettingsStore(
              id,
              () =>
                new Promise((resolve) => {
                  setTimeout(() => {
                    resolve(settingsOfOwner(owner));
                  }, delay);
                }),
            );
          }
          const outcomes = calls.map(([isAcme]) =>
            readMailIdentity(isAcme ? ACME.id : BETA.id),
          );
          await vi.advanceTimersByTimeAsync(2_000);

          const answers = await Promise.all(outcomes);

          answers.forEach((answer, at) => {
            const owner = calls[at]?.[0] ? "acme" : "beta";
            expect(answer).toMatchObject({
              kind: "resolved",
              identity: {
                origin: {
                  origin: `https://shop.${owner}.example`,
                },
                addressing: {
                  recipient: {
                    kind: "address",
                    address: `${owner}-inbox@${owner}.example`,
                  },
                },
                locales: { defaultLocale: owner === "acme" ? "ro" : "ru" },
              },
            });
            expect(JSON.stringify(answer)).not.toContain(
              owner === "acme" ? "beta" : "acme-",
            );
          });
        },
      ),
      { seed: SWEEP_SEED, numRuns: 60 },
    );
  });

  it("asks the directory and the settings store for the organization it was asked about, and no other", async () => {
    const asked: number[] = [];
    probeSettingsStore(ACME.id, () => {
      asked.push(ACME.id);
      return Promise.resolve(settingsOfOwner("acme"));
    });
    probeSettingsStore(BETA.id, () => {
      asked.push(BETA.id);
      return Promise.resolve(settingsOfOwner("beta"));
    });

    await readMailIdentity(ACME.id);

    expect(asked).toEqual([ACME.id]);
  });

  it("answers an organization the directory holds and the settings do not as transient, and one line names its id and the reason", async () => {
    const outcome = await readMailIdentity(ACME.id);

    expect(outcome).toEqual({
      kind: "unreadable",
      reason: "settings-unreadable",
    });
    expect(linesOf().map((line) => Object.keys(line).sort())).toContainEqual([
      "event",
      "organizationId",
      "reason",
    ]);
  });

  it.each([
    [
      "an object that carries the host, the address and the name",
      () => ({
        message:
          "SENTINEL-HOST.acme.example SENTINEL-ADDRESS@acme.example SENTINEL-NAME",
      }),
    ],
    [
      "an error with a cause that carries them",
      () => new Error("SENTINEL-HOST.acme.example", { cause: "SENTINEL-NAME" }),
    ],
    ["a string", () => "SENTINEL-ADDRESS@acme.example"],
    ["null", () => null],
    [
      "a proxy that throws on every read",
      () =>
        new Proxy(
          {},
          {
            get() {
              throw new Error("SENTINEL-TRAP");
            },
            has() {
              throw new Error("SENTINEL-TRAP");
            },
            ownKeys() {
              throw new Error("SENTINEL-TRAP");
            },
          },
        ),
    ],
  ])(
    "writes the one line of its id and reason when the directory rejects with %s, and holds nothing of it",
    async (_what, thrown) => {
      useOrganizationDirectory({
        resolveHost: () => Promise.reject(new Error("unused")),
        listOrganizations: () => Promise.reject(new Error("unused")),
        readHostDirectory: () => Promise.reject(thrown() as Error),
      } as never);
      seedSettings(ACME.id, settingsOfOwner("acme"));

      const outcome = await readMailIdentity(ACME.id);

      expect(outcome).toEqual({
        kind: "unreadable",
        reason: "directory-unavailable",
      });
      expect(linesOf()).toEqual([
        {
          event: "organization-mail-identity-unusable",
          organizationId: ACME.id,
          reason: "directory-unavailable",
        },
      ]);
      expect(JSON.stringify(warn.mock.calls)).not.toMatch(/SENTINEL/u);
    },
  );

  it("writes the one line of its id and reason for a name the rule refuses, and not the name, the host or the address", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [
          LEMNARIA,
          { ...ACME, displayName: "SENTINEL-NAME\u202E" },
        ],
        domains: [
          {
            host: "sentinel-host.acme.example",
            organizationId: ACME.id,
            isCanonical: true,
          },
        ],
      }),
    );
    seedSettings(ACME.id, {
      ...settingsOfOwner("acme"),
      notificationAddress: "sentinel-address@acme.example",
    });

    const outcome = await readMailIdentity(ACME.id);

    expect(outcome).toEqual({
      kind: "refused",
      reason: "display-name-unusable",
      addressing: {
        recipient: { kind: "none" },
        identity: { kind: "deployment" },
      },
    });
    expect(linesOf()).toEqual([
      {
        event: "organization-mail-identity-unusable",
        organizationId: ACME.id,
        reason: "display-name-unusable",
      },
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/sentinel/iu);
  });

  it("writes one line for a reason of an organization however many calls cannot write a mail: five calls, one line (ruling A4, reversing five lines)", async () => {
    for (let call = 0; call < 5; call += 1) await readMailIdentity(ACME.id);

    expect(
      linesOf().filter(
        (line) => line.event === "organization-mail-identity-unusable",
      ),
    ).toHaveLength(1);
  });

  it("writes no line for an organization whose mail can be written", async () => {
    seedSettings(ACME.id, settingsOfOwner("acme"));

    await readMailIdentity(ACME.id);
    await readMailIdentity(LEMNARIA.id);

    expect(linesOf()).toEqual([]);
  });
});
