import { fc } from "@fast-check/vitest";
import {
  FakeOrganizationDirectory,
  OrganizationSettingsStoreError,
  type OrganizationSettings,
} from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { isMailFamilyName } from "@/lib/server/translations/translation-mail-preview";

import {
  captureConsole,
  freshAccountWorld,
  jsonOf,
} from "../../../support/account-world";
import {
  ACME,
  LEMNARIA,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import {
  probeSettingsStore,
  resetSettingsWorld,
} from "../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../support/request-world";
import { freshTranslationWorld } from "../../../support/translation-world";
import {
  preview,
  signedInAdministrator,
} from "../../../support/translation-routes";

/**
 * M23 W2b S8, attack 8: the e-mail preview is asked for the organization of the staff request, with the identity read
 * by the real reader over the real rules (nothing is stood in for), the organization's row, its name and its host. For an
 * organization that does not use the deployment's origin, nothing of the deployment (its origin, "Lemnaria") and nothing of
 * another organization (its host, its name) is in the preview, whatever the name holds and whatever the draft says with
 * `{brand}`. The organization under test is organization 2 with its flags false: the identity follows the flags, never the id.
 */
const DEPLOYMENT_ORIGIN_HOST = "origin-sentinel.example";
const DEPLOYMENT_ORIGIN = `https://${DEPLOYMENT_ORIGIN_HOST}`;
const OWN_HOST = "kitchens.shop-two.example";
const ANOTHER_HOST = "kitchens.shop-three.example";
const EXAMPLE_ORIGIN = "https://example.com";

const FAMILIES = [
  "confirmEmail",
  "alreadyRegistered",
  "resetPassword",
  "passwordChanged",
  "emailChange",
  "emailChangeAddressInUse",
  "emailChanged",
  "emailChangeReverted",
  "emailChangeRequested",
] as const;
const LINK_FAMILIES = [
  "confirmEmail",
  "resetPassword",
  "emailChange",
  "emailChanged",
] as const;
const LOCALES = ["ro", "ru"] as const;

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/translations/translation-stores", () =>
  import("../../../support/translation-world").then((world) =>
    world.translationStoresModule(),
  ),
);
vi.mock("@/lib/server/translations/translation-created-rows", () =>
  import("../../../support/translation-world").then((world) =>
    world.createdRowsModule(),
  ),
);

beforeEach(() => {
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", DEPLOYMENT_ORIGIN);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function directoryOf(
  name: string,
  hasCanonicalHost: boolean,
): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations: [
      { ...LEMNARIA, displayName: name },
      { ...ACME, displayName: "Another Shop Name" },
    ],
    domains: [
      ...(hasCanonicalHost
        ? [
            {
              host: OWN_HOST,
              organizationId: LEMNARIA_ORGANIZATION_ID,
              isCanonical: true,
            },
          ]
        : []),
      { host: ANOTHER_HOST, organizationId: ACME.id, isCanonical: true },
    ],
  });
}

function rowOf(usesDeploymentOrigin: boolean): OrganizationSettings {
  return {
    ...settingsWithOwnAddress(),
    usesDeploymentOrigin,
    usesDeploymentNotificationAddress: false,
  };
}

async function previewOf(
  mail: string,
  locale: string,
  fields: Record<string, string>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const { session } = await signedInAdministrator();
  const answer = await preview(session.cookie, { mail, locale, fields });
  return {
    status: answer.status,
    body: (await jsonOf(answer)) as Record<string, unknown>,
  };
}

function freshWorlds(): void {
  freshAccountWorld();
  freshTranslationWorld();
  resetSettingsWorld();
}

const NAMES = [
  "Acme Kuhni",
  "O'Brien's '{kitchens}'",
  "Acme {brand} {0}",
  "{count, plural, one {#} other {# x}}",
  'Acme <b>x</b> & "Sons"',
  "Кухни Акме",
  "x".repeat(120),
  "A",
  "Acme ' {",
  "Acme '}'",
  "<script>alert(1)</script>",
  "Lemnaria Plus",
];

const DRAFTS: readonly Record<string, string>[] = [
  {},
  { subject: "Confirm {brand}" },
  { intro: "{brand} {brand} {brand}" },
  { subject: "Lemnaria and {brand}" },
  { intro: "Open the link of {brand}, not of Lemnaria." },
  { action: "Go to {brand}" },
  { note: "{brand}" },
  { subject: "{brand}", intro: "{brand}", action: "{brand}", note: "{brand}" },
];

