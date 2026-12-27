import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import {
  FakeContactSubmissionStore,
  FakeContactSubmissionTables,
  type OrganizationId,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeMailSender } from "@/lib/server/mail/fake-mail-sender";

import { callbackBodyOf } from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  SUSPENDED,
  SUSPENDED_HOST,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import { worldState } from "../../../support/request-world-state";

/**
 * M23 W1 S3, adversarial QA (part B): the contact route on a suspended host, for the requests the S3 tests do not send.
 * Setup as in `route-suspended-organization.test.ts`.
 *
 * (Its own header follows.) M23 W1 S3 (plan section 9, row 1): a contact submission on a host whose organization is suspended is `503`
 * `CONTACT_UNAVAILABLE`, byte-equal to every other unavailable (ADR 0157), with nothing stored, nothing mailed, no
 * limiter hit, no store opened, and no outage line: nothing failed. The same request on an active host is the positive
 * control, so a request that merely cannot store anything would not pass.
 */
const SUSPENDED_REQUEST_ID = "req_suspended0000001";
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

function hitsCounted(): number {
  return worldState().rateLimitTables?.windowsByIdentity.size ?? 0;
}

function postWith(
  host: string,
  { body, headers }: { body: string; headers: Record<string, string> },
): Promise<Response> {
  return POST(
    new NextRequest("https://lemnaria.test/api/contact-submissions", {
      method: "POST",
      body,
      headers: { host, "x-forwarded-for": "192.0.2.10", ...headers },
    }),
  );
}

const SAME_ORIGIN_JSON = {
  "sec-fetch-site": "same-origin",
  "content-type": "application/json",
};

describe("a contact request refused before the body is read, on a host whose organization is suspended", () => {
  /** These refusals come before the organization is resolved (M18 W8k order), so they keep their own 4xx answers and
   *  write one refusal line that names no organization. What must hold is what a suspension promises: nothing is
   *  stored, mailed, counted or opened, no outage line is written, and the line holds no host. */
  it.each([
    [
      "a cross-site request",
      { "sec-fetch-site": "cross-site", "content-type": "application/json" },
      "{}",
      403,
    ],
    [
      "a request that is not JSON",
      { "sec-fetch-site": "same-origin", "content-type": "text/plain" },
      "x",
      415,
    ],
    ["an oversized body", SAME_ORIGIN_JSON, "x".repeat(9000), 413],
  ])(
    "stores, mails, counts and opens nothing for %s, and writes no outage line and no host",
    async (_label, headers, body, expectedStatus) => {
      serveRequestsFrom(SUSPENDED_HOST);

      const answer = await postWith(SUSPENDED_HOST, { body, headers });

      expect(answer.status).toBe(expectedStatus);
      expect(suspendedStore.heldSubmissions()).toEqual([]);
      expect(acmeStore.heldSubmissions()).toEqual([]);
      expect(sender.sent).toEqual([]);
      expect(hitsCounted()).toBe(0);
      expect(world.storesOpenedFor).toEqual([]);
      expect(error).not.toHaveBeenCalled();
      const lines = JSON.stringify(warn.mock.calls);
      expect(lines).not.toContain(SUSPENDED_HOST);
      expect(lines).not.toContain("unavailable");
    },
  );

  it.each([
    ["an unparseable body", "{not json"],
    ["an empty body", ""],
  ])(
    "is the 503 CONTACT_UNAVAILABLE of a suspended organization for %s, with nothing stored and no line",
    async (_label, body) => {
      serveRequestsFrom(SUSPENDED_HOST);

      const answer = await postWith(SUSPENDED_HOST, {
        body,
        headers: SAME_ORIGIN_JSON,
      });

      expect(answer.status).toBe(503);
      expect(await answer.json()).toMatchObject({
        code: "CONTACT_UNAVAILABLE",
      });
      expect(suspendedStore.heldSubmissions()).toEqual([]);
      expect(sender.sent).toEqual([]);
      expect(hitsCounted()).toBe(0);
      expect(world.storesOpenedFor).toEqual([]);
      expect(error).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    },
  );

  it("is the 503 of a suspended organization for a well-formed callback request that carries a foreign Origin header", async () => {
    serveRequestsFrom(SUSPENDED_HOST);

    const answer = await postWith(SUSPENDED_HOST, {
      body: callbackBodyOf({ clientRequestId: SUSPENDED_REQUEST_ID }),
      headers: { ...SAME_ORIGIN_JSON, origin: "https://evil.example" },
    });

    expect(answer.status).toBe(503);
    expect(suspendedStore.heldSubmissions()).toEqual([]);
    expect(sender.sent).toEqual([]);
    expect(hitsCounted()).toBe(0);
  });
});
