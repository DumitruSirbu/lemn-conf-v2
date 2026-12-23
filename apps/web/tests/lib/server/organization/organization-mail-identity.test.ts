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

import {
  mailIdentityOf,
  readMailIdentity,
  type MailIdentityOutcome,
} from "@/lib/server/organization/organization-mail-identity";
import {
  readOrganizationSettings,
  type SettingsReading,
} from "@/lib/server/organization/organization-settings-reader";
import { NOT_IN_DIRECTORY } from "@/lib/server/organization/snapshot-organization-directory";
import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin";

import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  LEMNARIA_SETTINGS,
  probeSettingsStore,
  seedSettings,
  SETTINGS_SLOT,
} from "../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../support/request-world";
import { readSource, sourceFilesMatching } from "../server-source-support";
import { ACME, LEMNARIA } from "./directory-for-tests";

// W2b D4, §4.1: who an organization's mail is from, to whom it goes and which origin its links use. The rule is one pure
// function, swept over every combination of flags, address shapes, canonical states and readings; the request reader
// asks it for the organization's own entry and settings, and writes a line that names the organization and the reason.

const DEPLOYMENT_ORIGIN = "https://deploy.lemnaria.example";
const DEPLOYMENT_INBOX = "SENTINEL-INBOX@deploy.lemnaria.example";
const OWN_HOST = "shop.acme.example";
const OWN_ADDRESS = "shop@acme.example";
const UNREADABLE_EVENT = "organization-mail-identity-unusable";

const DEPLOYMENT_ENVIRONMENT = {
  [PUBLIC_ORIGIN_VARIABLE]: DEPLOYMENT_ORIGIN,
  LEAD_NOTIFICATION_ADDRESS: DEPLOYMENT_INBOX,
};
const ENVIRONMENT_WITHOUT_ORIGIN = {
  LEAD_NOTIFICATION_ADDRESS: DEPLOYMENT_INBOX,
};

const NO_CANONICAL = { kind: "none" } as const;

function entryOf(
  overrides: {
    readonly id?: number;
    readonly slug?: string;
    readonly displayName?: string;
    readonly canonical?: HostDirectoryEntry["canonical"];
  } = {},
): HostDirectoryEntry {
  const { id = 3, slug = "acme", displayName = "Acme" } = overrides;
  return {
    organization: {
      id: id as OrganizationId,
      slug,
      kind: "manufacturer",
      displayName,
      status: "active",
    },
    hosts: [OWN_HOST],
    isFallbackForUnmappedHosts: false,
    canonical: overrides.canonical ?? { kind: "host", host: OWN_HOST },
  };
}

function settingsOf(
  overrides: Partial<OrganizationSettings> = {},
): OrganizationSettings {
  return {
    locales: ["ro", "ru"],
    defaultLocale: "ru",
    displayName: "SETTINGS-NAME-NEVER-A-SENDER",
    notificationAddress: OWN_ADDRESS,
    usesDeploymentNotificationAddress: false,
    usesDeploymentShopPhone: false,
    usesDeploymentOrigin: false,
    ...overrides,
  };
}

function read(settings: OrganizationSettings): SettingsReading {
  return { status: "read", settings };
}

const UNREADABLE: SettingsReading = { status: "unreadable" };

function resolvedOf(outcome: MailIdentityOutcome) {
  if (outcome.kind !== "resolved") {
    throw new Error(`Expected a resolved identity, got ${outcome.kind}.`);
  }
  return outcome.identity;
}