describe("a preview of an organization that does not use the deployment's origin", () => {
  it("shows its own origin or the example one and its own name, and nothing of the deployment or of another organization, over generated names, drafts, families and states", async () => {
    let shown = 0;
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...NAMES),
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom(...FAMILIES),
        fc.constantFrom(...LOCALES),
        fc.constantFrom(...DRAFTS),
        async (
          name,
          usesDeploymentOrigin,
          hasCanonicalHost,
          isDeploymentOriginSet,
          family,
          locale,
          fields,
        ) => {
          freshWorlds();
          vi.stubEnv(
            "LEMNARIA_PUBLIC_ORIGIN",
            isDeploymentOriginSet ? DEPLOYMENT_ORIGIN : undefined,
          );
          useOrganizationDirectory(directoryOf(name, hasCanonicalHost));
          probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
            Promise.resolve(rowOf(usesDeploymentOrigin)),
          );

          const { status, body } = await previewOf(family, locale, fields);

          if (status !== 200) {
            expect([422, 503]).toContain(status);
            expect(JSON.stringify(body)).not.toContain(name);
            return;
          }
          shown += 1;
          const everything = [body.subject, body.text, body.html].join("\n");
          const owned =
            usesDeploymentOrigin && isDeploymentOriginSet
              ? DEPLOYMENT_ORIGIN
              : !usesDeploymentOrigin && hasCanonicalHost
                ? `https://${OWN_HOST}`
                : EXAMPLE_ORIGIN;
          const lower = everything.toLowerCase();
          if (
            name !== "Lemnaria Plus" &&
            !fields.subject?.includes("Lemnaria") &&
            !fields.intro?.includes("Lemnaria")
          ) {
            expect(lower, "the deployment's name").not.toContain("lemnaria");
          }
          expect(everything).not.toContain(ANOTHER_HOST);
          expect(everything).not.toContain("Another Shop Name");
          if (!usesDeploymentOrigin || !isDeploymentOriginSet) {
            expect(everything).not.toContain(DEPLOYMENT_ORIGIN_HOST);
          }
          if (usesDeploymentOrigin || !hasCanonicalHost) {
            expect(everything).not.toContain(OWN_HOST);
          }
          if ((LINK_FAMILIES as readonly string[]).includes(family)) {
            expect(body.text).toContain(`${owned}/`);
            for (const other of [
              DEPLOYMENT_ORIGIN,
              `https://${OWN_HOST}`,
              EXAMPLE_ORIGIN,
            ]) {
              if (other !== owned) {
                expect(body.text, `no link on ${other}`).not.toContain(
                  `${other}/`,
                );
              }
            }
          }
          expect(everything).not.toMatch(/undefined|\[object|NaN/u);
          expect(isMailFamilyName(family)).toBe(true);
        },
      ),
      { numRuns: 120 },
    );
    expect(shown).toBeGreaterThan(20);
  }, 300_000);

  it.each(NAMES.filter((name) => !/[{}<>'&"]/u.test(name)))(
    "says the organization's own name, as typed, in the subject and the text of the confirmation, for %s",
    async (name) => {
      freshWorlds();
      useOrganizationDirectory(directoryOf(name, true));
      probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
        Promise.resolve(rowOf(false)),
      );

      const { status, body } = await previewOf("confirmEmail", "ro", {});

      expect(status).toBe(200);
      expect(String(body.subject)).toContain(name);
      expect(String(body.text)).toContain(name);
    },
  );

  it.each(
    NAMES.filter(
      (name) => /[{}<>'&"]/u.test(name) && !name.includes("<script"),
    ),
  )(
    "says a name holding ICU syntax or markup as it was typed in the subject and the text, and escaped in the html, for %s",
    async (name) => {
      freshWorlds();
      useOrganizationDirectory(directoryOf(name, true));
      probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
        Promise.resolve(rowOf(false)),
      );

      const { status, body } = await previewOf("confirmEmail", "ro", {});

      expect(status).toBe(200);
      expect(String(body.subject)).toContain(name);
      expect(String(body.text)).toContain(name);
      expect(String(body.html)).not.toContain("<b>x</b>");
      expect(String(body.html)).not.toContain("<script");
    },
  );
});

describe("a preview of an identity that cannot stand behind it", () => {
  const STATES: readonly (readonly [string, () => void])[] = [
    [
      "unreadable settings",
      () => {
        useOrganizationDirectory(directoryOf("Acme Kuhni", true));
        probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
          Promise.reject(new OrganizationSettingsStoreError("unreadable")),
        );
      },
    ],
    [
      "a settings row that is missing",
      () => {
        useOrganizationDirectory(directoryOf("Acme Kuhni", true));
        probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
          Promise.reject(new OrganizationSettingsStoreError("no-row")),
        );
      },
    ],
    [
      "a name that cannot stand",
      () => {
        useOrganizationDirectory(directoryOf("Acme\u202Eevil", true));
        probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
          Promise.resolve(rowOf(false)),
        );
      },
    ],
    [
      "a name that cannot stand, for the organization that uses the deployment's values",
      () => {
        useOrganizationDirectory(directoryOf("Acme\u0007bell", true));
        probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
          Promise.resolve(rowOf(true)),
        );
      },
    ],
    [
      "a host directory that cannot be read",
      () => {
        const inner = directoryOf("Acme Kuhni", true);
        useOrganizationDirectory(
          Object.assign(Object.create(inner) as FakeOrganizationDirectory, {
            readHostDirectory: () =>
              Promise.reject(new Error("the directory is down")),
          }),
        );
        probeSettingsStore(LEMNARIA_ORGANIZATION_ID, () =>
          Promise.resolve(rowOf(false)),
        );
      },
    ],
  ];

  it("answers 503 with one body that says nothing of why, whichever the cause, and shows no preview", async () => {
    const answers: { status: number; body: string }[] = [];
    for (const [, arrange] of STATES) {
      freshWorlds();
      arrange();

      const { status, body } = await previewOf("confirmEmail", "ro", {
        subject: "Confirm {brand}",
      });

      answers.push({ status, body: JSON.stringify(body) });
    }

    expect(answers.map(({ status }) => status)).toEqual(STATES.map(() => 503));
    expect(new Set(answers.map(({ body }) => body)).size).toBe(1);
    for (const { body } of answers) {
      for (const word of [
        "settings",
        "name",
        "Acme",
        "directory",
        "identity",
        "row",
        "unreadable",
        "Lemnaria",
        DEPLOYMENT_ORIGIN_HOST,
      ]) {
        expect(body.toLowerCase(), word).not.toContain(word.toLowerCase());
      }
      expect(body).not.toContain("subject");
      expect(body).not.toContain("html");
    }
  });
});
