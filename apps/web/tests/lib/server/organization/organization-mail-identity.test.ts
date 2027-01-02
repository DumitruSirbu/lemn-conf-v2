import { domainToASCII } from "node:url";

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
  type MailIdentityOutcome,
} from "@/lib/server/organization/organization-mail-identity";
import type { SettingsReading } from "@/lib/server/organization/organization-settings-reader";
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
    hosts:
      overrides.canonical?.kind === "host"
        ? [OWN_HOST, overrides.canonical.host]
        : [OWN_HOST],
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
    ["no canonical host", NO_CANONICAL, "no-origin"],
    [
      "a canonical host that is loopback",
      { kind: "host", host: "localhost" },
      "origin-unusable",
    ],
    [
      "a canonical host that is an address",
      { kind: "host", host: "10.0.0.1" },
      "origin-unusable",
    ],
    [
      "a canonical host in upper case",
      { kind: "host", host: "Shop.example" },
      "origin-unusable",
    ],
  ] as const)(
    "gives an organization with %s no origin, for the reason %s, as permanent, and never the deployment's, keeping its address",
    (_name, canonical, reason) => {
      const identity = resolvedOf(
        mailIdentityOf({
          entry: entryOf({ canonical }),
          settings: read(settingsOf()),
          environment: DEPLOYMENT_ENVIRONMENT,
        }),
      );

      expect(identity.origin).toEqual({ status: "none", reason });
      expect(identity.addressing.recipient).toEqual({
        kind: "address",
        address: OWN_ADDRESS,
      });
    },
  );

  it("writes the recipient and the Reply-To in the ASCII form the transport writes, so the adapter accepts them unchanged", () => {
    const identity = resolvedOf(
      mailIdentityOf({
        entry: entryOf(),
        settings: read(
          settingsOf({ notificationAddress: "shop@bücher.example" }),
        ),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    );

    expect(identity.addressing.recipient).toEqual({
      kind: "address",
      address: "shop@xn--bcher-kva.example",
    });
    expect(identity.addressing.identity).toMatchObject({
      replyTo: "shop@xn--bcher-kva.example",
    });
  });

  it("takes an address that is no address once its domain is ASCII: stored in 254 characters or fewer, written in more", () => {
    const label = (offset: number) =>
      Array.from({ length: 20 }, (_, at) =>
        String.fromCharCode(0x4e00 + offset * 500 + at * 7),
      ).join("");
    const domain = `${[0, 1, 2, 3, 4].map(label).join(".")}.example`;
    const stored = `${"a".repeat(64)}@${domain}`;
    const written = `${"a".repeat(64)}@${domainToASCII(domain)}`;
    expect(stored.length).toBeLessThanOrEqual(254);
    expect(written.length).toBeGreaterThan(254);
    expect(domainToASCII(domain).length).toBeLessThanOrEqual(253);

    const identity = resolvedOf(
      mailIdentityOf({
        entry: entryOf(),
        settings: read(settingsOf({ notificationAddress: stored })),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    );

    expect(identity.addressing.recipient).toEqual({ kind: "none" });
    expect("replyTo" in identity.addressing.identity).toBe(false);
  });

  it("takes an address of exactly 254 characters written, the longest SMTP carries, and none of 255", () => {
    const domainOf = (last: number) =>
      `${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(last)}`;
    const longest = `${"a".repeat(64)}@${domainOf(61)}`;
    const oneOver = `${"a".repeat(64)}@${domainOf(62)}`;
    expect(longest).toHaveLength(254);
    expect(oneOver).toHaveLength(255);

    const recipientOf = (notificationAddress: string) =>
      resolvedOf(
        mailIdentityOf({
          entry: entryOf(),
          settings: read(settingsOf({ notificationAddress })),
          environment: DEPLOYMENT_ENVIRONMENT,
        }),
      ).addressing.recipient;

    expect(recipientOf(longest)).toEqual({ kind: "address", address: longest });
    expect(recipientOf(oneOver)).toEqual({ kind: "none" });
  });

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
    ["a private-use character", "Acme\uE000"],
    ["a private-use character from the supplementary planes", "Ac\u{F0000}me"],
  ])(
    "refuses, as permanent, an organization whose name has %s",
    (_name, displayName) => {
      expect(
        mailIdentityOf({
          entry: entryOf({ displayName }),
          settings: read(settingsOf()),
          environment: DEPLOYMENT_ENVIRONMENT,
        }),
      ).toEqual({
        kind: "refused",
        reason: "display-name-unusable",
        addressing: {
          recipient: { kind: "none" },
          identity: { kind: "deployment" },
        },
      });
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

  it('judges the name before the flags, for the organization that uses the deployment\'s identity too, and takes "Lemnaria"', () => {
    const bad = mailIdentityOf({
      entry: entryOf({ displayName: "Lemnaria\r\nBcc: v@x.example" }),
      settings: read(LEMNARIA_SETTINGS),
      environment: DEPLOYMENT_ENVIRONMENT,
    });
    const lemnaria = mailIdentityOf({
      entry: entryOf({ id: 2, slug: "lemnaria", displayName: "Lemnaria" }),
      settings: read(LEMNARIA_SETTINGS),
      environment: DEPLOYMENT_ENVIRONMENT,
    });

    expect(bad.kind).toBe("refused");
    expect(lemnaria.kind).toBe("resolved");
  });

  it("refuses for the name before it asks what the settings say, so a name that cannot stand is permanent whatever they hold", () => {
    expect(
      mailIdentityOf({
        entry: entryOf({ displayName: "\u202Eevil" }),
        settings: UNREADABLE,
        environment: DEPLOYMENT_ENVIRONMENT,
      }).kind,
    ).toBe("refused");
  });

  it("carries the name it judged in the resolved identity, the very value the sender is written with", () => {
    const identity = resolvedOf(
      mailIdentityOf({
        entry: entryOf({ displayName: "Мебель Плюс" }),
        settings: read(settingsOf()),
        environment: DEPLOYMENT_ENVIRONMENT,
      }),
    );

    expect(identity.displayName).toBe("Мебель Плюс");
    expect(identity.addressing.identity).toMatchObject({
      displayName: identity.displayName,
    });
  });

  it("hands the refusing addressing of a refused name to a sender factory that builds a sender that refuses, with no deployment value in it", () => {
    const outcome = mailIdentityOf({
      entry: entryOf({ displayName: "\u202Eevil" }),
      settings: read(LEMNARIA_SETTINGS),
      environment: DEPLOYMENT_ENVIRONMENT,
    });

    expect(outcome).toMatchObject({ kind: "refused" });
    expect(JSON.stringify(outcome)).not.toMatch(/SENTINEL|deploy\.lemnaria/);
    expect(
      (outcome as { addressing: { recipient: unknown } }).addressing.recipient,
    ).toEqual({ kind: "none" });
  });

  it("tells an entry from a missing one by what an entry is, not by a member named kind: an object with kind and no organization is not held", () => {
    for (const notAnEntry of [
      { kind: "not-in-directory" },
      { kind: "anything" },
      {},
      { organization: "unreadable", hosts: [] },
    ]) {
      expect(
        mailIdentityOf({
          entry: notAnEntry as never,
          settings: read(settingsOf()),
          environment: DEPLOYMENT_ENVIRONMENT,
        }),
      ).toEqual({ kind: "unreadable", reason: "directory-unavailable" });
    }
  });

  it("takes a flag as set only when it is exactly true", () => {
    for (const notTrue of [1, "true", "yes", {}, null, undefined, 0]) {
      const identity = resolvedOf(
        mailIdentityOf({
          entry: entryOf({ canonical: NO_CANONICAL }),
          settings: read(
            settingsOf({
              usesDeploymentOrigin: notTrue as never,
              usesDeploymentNotificationAddress: notTrue as never,
            }),
          ),
          environment: DEPLOYMENT_ENVIRONMENT,
        }),
      );

      expect(identity.origin).toEqual({ status: "none", reason: "no-origin" });
      expect(identity.addressing.identity.kind).toBe("organization");
      expect(JSON.stringify(identity)).not.toContain("deploy.lemnaria");
    }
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
    /** The form a mail is written in, where it differs from the stored one (an IDN domain). */
    readonly written?: string;
  }
  interface Canonical {
    readonly value: HostDirectoryEntry["canonical"];
    readonly origin: string | undefined;
  }

  /** No host at all is `no-origin`; a host the maker refuses is `origin-unusable`. */
  function missingOriginReasonOf(canonical: Canonical) {
    return canonical.value.kind === "host" ? "origin-unusable" : "no-origin";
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
    {
      text: "shop@bücher.example",
      isPlainMailbox: true,
      written: "shop@xn--bcher-kva.example",
    },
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
    { value: { kind: "host", host: "a.localhost" }, origin: undefined },
    { value: { kind: "host", host: "shop" }, origin: undefined },
    {
      value: { kind: "host", host: "xn--bcher-kva.example" },
      origin: "https://xn--bcher-kva.example",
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
    if (!it.name.isUsable) return "refused";
    if (it.reading !== "read") return "unreadable";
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
              ? { status: "none", reason: missingOriginReasonOf(it.canonical) }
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
              ? {
                  kind: "address",
                  address: it.address.written ?? it.address.text,
                }
              : { kind: "none" },
          );
          expect(addressing.identity).toEqual(
            it.address.isPlainMailbox
              ? {
                  kind: "organization",
                  displayName: it.name.text,
                  replyTo: it.address.written ?? it.address.text,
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

  it("is told apart as transient and permanent: only a missing entry or unreadable settings (with a usable name) are transient, and only an unusable name is permanent, for every flag", () => {
    fc.assert(
      fc.property(situation, (it) => {
        const outcome = mailIdentityOf({
          entry: entryOfSituation(it, it.who),
          settings: settingsReadingOf(it),
          environment: it.environment,
        });

        if (outcome.kind === "unreadable") {
          expect(
            it.entry !== "held" || (it.name.isUsable && it.reading !== "read"),
          ).toBe(true);
        }
        if (outcome.kind === "refused") {
          expect(it.entry === "held" && !it.name.isUsable).toBe(true);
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

  it("writes its line through the shared writer and reaches console nowhere itself", () => {
    expect(source).toContain("writeFirstOrganizationLine(");
    expect(source).not.toMatch(/\bconsole\b/);
  });
});

describe("readMailIdentity: the request's reader", () => {
  let warn: MockInstance<typeof console.warn>;
  let loaded: ReturnType<typeof loadModules> | undefined;

  /** The modules as a new process has them, so a line written once per process is written once for each test. */
  async function loadModules() {
    vi.resetModules();
    const identity = await import(
      "@/lib/server/organization/organization-mail-identity"
    );
    const reader = await import(
      "@/lib/server/organization/organization-settings-reader"
    );
    return {
      readMailIdentity: identity.readMailIdentity,
      readOrganizationSettings: reader.readOrganizationSettings,
    };
  }

  async function modules() {
    loaded ??= loadModules();
    return loaded;
  }

  async function readMailIdentity(organization: OrganizationId) {
    return (await modules()).readMailIdentity(organization);
  }

  beforeEach(async () => {
    loaded = undefined;
    await modules();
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

  it("writes its line once for an organization and a reason, however many mails ask, and again for another organization or reason", async () => {
    await readMailIdentity(ACME.id);
    await readMailIdentity(ACME.id);
    await readMailIdentity(99 as OrganizationId);
    await readMailIdentity(99 as OrganizationId);
    useOrganizationDirectory(
      directoryOf([{ id: ACME.id, displayName: "\u202Eevil" }]),
    );
    await readMailIdentity(ACME.id);
    await readMailIdentity(ACME.id);

    expect(
      linesOf(UNREADABLE_EVENT).map(({ organizationId, reason }) => [
        organizationId,
        reason,
      ]),
    ).toEqual([
      [ACME.id, "settings-unreadable"],
      [99, "directory-unavailable"],
      [ACME.id, "display-name-unusable"],
    ]);
  });

  it("writes no line for no recipient or no origin, which each path writes for what it needs", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [LEMNARIA, ACME],
        domains: [{ host: "acme.example", organizationId: ACME.id }],
      }),
    );
    seedSettings(ACME.id, settingsOf({ notificationAddress: null }));

    const identity = resolvedOf(await readMailIdentity(ACME.id));

    expect(identity.origin).toEqual({ status: "none", reason: "no-origin" });
    expect(identity.addressing.recipient).toEqual({ kind: "none" });
    expect(linesOf(UNREADABLE_EVENT)).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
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
      addressing: {
        recipient: { kind: "none" },
        identity: { kind: "deployment" },
      },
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
    const { readOrganizationSettings } = await modules();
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

describe("who takes the identity", () => {
  it("is imported by the three mail paths' own modules, the e-mail preview (S8, D13), the account challenge's host reader (W5-S1) and the getting-started panel's share link (M20 W3), and by nothing else in src", () => {
    const importers = sourceFilesMatching(
      /from "@\/lib\/server\/organization\/organization-mail-identity"/,
    );

    expect([...importers].sort()).toEqual([
      "app/api/cron/staff-change-digest/route.ts",
      "lib/server/account/account-request.ts",
      "lib/server/account/queue-account-mail.ts",
      "lib/server/contact/contact-mail-ports.ts",
      "lib/server/contact/contact-production-ports.ts",
      "lib/server/staff/getting-started.ts",
      "lib/server/staff/run-staff-change-digest.ts",
      "lib/server/staff/staff-change-digest-identity.ts",
      "lib/server/translations/translation-handlers.ts",
    ]);
  });
});