describe("mailIdentityOf: the rows of §4.1", () => {
  it("answers no mail, as transient, for settings that were not read, and for an organization the snapshot does not hold", () => {
    expect(
      mailIdentityOf({
        entry: entryOf(),
        settings: UNREADABLE,
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    ).toEqual({ kind: "unreadable", reason: "settings-unreadable" });
    expect(
      mailIdentityOf({
        entry: NOT_IN_DIRECTORY,
        settings: read(settingsOf()),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    ).toEqual({ kind: "unreadable", reason: "directory-unavailable" });
  });

  it("answers no mail for settings that name no language the platform serves, as for settings that were not read", () => {
    expect(
      mailIdentityOf({
        entry: entryOf(),
        settings: read(settingsOf({ locales: ["en"], defaultLocale: "en" })),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    ).toEqual({ kind: "unreadable", reason: "settings-unreadable" });
  });

  it("gives an organization with both deployment flags the deployment's origin, recipient and bare identity, and no Reply-To", () => {
    const identity = resolvedOf(
      mailIdentityOf({
        entry: entryOf({ id: 2, slug: "lemnaria", displayName: "Lemnaria" }),
        settings: read(LEMNARIA_SETTINGS),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    );

    expect(identity.origin).toEqual({
      status: "origin",
      origin: DEPLOYMENT_ORIGIN,
    });
    expect(identity.addressing).toEqual({
      recipient: { kind: "deployment" },
      identity: { kind: "deployment" },
    });
    expect(identity.locales).toEqual({
      locales: ["ro", "ru"],
      defaultLocale: "ro",
    });
    expect(JSON.stringify(identity)).not.toContain("replyTo");
  });

  it("gives an organization with both flags false its canonical host, its own address, its name, and the address as Reply-To", () => {
    const identity = resolvedOf(
      mailIdentityOf({
        entry: entryOf(),
        settings: read(settingsOf()),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    );

    expect(identity.origin).toEqual({
      status: "origin",
      origin: `https://${OWN_HOST}`,
    });
    expect(identity.addressing).toEqual({
      recipient: { kind: "address", address: OWN_ADDRESS },
      identity: {
        kind: "organization",
        displayName: "Acme",
        replyTo: OWN_ADDRESS,
      },
    });
    expect(identity.locales.defaultLocale).toBe("ru");
  });

  it.each([
    ["null", null],
    ["two mailboxes", "a@acme.example, b@acme.example"],
    ["a mailbox with a name", "Shop <shop@acme.example>"],
    ["a mailbox with a line break", "shop@acme.example\n"],
    ["no domain", "shop"],
    ["a space around it", " shop@acme.example"],
  ])(
    "gives an organization whose address is %s no recipient, as permanent, and no Reply-To key, keeping its origin",
    (_name, notificationAddress) => {
      const identity = resolvedOf(
        mailIdentityOf({
          entry: entryOf(),
          settings: read(settingsOf({ notificationAddress })),
          environment: DEPLOYMENT_ENVIRONMENT,
        }),
      );

      expect(identity.addressing.recipient).toEqual({ kind: "none" });
      expect(identity.addressing.identity).toEqual({
        kind: "organization",
        displayName: "Acme",
      });
      expect("replyTo" in identity.addressing.identity).toBe(false);
      expect(identity.origin.status).toBe("origin");
    },
  );

  it.each([
    ["no canonical host", NO_CANONICAL],
    ["a canonical host that is loopback", { kind: "host", host: "localhost" }],
    ["a canonical host that is an address", { kind: "host", host: "10.0.0.1" }],
    ["a canonical host in upper case", { kind: "host", host: "Shop.example" }],
  ] as const)(
    "gives an organization with %s no origin, as permanent, and never the deployment's, keeping its address",
    (_name, canonical) => {
      const identity = resolvedOf(
        mailIdentityOf({
          entry: entryOf({ canonical }),
          settings: read(settingsOf()),
          environment: DEPLOYMENT_ENVIRONMENT,
        }),
      );

      expect(identity.origin).toEqual({ status: "none", reason: "no-origin" });
      expect(identity.addressing.recipient).toEqual({
        kind: "address",
        address: OWN_ADDRESS,
      });
    },
  );

  it("lets each flag govern its own value: the origin flag alone takes the deployment's origin, and the address stays the organization's", () => {
    const identity = resolvedOf(
      mailIdentityOf({
        entry: entryOf(),
        settings: read(settingsOf({ usesDeploymentOrigin: true })),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    );

    expect(identity.origin).toEqual({
      status: "origin",
      origin: DEPLOYMENT_ORIGIN,
    });
    expect(identity.addressing.recipient).toEqual({
      kind: "address",
      address: OWN_ADDRESS,
    });
    expect(identity.addressing.identity.kind).toBe("organization");
  });

  it("lets each flag govern its own value: the address flag alone takes the deployment's recipient and bare identity, and the origin stays the canonical host's", () => {
    const identity = resolvedOf(
      mailIdentityOf({
        entry: entryOf(),
        settings: read(settingsOf({ usesDeploymentNotificationAddress: true })),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    );

    expect(identity.origin).toEqual({
      status: "origin",
      origin: `https://${OWN_HOST}`,
    });
    expect(identity.addressing).toEqual({
      recipient: { kind: "deployment" },
      identity: { kind: "deployment" },
    });
  });

  it("says the deployment's origin is unset, and not that the organization has none, when the flag is true and the variable is missing", () => {
    const identity = resolvedOf(
      mailIdentityOf({
        entry: entryOf(),
        settings: read(settingsOf({ usesDeploymentOrigin: true })),
        environment: ENVIRONMENT_WITHOUT_ORIGIN,
      }),
    );

    expect(identity.origin).toEqual({
      status: "none",
      reason: "deployment-origin-unset",
    });
  });

  it("never falls back to the deployment's origin for an organization with no canonical host and no flag, whatever the environment holds", () => {
    const identity = resolvedOf(
      mailIdentityOf({
        entry: entryOf({ canonical: NO_CANONICAL }),
        settings: read(settingsOf()),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    );

    expect(identity.origin).toEqual({ status: "none", reason: "no-origin" });
    expect(JSON.stringify(identity)).not.toContain("deploy.lemnaria");
  });

  it.each([
    ["a line break", "Acme\r\nBcc: v@x.example"],
    ["a bidi control", "\u202Eevil"],
    ["a zero-width character", "Ac\u200Bme"],
    ["a paragraph separator", "Acme\u2029Plus"],
    ["nothing to see", " \u2800 "],
    ["the shape of an encoded word", "=?utf-8?B?QWNtZQ==?="],
  ])(
    "refuses, as permanent, an organization whose own identity would carry a name with %s",
    (_name, displayName) => {
      expect(
        mailIdentityOf({
          entry: entryOf({ displayName }),
          settings: read(settingsOf()),
          environment: DEPLOYMENT_ENVIRONMENT,
        }),
      ).toEqual({ kind: "refused", reason: "display-name-unusable" });
    },
  );

  it.each([
    "Acme",
    "A, B <x@y.example>",
    '"Q"',
    "Мебель Плюс",
    "a".repeat(120),
  ])("takes the name %j as a sender's", (displayName) => {
    expect(
      mailIdentityOf({
        entry: entryOf({ displayName }),
        settings: read(settingsOf()),
        environment: DEPLOYMENT_ENVIRONMENT,
      }).kind,
    ).toBe("resolved");
  });

  it("does not ask the name of an organization that uses the deployment's identity, which says no name", () => {
    const outcome = mailIdentityOf({
      entry: entryOf({ displayName: "Acme\r\nBcc: v@x.example" }),
      settings: read(settingsOf({ usesDeploymentNotificationAddress: true })),
      environment: DEPLOYMENT_ENVIRONMENT,
    });

    expect(outcome.kind).toBe("resolved");
  });

  it("answers an entry whose organization the directory could not read as an organization it does not hold", () => {
    expect(
      mailIdentityOf({
        entry: { ...entryOf(), organization: "unreadable" },
        settings: read(settingsOf()),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    ).toEqual({ kind: "unreadable", reason: "directory-unavailable" });
  });

  it("serves the languages the organization offers, in the platform's order, and the default among them", () => {
    const { locales } = resolvedOf(
      mailIdentityOf({
        entry: entryOf(),
        settings: read(
          settingsOf({ locales: ["ru", "ro", "en"], defaultLocale: "ru" }),
        ),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    );

    expect(locales).toEqual({ locales: ["ro", "ru"], defaultLocale: "ru" });
  });
});

describe("mailIdentityOf: over every combination (§4.1 as a property)", () => {
  interface Name {
    readonly text: string;
    readonly isUsable: boolean;
  }
  interface Address {
    readonly text: string | null;
    readonly isPlainMailbox: boolean;
  }
  interface Canonical {
    readonly value: HostDirectoryEntry["canonical"];
    readonly origin: string | undefined;
  }

  const NAMES: readonly Name[] = [
    { text: "Acme", isUsable: true },
    { text: "A, B <x@y.example>", isUsable: true },
    { text: "Мебель Плюс", isUsable: true },
    { text: "a\r\nBcc: v@x.example", isUsable: false },
    { text: "\u202Eevil", isUsable: false },
    { text: " ", isUsable: false },
    { text: "=?utf-8?B?QQ==?=", isUsable: false },
  ];
  const ADDRESSES: readonly Address[] = [
    { text: null, isPlainMailbox: false },
    { text: OWN_ADDRESS, isPlainMailbox: true },
    { text: "a@b.example, c@d.example", isPlainMailbox: false },
    { text: "shop@acme.example\n", isPlainMailbox: false },
    { text: "not an address", isPlainMailbox: false },
  ];
  const CANONICALS: readonly Canonical[] = [
    { value: NO_CANONICAL, origin: undefined },
    { value: { kind: "host", host: OWN_HOST }, origin: `https://${OWN_HOST}` },
    { value: { kind: "host", host: "localhost" }, origin: undefined },
    { value: { kind: "host", host: "127.0.0.1" }, origin: undefined },
    { value: { kind: "host", host: "UPPER.example" }, origin: undefined },
    {
      value: { kind: "host", host: "a.localhost" },
      origin: "https://a.localhost",
    },
  ];
  const ENVIRONMENTS = [DEPLOYMENT_ENVIRONMENT, ENVIRONMENT_WITHOUT_ORIGIN];
  const IDS_AND_SLUGS = [
    { id: 2, slug: "lemnaria" },
    { id: 3, slug: "acme" },
    { id: 2, slug: "acme" },
    { id: 9, slug: "lemnaria" },
  ] as const;

  /** The first value is the common case and the others rare, so every row of the rule is reached often enough. */
  function weighted<T extends string>(
    common: T,
    ...rare: readonly T[]
  ): fc.Arbitrary<T> {
    return fc.oneof(
      { weight: 8, arbitrary: fc.constant(common) },
      ...rare.map((value) => ({ weight: 1, arbitrary: fc.constant(value) })),
    );
  }

  const situation = fc.record({
    usesOrigin: fc.boolean(),
    usesAddress: fc.boolean(),
    name: fc.constantFrom(...NAMES),
    address: fc.constantFrom(...ADDRESSES),
    canonical: fc.constantFrom(...CANONICALS),
    reading: weighted("read", "unreadable", "unoffered"),
    entry: weighted("held", "missing", "unreadable-organization"),
    environment: fc.constantFrom(...ENVIRONMENTS),
    who: fc.constantFrom(...IDS_AND_SLUGS),
    locales: fc.constantFrom(
      { locales: ["ro"], defaultLocale: "ro" },
      { locales: ["ru"], defaultLocale: "ru" },
      { locales: ["ro", "ru"], defaultLocale: "ro" },
      { locales: ["ru", "ro"], defaultLocale: "ru" },
    ),
  });

  type Situation = typeof situation extends fc.Arbitrary<infer T> ? T : never;

  function settingsReadingOf(it: Situation): SettingsReading {
    if (it.reading === "unreadable") return UNREADABLE;
    return read(
      settingsOf({
        ...(it.reading === "unoffered"
          ? { locales: ["en"], defaultLocale: "en" }
          : it.locales),
        usesDeploymentOrigin: it.usesOrigin,
        usesDeploymentNotificationAddress: it.usesAddress,
        notificationAddress: it.address.text,
      }),
    );
  }

  function entryOfSituation(
    it: Situation,
    who: { readonly id: number; readonly slug: string },
  ): HostDirectoryEntry | typeof NOT_IN_DIRECTORY {
    if (it.entry === "missing") return NOT_IN_DIRECTORY;
    const entry = entryOf({
      ...who,
      displayName: it.name.text,
      canonical: it.canonical.value,
    });
    return it.entry === "unreadable-organization"
      ? { ...entry, organization: "unreadable" }
      : entry;
  }

  function expectedKind(it: Situation): MailIdentityOutcome["kind"] {
    if (it.entry !== "held") return "unreadable";
    if (it.reading !== "read") return "unreadable";
    if (!it.usesAddress && !it.name.isUsable) return "refused";
    return "resolved";
  }

  const arms = {
    unreadable: 0,
    refused: 0,
    resolved: 0,
    deploymentWins: 0,
    own: 0,
  };

  it("holds every row: the origin is the deployment's only under its flag, the recipient and identity likewise, nothing else is named, and the answer does not depend on who the organization is", () => {
    fc.assert(
      fc.property(situation, (it) => {
        const input = {
          entry: entryOfSituation(it, it.who),
          settings: settingsReadingOf(it),
          environment: it.environment,
        };
        const outcome = mailIdentityOf(input);

        expect(outcome.kind).toBe(expectedKind(it));
        arms[outcome.kind] += 1;
        expect(
          mailIdentityOf({
            ...input,
            entry: entryOfSituation(it, { id: 77, slug: "another" }),
          }),
        ).toEqual(outcome);
        if (outcome.kind !== "resolved") {
          expect(JSON.stringify(outcome)).not.toMatch(
            /deploy\.lemnaria|SENTINEL|acme|Acme/,
          );
          return;
        }
        const { origin, addressing } = outcome.identity;
        const deploymentOriginIsSet = PUBLIC_ORIGIN_VARIABLE in it.environment;
        if (it.usesOrigin) {
          expect(origin).toEqual(
            deploymentOriginIsSet
              ? { status: "origin", origin: DEPLOYMENT_ORIGIN }
              : { status: "none", reason: "deployment-origin-unset" },
          );
        } else {
          expect(origin).toEqual(
            it.canonical.origin === undefined
              ? { status: "none", reason: "no-origin" }
              : { status: "origin", origin: it.canonical.origin },
          );
        }
        if (it.usesAddress) {
          arms.deploymentWins += 1;
          expect(addressing).toEqual({
            recipient: { kind: "deployment" },
            identity: { kind: "deployment" },
          });
        } else {
          arms.own += 1;
          expect(addressing.recipient).toEqual(
            it.address.isPlainMailbox
              ? { kind: "address", address: it.address.text }
              : { kind: "none" },
          );
          expect(addressing.identity).toEqual(
            it.address.isPlainMailbox
              ? {
                  kind: "organization",
                  displayName: it.name.text,
                  replyTo: it.address.text,
                }
              : { kind: "organization", displayName: it.name.text },
          );
        }
        const written = JSON.stringify(outcome);
        expect(written).not.toContain("SENTINEL");
        expect(written).not.toContain("SETTINGS-NAME-NEVER-A-SENDER");
        expect(written.includes(DEPLOYMENT_ORIGIN)).toBe(
          it.usesOrigin && deploymentOriginIsSet,
        );
      }),
      { seed: 23_052_001, numRuns: 3_000 },
    );

    for (const count of Object.values(arms)) {
      expect(count).toBeGreaterThanOrEqual(200);
    }
  });

  it("is told apart as transient and permanent: only unreadable settings and a missing entry are transient, and only an unusable name is permanent", () => {
    fc.assert(
      fc.property(situation, (it) => {
        const outcome = mailIdentityOf({
          entry: entryOfSituation(it, it.who),
          settings: settingsReadingOf(it),
          environment: it.environment,
        });

        if (outcome.kind === "unreadable") {
          expect(it.entry !== "held" || it.reading !== "read").toBe(true);
        }
        if (outcome.kind === "refused") {
          expect(it.entry === "held" && it.reading === "read").toBe(true);
          expect(!it.usesAddress && !it.name.isUsable).toBe(true);
        }
      }),
      { seed: 23_052_002, numRuns: 1_500 },
    );
  });
});

describe("organization-mail-identity.ts", () => {
  const source = readSource(
    "lib/server/organization/organization-mail-identity.ts",
  );

  it("finds Lemnaria by its flags: no id, no slug and no name is compared", () => {
    expect(source).not.toMatch(/LEMNARIA_ORGANIZATION_ID|"lemnaria"|\.slug\b/);
    expect(source).not.toMatch(/organization\.id\s*[=!]==|\bid\s*[=!]==/);
  });

  it("reads nothing of the request, builds no sender and names no deployment inbox", () => {
    expect(source).not.toMatch(
      /next\/headers|NextRequest|resolveRequestOrganization|createMailSender|createCustomerMailSender/,
    );
    expect(source).not.toContain("LEAD_NOTIFICATION_ADDRESS");
    expect(source).not.toMatch(/\bnotificationAddress\b[^;]*\bprocess\.env\b/);
  });

  it("is the one module that makes an origin from a canonical host", () => {
    expect(source).toContain("publicOriginOfCanonicalHost(");
  });
});

describe("readMailIdentity: the request's reader", () => {
  let warn: MockInstance<typeof console.warn>;

  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    Reflect.deleteProperty(globalThis, SETTINGS_SLOT);
    vi.stubEnv(PUBLIC_ORIGIN_VARIABLE, DEPLOYMENT_ORIGIN);
    useOrganizationDirectory(directoryOf());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function directoryOf(
    organizations: readonly Partial<FakeOrganization>[] = [],
  ): FakeOrganizationDirectory {
    const named = (base: FakeOrganization): FakeOrganization => ({
      ...base,
      ...organizations.find(({ id }) => id === base.id),
    });
    return new FakeOrganizationDirectory({
      organizations: [named(LEMNARIA), named(ACME)],
      domains: [
        { host: OWN_HOST, organizationId: ACME.id, isCanonical: true },
        { host: "acme.example", organizationId: ACME.id },
      ],
    });
  }

  function linesOf(event: string): Record<string, unknown>[] {
    return warn.mock.calls
      .map((call): unknown => call[1])
      .filter(
        (line): line is Record<string, unknown> =>
          typeof line === "object" &&
          line !== null &&
          (line as { event?: unknown }).event === event,
      );
  }

  it("answers Lemnaria from its flags, with the deployment's origin from the environment and no line", async () => {
    const outcome = await readMailIdentity(LEMNARIA_ORGANIZATION_ID);

    expect(resolvedOf(outcome)).toMatchObject({
      origin: { status: "origin", origin: DEPLOYMENT_ORIGIN },
      addressing: {
        recipient: { kind: "deployment" },
        identity: { kind: "deployment" },
      },
    });
    expect(linesOf(UNREADABLE_EVENT)).toEqual([]);
  });

  it("answers another organization from its own row and its own canonical host, never the deployment's", async () => {
    seedSettings(ACME.id, settingsOf());

    const identity = resolvedOf(await readMailIdentity(ACME.id));

    expect(identity.origin).toEqual({
      status: "origin",
      origin: `https://${OWN_HOST}`,
    });
    expect(identity.addressing.recipient).toEqual({
      kind: "address",
      address: OWN_ADDRESS,
    });
    expect(JSON.stringify(identity)).not.toContain("deploy.lemnaria");
  });

  it("answers an organization with no settings row as transient, and writes one line of its id and the reason", async () => {
    const outcome = await readMailIdentity(ACME.id);

    expect(outcome).toEqual({
      kind: "unreadable",
      reason: "settings-unreadable",
    });
    expect(linesOf(UNREADABLE_EVENT)).toEqual([
      {
        event: UNREADABLE_EVENT,
        organizationId: ACME.id,
        reason: "settings-unreadable",
      },
    ]);
  });

  it("answers an organization the snapshot does not hold as transient, whatever its settings say", async () => {
    const unknown = 99 as OrganizationId;
    seedSettings(unknown, settingsOf());

    expect(await readMailIdentity(unknown)).toEqual({
      kind: "unreadable",
      reason: "directory-unavailable",
    });
    expect(linesOf(UNREADABLE_EVENT)).toEqual([
      {
        event: UNREADABLE_EVENT,
        organizationId: unknown,
        reason: "directory-unavailable",
      },
    ]);
  });

  it("answers a snapshot that cannot be asked as transient too, and rejects with nothing", async () => {
    seedSettings(ACME.id, settingsOf());
    const refusing = Object.assign(Object.create(directoryOf()) as object, {
      readHostDirectory: () => Promise.reject(new Error("down")),
    });
    useOrganizationDirectory(refusing as unknown as FakeOrganizationDirectory);

    await expect(readMailIdentity(ACME.id)).resolves.toEqual({
      kind: "unreadable",
      reason: "directory-unavailable",
    });
  });

  it("refuses, as permanent, an organization whose name cannot be a sender's, with a line that holds no name", async () => {
    useOrganizationDirectory(
      directoryOf([
        { id: ACME.id, displayName: "SECRET-NAME\r\nBcc: x@y.example" },
      ]),
    );
    seedSettings(ACME.id, settingsOf());

    const outcome = await readMailIdentity(ACME.id);

    expect(outcome).toEqual({
      kind: "refused",
      reason: "display-name-unusable",
    });
    expect(linesOf(UNREADABLE_EVENT)).toEqual([
      {
        event: UNREADABLE_EVENT,
        organizationId: ACME.id,
        reason: "display-name-unusable",
      },
    ]);
  });

  it("names the organization it was written for, with its reason, and nothing of its host, address or name", async () => {
    useOrganizationDirectory(
      directoryOf([
        { id: ACME.id, displayName: "SECRET-NAME\r\nBcc: x@y.example" },
      ]),
    );
    seedSettings(
      ACME.id,
      settingsOf({ notificationAddress: "secret-owner@hidden.example" }),
    );

    await readMailIdentity(ACME.id);

    const [line] = linesOf(UNREADABLE_EVENT);
    expect(Object.keys(line ?? {})).toEqual([
      "event",
      "organizationId",
      "reason",
    ]);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(
      /SECRET-NAME|hidden\.example|shop\.acme|deploy\.lemnaria/,
    );
  });

  it("waits up to 5,000 ms for the store's own answer when it joins a read a page started, and asks the store once", async () => {
    vi.useFakeTimers();
    const store = probeSettingsStore(
      ACME.id,
      () =>
        new Promise((resolve) => {
          setTimeout(() => {
            resolve(settingsOf());
          }, 4_000);
        }),
    );
    void readOrganizationSettings(ACME.id);
    await vi.advanceTimersByTimeAsync(300);
    let outcome: MailIdentityOutcome | undefined;
    void readMailIdentity(ACME.id).then((answer) => {
      outcome = answer;
    });

    await vi.advanceTimersByTimeAsync(3_699);
    expect(outcome).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(outcome?.kind).toBe("resolved");
    expect(store.reads()).toBe(1);
  });

  it("answers transient at 5,000 ms when the settings store never answers", async () => {
    vi.useFakeTimers();
    probeSettingsStore(ACME.id, () => new Promise(() => undefined));
    let outcome: MailIdentityOutcome | undefined;
    void readMailIdentity(ACME.id).then((answer) => {
      outcome = answer;
    });

    await vi.advanceTimersByTimeAsync(4_999);
    expect(outcome).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);

    expect(outcome).toEqual({
      kind: "unreadable",
      reason: "settings-unreadable",
    });
  });

  it("never rejects, whatever the settings reader or the snapshot does", async () => {
    probeSettingsStore(ACME.id, () => Promise.reject(new Error("down")));
    (globalThis as Record<symbol, unknown>)[SETTINGS_SLOT] = new Proxy(
      {},
      {
        getOwnPropertyDescriptor: () => {
          throw new Error("a slot that is not plain data");
        },
      },
    );

    await expect(readMailIdentity(ACME.id)).resolves.toMatchObject({
      kind: "unreadable",
    });
  });
});

describe("nothing calls the identity yet", () => {
  it("is imported by no module of src, so no behaviour changes until the paths take it", () => {
    const importers = sourceFilesMatching(
      /from "@\/lib\/server\/organization\/organization-mail-identity"/,
    );

    expect(importers).toEqual([]);
  });
});
