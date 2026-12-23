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
  DESIGN_ID,
} from "../../../lib/server/contact/submit-contact-harness";
import {
  ACME,
  ACME_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { settingsWithOwnAddress } from "../../../support/organization-own-settings";
import { seedSettings } from "../../../support/organization-settings-world";
import { serveRequestsFrom } from "../../../support/request-world";

/**
 * M18 W5 S10 (plan F-2, F-5.2): a contact request on the host of an organization is stored, retried and read back
 * through that organization's store alone. Lemnaria and Acme are two stores over one fake database, so a route or a
 * read that asked for the wrong organization's store would find or write the other's row. The two organizations never
 * share a request id here: the keys that `0052` makes per organization are planted apart (plan section 6).
 */
const LEMNARIA_REQUEST_ID = "req_lemnaria0000001";
const ACME_REQUEST_ID = "req_acme00000000001";
const LEMNARIA_REFERENCE = "LM-BBBBBBBB";
const ACME_REFERENCE = "LM-AAAAAAAA";
const REVISION = "1";

const world = vi.hoisted(() => ({
  storeOf: undefined as unknown as (organization: OrganizationId) => unknown,
  sender: undefined as unknown,
  askedFor: [] as OrganizationId[],
}));

vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: (organization: OrganizationId) => {
    world.askedFor.push(organization);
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
const { readSentReference } = await import(
  "@/lib/server/contact/sent-reference"
);

let lemnaria: FakeContactSubmissionStore;
let acme: FakeContactSubmissionStore;
let sender: ReturnType<typeof createFakeMailSender>;

beforeEach(() => {
  const tables = new FakeContactSubmissionTables();
  lemnaria = new FakeContactSubmissionStore(
    LEMNARIA_ORGANIZATION_ID,
    { proposeReference: () => LEMNARIA_REFERENCE },
    tables,
  );
  acme = new FakeContactSubmissionStore(
    ACME.id,
    { proposeReference: () => ACME_REFERENCE },
    tables,
  );
  sender = createFakeMailSender();
  // Acme's mail identity is its own row (D10): without it its settings cannot be read and the request is unavailable.
  seedSettings(ACME.id, settingsWithOwnAddress());
  world.storeOf = (organization) =>
    organization === ACME.id ? acme : lemnaria;
  world.sender = sender;
  world.askedFor = [];
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function post(body: string, host?: string): Promise<Response> {
  return POST(
    new NextRequest("https://lemnaria.test/api/contact-submissions", {
      method: "POST",
      body,
      headers: {
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
        ...(host === undefined ? {} : { host }),
      },
    }),
  );
}

async function jsonOf(answer: Response): Promise<Record<string, unknown>> {
  return (await answer.json()) as Record<string, unknown>;
}

describe("a contact request retried on Acme's host", () => {
  it("creates Acme's row once, answers the same reference the second time, and leaves Lemnaria's rows byte-identical", async () => {
    await post(callbackBodyOf({ clientRequestId: LEMNARIA_REQUEST_ID }));
    const lemnariaRowsBefore = lemnaria.heldSubmissions();
    world.askedFor = [];
    serveRequestsFrom(ACME_HOST);

    const first = await jsonOf(
      await post(
        callbackBodyOf({ clientRequestId: ACME_REQUEST_ID }),
        ACME_HOST,
      ),
    );
    const retry = await jsonOf(
      await post(
        callbackBodyOf({ clientRequestId: ACME_REQUEST_ID }),
        ACME_HOST,
      ),
    );

    expect(first).toEqual({ status: "sent", reference: ACME_REFERENCE });
    expect(retry).toEqual(first);
    expect(acme.heldSubmissions()).toHaveLength(1);
    expect(acme.heldSubmissions()[0]?.reference).toBe(ACME_REFERENCE);
    expect(lemnaria.heldSubmissions()).toStrictEqual(lemnariaRowsBefore);
    expect(new Set(world.askedFor)).toEqual(new Set([ACME.id]));
  });

  it("does not read a request id that only Lemnaria holds as already stored: a fresh id is a new row in Acme", async () => {
    await post(callbackBodyOf({ clientRequestId: LEMNARIA_REQUEST_ID }));
    serveRequestsFrom(ACME_HOST);

    const answer = await jsonOf(
      await post(
        callbackBodyOf({ clientRequestId: ACME_REQUEST_ID }),
        ACME_HOST,
      ),
    );

    expect(answer).toEqual({ status: "sent", reference: ACME_REFERENCE });
    expect(lemnaria.heldSubmissions().map((held) => held.reference)).toEqual([
      LEMNARIA_REFERENCE,
    ]);
    expect(acme.heldSubmissions().map((held) => held.reference)).toEqual([
      ACME_REFERENCE,
    ]);
  });
});

describe("the sent reference read for an organization", () => {
  const request = { designId: DESIGN_ID, revision: REVISION } as const;

  async function sendDesignOn(
    host: string | undefined,
    clientRequestId: string,
  ) {
    if (host !== undefined) serveRequestsFrom(host);
    const answer = await post(bodyOf({ clientRequestId }), host);
    expect(answer.status).toBe(200);
  }

  it("answers each organization its own reference for one design at one revision, and never the other's", async () => {
    await sendDesignOn(undefined, LEMNARIA_REQUEST_ID);
    await sendDesignOn(ACME_HOST, ACME_REQUEST_ID);

    await expect(readSentReference(ACME.id, request)).resolves.toEqual({
      kind: "sent",
      reference: ACME_REFERENCE,
    });
    await expect(
      readSentReference(LEMNARIA_ORGANIZATION_ID, request),
    ).resolves.toEqual({ kind: "sent", reference: LEMNARIA_REFERENCE });
  });

  it("answers none for Acme when only Lemnaria sent the design", async () => {
    await sendDesignOn(undefined, LEMNARIA_REQUEST_ID);

    await expect(readSentReference(ACME.id, request)).resolves.toEqual({
      kind: "none",
    });
    await expect(
      readSentReference(LEMNARIA_ORGANIZATION_ID, request),
    ).resolves.toEqual({ kind: "sent", reference: LEMNARIA_REFERENCE });
  });
});
