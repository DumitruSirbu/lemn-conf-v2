import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  ACME_HOST,
  directoryWithoutFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  captureConsole,
  freshAccountWorld,
} from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { worldState } from "../../../support/request-world-state";
import {
  expectedOf,
  pendingOf,
  preview,
  restore,
  saveDraft,
  signedInAdministrator,
  versionsOf,
  publish,
} from "../../../support/translation-routes";
import { freshTranslationWorld } from "../../../support/translation-world";

/**
 * M18 W1b, QA: the staff translation writes resolve the organization only after the session is admitted and the body is
 * read, so no request without a session and a valid body ever reaches that resolver (the census beside the routes cannot
 * send one). Here a signed-in administrator sends the writes a healthy world answers, and then again with an
 * organization that cannot be told: the framework's 404 or the route's own 503, nothing counted, and no draft written.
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

const KEY = "room.title";
const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const RESOLVER_TEXT_CANARY = "TRANSLATION-RESOLVER-TEXT-CANARY-8e44";
const A_VERSION_ID = "b".repeat(21);
/** One per write `writesOf` builds: the draft, the publish, the e-mail preview and the restore. */
const WRITE_INDEXES = [0, 1, 2, 3];

interface WriteUnderTest {
  readonly label: string;
  readonly send: (cookie: string) => Promise<Response>;
}

/** What each write sends, built in a healthy world, so a refusal in the arms is the organization's and no other. */
async function writesOf(cookie: string): Promise<WriteUnderTest[]> {
  const expected = await expectedOf(cookie, KEY);
  const pending = await pendingOf(cookie);
  const shown = await versionsOf(cookie);
  return [
    {
      label: "PUT the draft",
      send: () =>
        saveDraft(cookie, {
          kind: "set",
          locale: "ro",
          key: KEY,
          text: "Un titlu",
          expected,
        }),
    },
    {
      label: "POST the publish",
      send: () =>
        publish(cookie, {
          expectedDraftRevision: pending.draftRevision,
          expectedNewestSequenceNumber: pending.newestSequenceNumber,
        }),
    },
    {
      label: "POST the e-mail preview",
      send: () =>
        preview(cookie, { mail: "confirmEmail", locale: "ro", fields: {} }),
    },
    {
      label: "POST the restore",
      send: () =>
        restore(cookie, A_VERSION_ID, {
          expectedDraftRevision: shown.draftRevision,
          expectedNewestSequenceNumber: shown.newestSequenceNumber,
        }),
    },
  ];
}

function hitsCounted(): number {
  return worldState().rateLimitTables?.windowsByIdentity.size ?? 0;
}

/** The counters of the healthy reads that built the requests are not the arm's: the arm starts from none. */
function forgetCounters(): void {
  const state = worldState();
  state.rateLimitTables = undefined;
  state.rateLimitStores.clear();
}

let cookie: string;
let writes: WriteUnderTest[];
let logged: () => string;

beforeEach(async () => {
  freshAccountWorld();
  freshTranslationWorld();
  logged = (() => {
    const { everything } = captureConsole();
    return everything;
  })();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  ({ cookie } = (await signedInAdministrator()).session);
  writes = await writesOf(cookie);
  forgetCounters();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a translation write, with a signed-in administrator and a body the healthy world accepts", () => {
  it.each(WRITE_INDEXES)(
    "is judged in a healthy world, so the arms below start from a request that reaches the limiter (write %i)",
    async (index) => {
      serveRequestsFrom(ACME_HOST);

      await writes[index]?.send(cookie);

      expect(hitsCounted()).toBeGreaterThan(0);
    },
  );

  it.each(WRITE_INDEXES)(
    "is the framework's 404 for a host that maps to nothing, with nothing counted (write %i)",
    async (index) => {
      useOrganizationDirectory(directoryWithoutFallback());
      serveRequestsFrom("unmapped-translation-host.example");

      const failure = await writes[index]
        ?.send(cookie)
        .catch((thrown: unknown) => thrown);

      expect(failure).toMatchObject({ digest: NOT_FOUND_DIGEST });
      expect(hitsCounted()).toBe(0);
    },
  );

  it.each(WRITE_INDEXES)(
    "is 503, with nothing counted and no resolver text in any line, for a directory that rejects (write %i)",
    async (index) => {
      serveRequestsFrom(ACME_HOST);
      useOrganizationDirectory({
        resolveHost: () => Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
        listOrganizations: () =>
          Promise.reject(new Error(RESOLVER_TEXT_CANARY)),
      });

      const answer = await writes[index]?.send(cookie);

      expect(answer?.status).toBe(503);
      expect(hitsCounted()).toBe(0);
      expect(logged()).not.toContain(RESOLVER_TEXT_CANARY);
      expect(logged()).not.toContain(ACME_HOST);
    },
  );

  it.each(WRITE_INDEXES)(
    "is 503, with nothing counted, for a host source that names no source (write %i)",
    async (index) => {
      serveRequestsFrom(ACME_HOST);
      vi.stubEnv("TRUSTED_HOST_SOURCE", "not-a-host-source-8e44");

      const answer = await writes[index]?.send(cookie);

      expect(answer?.status).toBe(503);
      expect(hitsCounted()).toBe(0);
      expect(logged()).not.toContain("not-a-host-source-8e44");
    },
  );
});
