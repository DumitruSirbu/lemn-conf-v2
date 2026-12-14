import { FakeTranslationStore } from "@lemnaria/persistence";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as getTranslations } from "@/app/api/staff/translations/route";
import { POST as publishTranslations } from "@/app/api/staff/translations/publish/route";
import { GET as getVersions } from "@/app/api/staff/translations/versions/route";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME,
  ACME_HOST,
  countingDirectory,
  directoryWithFallback,
  type CountingDirectory,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  type AccountRequestInit,
  captureConsole,
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

// M18 W6b S7 (punch item 1): a panel request resolves its organization once, through the admission, and passes it to the
// store, the created rows and the loader. The directory is counted, so a second resolution anywhere in the request shows.

const held = vi.hoisted(() => ({
  store: undefined as unknown,
  storesAsked: [] as unknown[],
  createdRowsAsked: [] as unknown[],
  messagesLoadedFor: [] as unknown[],
}));

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/translations/translation-stores", () => ({
  getTranslationStore: (organization: unknown) => {
    held.storesAsked.push(organization);
    return held.store;
  },
}));
vi.mock("@/lib/server/translations/translation-created-rows", () => ({
  readActiveCreatedRows: (organization: unknown) => {
    held.createdRowsAsked.push(organization);
    return Promise.resolve({ bookVersionId: "test-book", rows: [] });
  },
}));
vi.mock("@/lib/server/translations/effective-messages", async () => {
  const messages = (await import("@/messages/ro.json")).default;
  return {
    loadEffectiveMessages: (overlayOrganization: unknown) => {
      held.messagesLoadedFor.push(overlayOrganization);
      return Promise.resolve(messages);
    },
  };
});

const NETWORK_HEADERS = { "x-forwarded-for": "192.0.2.10" };

let world: OrganizationAwareAccountWorld;
let administrator: OrganizationSignedInAccount;
let directory: CountingDirectory;

beforeEach(async () => {
  world = freshOrganizationAwareAccountWorld([ACME.id]);
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  administrator = await seedSignedInAccountOf(
    ACME.id,
    "administrator@example.test",
  );
  world
    .storesOf(ACME.id)
    .accounts.setRoleOf(administrator.accountId, "administrator");
  const store = new FakeTranslationStore(ACME.id, {
    sessions: world.storesOf(ACME.id).sessions,
    now: world.now,
  });
  store.seedLemnariaLikeOrganization();
  held.store = store;
  held.storesAsked.length = 0;
  held.createdRowsAsked.length = 0;
  held.messagesLoadedFor.length = 0;
  directory = countingDirectory(directoryWithFallback());
  useOrganizationDirectory(directory);
  serveRequestsFrom(ACME_HOST);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function asAdministrator(
  path: string,
  init: AccountRequestInit = {},
): NextRequest {
  return accountRequest(path, {
    cookie: administrator.cookie,
    headers: NETWORK_HEADERS,
    ...init,
  });
}

describe("the panel's reads", () => {
  it.each([
    ["the page's data", "/api/staff/translations", getTranslations],
    ["the versions list", "/api/staff/translations/versions", getVersions],
  ] as const)(
    "%s resolve the host once, and read the store, the rows and the words of that organization",
    async (_name, path, read) => {
      const answer = await read(asAdministrator(path));

      expect(answer.status).toBe(200);
      expect(directory.askedHosts).toHaveLength(1);
      expect(new Set(held.storesAsked)).toEqual(new Set([ACME.id]));
      expect(new Set(held.createdRowsAsked)).toEqual(new Set([ACME.id]));
      expect(new Set(held.messagesLoadedFor)).toEqual(new Set([ACME.id]));
    },
  );
});

describe("a panel write", () => {
  it("resolves the host once, and uses the store and the bucket of that organization", async () => {
    const answer = await publishTranslations(
      asAdministrator("/api/staff/translations/publish", {
        method: "POST",
        json: { expectedDraftRevision: "0", expectedNewestSequenceNumber: 1 },
      }),
    );

    expect(answer.status).toBe(409);
    expect(await answer.json()).toEqual({ status: "nothing-to-publish" });
    expect(directory.askedHosts).toHaveLength(1);
    expect(new Set(held.storesAsked)).toEqual(new Set([ACME.id]));
  });
});
