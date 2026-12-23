import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PREVIEW_TOKEN } from "@/lib/server/translations/translation-mail-preview";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import type { MailIdentityOutcome } from "@/lib/server/organization/organization-mail-identity";
import type { PublicOrigin } from "@/lib/server/public-origin";

import {
  captureConsole,
  freshAccountWorld,
  jsonOf,
} from "../../../support/account-world";
import { usableNameForTest } from "../../../support/mail-display-name";
import { freshTranslationWorld } from "../../../support/translation-world";
import {
  preview,
  signedInAdministrator,
} from "../../../support/translation-routes";

/**
 * M23 W2b S8, D13: the e-mail preview shows the organization's own origin (the example one when it has none) and its own
 * name, never another organization's. The identity is the one the real mail is sent with, so it is read here as the
 * handler reads it and handed in by a spy.
 */
const identityOf = vi.hoisted(() => vi.fn());

vi.mock("@/lib/server/organization/organization-mail-identity", () => ({
  readMailIdentity: identityOf,
}));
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

const DEPLOYMENT_ORIGIN = "https://deployment.example";
const OWN_ORIGIN = "https://shop.acme.example" as PublicOrigin;
const OWN_NAME = "Acme Kuhni";
const EXAMPLE_ORIGIN = "https://example.com";

beforeEach(() => {
  freshAccountWorld();
  freshTranslationWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", DEPLOYMENT_ORIGIN);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  identityOf.mockReset();
});

function resolvedAs(
  origin: MailIdentityOutcome extends infer Outcome
    ? Outcome extends { kind: "resolved"; identity: { origin: infer Origin } }
      ? Origin
      : never
    : never,
  name: string,
): MailIdentityOutcome {
  return {
    kind: "resolved",
    identity: {
      origin,
      addressing: {
        recipient: { kind: "none" },
        identity: { kind: "deployment" },
      },
      locales: { locales: ["ro", "ru"], defaultLocale: "ro" },
      displayName: usableNameForTest(name),
    },
  };
}

async function previewBody(): Promise<{
  status: number;
  body: { subject: string; text: string; html: string };
}> {
  const { session } = await signedInAdministrator();
  const answer = await preview(session.cookie, {
    mail: "confirmEmail",
    locale: "ro",
    fields: {},
  });
  return {
    status: answer.status,
    body: (await jsonOf(answer)) as {
      subject: string;
      text: string;
      html: string;
    },
  };
}

describe("an organization's e-mail preview", () => {
  it("is on its own origin and in its own name, never the deployment's origin or Lemnaria's", async () => {
    identityOf.mockResolvedValue(
      resolvedAs({ status: "origin", origin: OWN_ORIGIN }, OWN_NAME),
    );

    const { status, body } = await previewBody();

    expect(status).toBe(200);
    expect(body.text).toContain(`${OWN_ORIGIN}/`);
    expect(body.text).toContain(PREVIEW_TOKEN);
    expect(body.subject).toContain(OWN_NAME);
    for (const shown of [body.subject, body.text, body.html]) {
      expect(shown).not.toContain("Lemnaria");
      expect(shown).not.toContain(DEPLOYMENT_ORIGIN);
    }
  });

  it.each([
    ["no canonical host", { status: "none", reason: "no-origin" }],
    [
      "a deployment origin that is unset",
      { status: "none", reason: "deployment-origin-unset" },
    ],
  ] as const)(
    "is on the example origin when the identity has none (%s), never on the deployment's",
    async (_name, origin) => {
      identityOf.mockResolvedValue(resolvedAs(origin, OWN_NAME));

      const { body } = await previewBody();

      expect(body.text).toContain(`${EXAMPLE_ORIGIN}/`);
      expect(body.text).not.toContain(DEPLOYMENT_ORIGIN);
    },
  );

  it("is Lemnaria's own, on the deployment's origin and under the files' brand, for the organization that uses the deployment's", async () => {
    identityOf.mockResolvedValue(
      resolvedAs(
        { status: "origin", origin: DEPLOYMENT_ORIGIN as PublicOrigin },
        "Lemnaria",
      ),
    );

    const { body } = await previewBody();

    expect(body.text).toContain(`${DEPLOYMENT_ORIGIN}/`);
    expect(body.subject).toContain("Lemnaria");
  });

  it.each([
    [
      "unreadable",
      { kind: "unreadable", reason: "settings-unreadable" } as const,
    ],
    [
      "refused for its name",
      {
        kind: "refused",
        reason: "display-name-unusable",
        addressing: {
          recipient: { kind: "none" },
          identity: { kind: "deployment" },
        },
      } as const,
    ],
  ])(
    "is the route's 503 and no preview when the identity is %s: no mail of the organization would be sent",
    async (_name, outcome) => {
      identityOf.mockResolvedValue(outcome);
      const { session } = await signedInAdministrator();

      const answer = await preview(session.cookie, {
        mail: "confirmEmail",
        locale: "ro",
        fields: {},
      });

      expect(answer.status).toBe(503);
      expect(JSON.stringify(await jsonOf(answer))).not.toContain("Acme");
    },
  );
});
