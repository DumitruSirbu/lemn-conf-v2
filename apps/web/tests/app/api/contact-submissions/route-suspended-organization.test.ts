import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
  type OrganizationId,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeMailSender } from "@/lib/server/mail/fake-mail-sender";

import {
  bodyOf,
  callbackBodyOf,
} from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  ACME_HOST,
  SUSPENDED,
  SUSPENDED_HOST,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import { seedSettings } from "../../../support/organization-settings-world";
import { worldState } from "../../../support/request-world-state";

/**
 * M23 W1 S3 (plan section 9, row 1): a contact submission on a host whose organization is suspended is `503`
 * `CONTACT_UNAVAILABLE`, byte-equal to every other unavailable (ADR 0157), with nothing stored, nothing mailed, no
 * limiter hit, no store opened, and no outage line: nothing failed. The same request on an active host is the positive
 * control, so a request that merely cannot store anything would not pass.
 */
const SUSPENDED_REQUEST_ID = "req_suspended0000001";
const ACME_REQUEST_ID = "req_acme00000000001";
const REVISION = "1";

const world = vi.hoisted(() => ({
  storeOf: undefined as unknown as (organization: OrganizationId) => unknown,
  sender: undefined as unknown,
  storesOpenedFor: [] as OrganizationId[],
}));

vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: (organization: OrganizationId) => {
    world.storesOpenedFor.push(organization);
    return world.storeOf(organization);
  },
}));
vi.mock("@/lib/server/contact/sent-mark-store-instance", () =>
  import("../../../support/sent-mark-store-fake").then((fake) =>
    fake.fakeSentMarkStoreModule(),
  ),
);
vi.mock("@/lib/server/mail/create-mail-sender", () => ({
  createMailSender: () => ({ kind: "sender", sender: world.sender }),
}));
vi.mock("@/lib/server/load-owned-design", () => ({
  loadOwnedDesign: () =>
    Promise.resolve({
      kind: "found",
      design: KITCHEN_L_DESIGN,
      revision: REVISION,
    }),
}));

const { POST } = await import(
  "../../../../src/app/api/contact-submissions/route"
);

let acmeStore: FakeContactSubmissionStore;
let suspendedStore: FakeContactSubmissionStore;
let sender: ReturnType<typeof createFakeMailSender>;
let warn: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  const tables = new FakeContactSubmissionTables();
  acmeStore = new FakeContactSubmissionStore(
    ACME.id,
    { proposeReference: () => "LM-AAAAAAAA" },
    tables,
  );
  suspendedStore = new FakeContactSubmissionStore(
    SUSPENDED.id,
    { proposeReference: () => "LM-SSSSSSSS" },
    tables,
  );
  sender = createFakeMailSender();
  // Acme's mail identity is its own row (D10): without it its settings cannot be read and the request is unavailable.
  seedSettings(ACME.id, settingsWithOwnAddress());
  world.storeOf = (organization) =>
    organization === ACME.id ? acmeStore : suspendedStore;
  world.sender = sender;
  world.storesOpenedFor = [];
  useOrganizationDirectory(directoryWithFallback());
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  error = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function post(body: string, host: string): Promise<Response> {
  return POST(
    new NextRequest("https://lemnaria.test/api/contact-submissions", {
      method: "POST",
      body,
      headers: {
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        host,
        "x-forwarded-for": "192.0.2.10",
      },
    }),
  );
}

function hitsCounted(): number {
  return worldState().rateLimitTables?.windowsByIdentity.size ?? 0;
}

describe("a contact submission on an active host (the control)", () => {
  it("is stored, mailed and counted, so the suspended arm below can be told from a request that cannot write", async () => {
    serveRequestsFrom(ACME_HOST);

    const answer = await post(
      callbackBodyOf({ clientRequestId: ACME_REQUEST_ID }),
      ACME_HOST,
    );

    expect(answer.status).toBe(200);
    expect(acmeStore.heldSubmissions()).toHaveLength(1);
    expect(sender.sent.length).toBeGreaterThan(0);
    expect(hitsCounted()).toBeGreaterThan(0);
  });
});

describe("a contact submission on a host whose organization is suspended", () => {
  beforeEach(() => {
    serveRequestsFrom(SUSPENDED_HOST);
  });

  it.each([
    [
      "a callback request",
      () => callbackBodyOf({ clientRequestId: SUSPENDED_REQUEST_ID }),
    ],
    [
      "a design request",
      () => bodyOf({ clientRequestId: SUSPENDED_REQUEST_ID }),
    ],
  ])(
    "is a 503 CONTACT_UNAVAILABLE that stores, mails and counts nothing, for %s",
    async (_label, bodyOfRequest) => {
      const answer = await post(bodyOfRequest(), SUSPENDED_HOST);

      expect(answer.status).toBe(503);
      expect(await answer.json()).toMatchObject({
        code: "CONTACT_UNAVAILABLE",
      });
      expect(suspendedStore.heldSubmissions()).toEqual([]);
      expect(acmeStore.heldSubmissions()).toEqual([]);
      expect(sender.sent).toEqual([]);
      expect(hitsCounted()).toBe(0);
      expect(world.storesOpenedFor).toEqual([]);
    },
  );

  it("writes no outage line, because nothing failed", async () => {
    await post(
      callbackBodyOf({ clientRequestId: SUSPENDED_REQUEST_ID }),
      SUSPENDED_HOST,
    );

    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it("is byte-equal to the answer of a directory that cannot be asked", async () => {
    const suspended = await post(
      callbackBodyOf({ clientRequestId: SUSPENDED_REQUEST_ID }),
      SUSPENDED_HOST,
    );
    useOrganizationDirectory({
      resolveHost: () => Promise.reject(new Error("the directory is down")),
      listOrganizations: () => Promise.reject(new Error("not asked")),
    });
    const unavailable = await post(
      callbackBodyOf({ clientRequestId: SUSPENDED_REQUEST_ID }),
      SUSPENDED_HOST,
    );

    expect(unavailable.status).toBe(503);
    expect(await suspended.text()).toBe(await unavailable.text());
    expect([...suspended.headers].sort()).toEqual(
      [...unavailable.headers].sort(),
    );
  });
});
