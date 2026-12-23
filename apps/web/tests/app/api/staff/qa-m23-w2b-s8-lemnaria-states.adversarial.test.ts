import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  captureConsole,
  freshAccountWorld,
  jsonOf,
} from "../../../support/account-world";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";

import { LEMNARIA } from "../../../lib/server/organization/directory-for-tests";
import { resetSettingsWorld } from "../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../support/request-world";
import { freshTranslationWorld } from "../../../support/translation-world";
import {
  preview,
  signedInAdministrator,
} from "../../../support/translation-routes";

import { RECORDED_BY_THE_PARENT_COMMIT } from "./qa-m23-w2b-s8-lemnaria-states.recorded";

/**
 * M23 W2b S8, attack 8: Lemnaria's preview is unchanged, in every mail family, language, draft and state of the deployment's
 * origin. Each state was run against the parent of S8 (its two changed modules, from `git show ffacda24~1`) and recorded in
 * `qa-m23-w2b-s8-lemnaria-states.recorded.ts`; this file runs them against the tree and asks for the same. Set
 * `QA_S8_RECORD` to a file name to write the recording, which only the parent's modules should do.
 */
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

interface State {
  readonly name: string;
  readonly mail: string;
  readonly locale: string;
  readonly fields: Record<string, string>;
  readonly origin: string | undefined;
}

const ORIGIN = "https://lemnaria.example";
const DRAFTS: readonly (readonly [string, Record<string, string>])[] = [
  ["no draft", {}],
  ["a subject with the brand", { subject: "Confirm {brand}" }],
  [
    "every field with the brand",
    {
      subject: "{brand}",
      intro: "{brand} {brand}",
      action: "Go {brand}",
      note: "{brand}",
    },
  ],
  ["a subject naming the word", { subject: "Lemnaria and {brand}" }],
  ["a refused draft", { subject: "{nothing}" }],
];
const ORIGINS: readonly (readonly [string, string | undefined])[] = [
  ["a configured origin", ORIGIN],
  ["no origin", undefined],
  ["an origin over http", "http://lemnaria.example"],
  ["an origin with a path", "https://lemnaria.example/shop"],
  ["an origin in capitals", "https://LEMNARIA.example"],
  ["a loopback origin", "https://localhost:3000"],
];

const STATES: readonly State[] = [
  ...FAMILIES.flatMap((mail) =>
    ["ro", "ru"].map((locale) => ({
      name: `${mail}, ${locale}, no draft, a configured origin`,
      mail,
      locale,
      fields: {},
      origin: ORIGIN,
    })),
  ),
  ...DRAFTS.flatMap(([draft, fields]) =>
    ["confirmEmail", "resetPassword"].flatMap((mail) =>
      ["ro", "ru"].map((locale) => ({
        name: `${mail}, ${locale}, ${draft}, a configured origin`,
        mail,
        locale,
        fields,
        origin: ORIGIN,
      })),
    ),
  ),
  ...ORIGINS.flatMap(([label, origin]) =>
    ["confirmEmail", "emailChange"].map((mail) => ({
      name: `${mail}, ro, no draft, ${label}`,
      mail,
      locale: "ro",
      fields: {},
      origin,
    })),
  ),
];

function sha256(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

beforeEach(() => {
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function recordOf(state: State): Promise<unknown> {
  freshAccountWorld();
  freshTranslationWorld();
  resetSettingsWorld();
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [{ ...LEMNARIA, displayName: "Lemnaria" }],
      domains: [],
    }),
  );
  vi.stubEnv("LEMNARIA_PUBLIC_ORIGIN", state.origin);
  const { session } = await signedInAdministrator();
  const answer = await preview(session.cookie, {
    mail: state.mail,
    locale: state.locale,
    fields: state.fields,
  });
  const body = (await jsonOf(answer)) as Record<string, unknown>;
  return JSON.parse(
    JSON.stringify({
      status: answer.status,
      body:
        answer.status === 200
          ? {
              status: body.status,
              subject: sha256(String(body.subject)),
              text: sha256(String(body.text)),
              html: sha256(String(body.html)),
              link:
                /https?:\/\/[^\s"<>]+/u.exec(String(body.text))?.[0] ?? null,
            }
          : body,
    }),
  );
}

describe("Lemnaria's e-mail preview in every family, language, draft and state of the deployment's origin", () => {
  it("is recorded", async () => {
    const outFile = process.env.QA_S8_RECORD;
    if (outFile === undefined) return;
    const recorded: Record<string, unknown> = {};
    for (const state of STATES) recorded[state.name] = await recordOf(state);
    writeFileSync(outFile, JSON.stringify(recorded, null, 2));
  });

  it.each(STATES.map((state) => [state.name, state] as const))(
    "gives for %s what the parent of S8 gave",
    async (name, state) => {
      if (process.env.QA_S8_RECORD !== undefined) return;
      const recorded = RECORDED_BY_THE_PARENT_COMMIT[name];
      expect(recorded, `a recording for ${name}`).toBeDefined();

      expect(await recordOf(state)).toEqual(recorded);
    },
  );
});
