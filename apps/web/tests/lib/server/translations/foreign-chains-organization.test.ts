import { SAMPLE_PRICE_BOOK } from "@lemnaria/configurator-domain";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { readPublicOrigin } from "@/lib/server/public-origin";

import { serveRequestsFrom } from "../../../support/request-world";
import { SAMPLE_PRICE_ROOT } from "../../../support/sample-price-root";
import { LEMNARIA_READINESS_WORDING } from "../../../support/mail-ready-organizations";
import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../organization/directory-for-tests";

// M18 W6b S7 (D9): the callers of `loadEffectiveMessages` that are not the panel hand it an organization they were given,
// never one they find: the digest's is the job loop's, the account mail's was captured before `after()`, the contact
// notice's is the route's, the dashboard's names are the request's. `loadEffectiveMessages` is a recorder over the files'
// own Romanian, so each test reads only which organization the words were asked for.

const afterTasks = vi.hoisted(() => [] as (() => unknown)[]);
const messagesLoadedFor = vi.hoisted(() => [] as unknown[]);

vi.mock("@/lib/server/translations/effective-messages", async () => {
  const messages = (await import("@/messages/ro.json")).default;
  return {
    loadEffectiveMessages: (overlayOrganization: unknown) => {
      messagesLoadedFor.push(overlayOrganization);
      return Promise.resolve(messages);
    },
    loadMailMessages: (overlayOrganization: unknown) => {
      messagesLoadedFor.push(overlayOrganization);
      return Promise.resolve(messages);
    },
  };
});
vi.mock("next/server", async (original) => ({
  ...(await original<typeof import("next/server")>()),
  after: (task: () => unknown) => {
    afterTasks.push(task);
  },
}));
vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: () => ({}),
}));
vi.mock("@/lib/server/load-owned-design", () => ({ loadOwnedDesign: vi.fn() }));
vi.mock("@/lib/server/active-price-book", () => ({
  readActivePriceBook: () => Promise.resolve(SAMPLE_PRICE_ROOT),
}));

beforeEach(() => {
  afterTasks.length = 0;
  messagesLoadedFor.length = 0;
});

describe("the staff change digest's copy", () => {
  it("is loaded for the organization it is given, whatever host the process was last asked for", async () => {
    serveRequestsFrom(BETA_HOST);
    const { staffChangeDigestCopy } = await import(
      "@/lib/server/mail/staff-change-digest"
    );
    const { loadEffectiveMessages } = await import(
      "@/lib/server/translations/effective-messages"
    );

    await staffChangeDigestCopy(ACME.id, "ro", loadEffectiveMessages);

    expect(messagesLoadedFor).toEqual([ACME.id]);
  });
});

describe("the account mail", () => {
  const ORIGIN_OUTCOME = readPublicOrigin({
    LEMNARIA_PUBLIC_ORIGIN: "https://lemnaria.example",
  });
  if (ORIGIN_OUTCOME.status !== "configured") throw new Error("origin refused");

  it("is written in the organization captured before after(), though the request's host names another by the time it runs", async () => {
    const { queueAccountMail } = await import(
      "@/lib/server/account/queue-account-mail"
    );
    const send = vi.fn(() => Promise.resolve({ ok: true as const }));
    serveRequestsFrom(ACME_HOST);
    queueAccountMail(
      {
        sender: { audience: "customer", send } as never,
        origin: ORIGIN_OUTCOME.origin,
        organization: ACME.id,
        ...LEMNARIA_READINESS_WORDING,
      },
      { kind: "password-changed", recipient: "ana@example.test", locale: "ro" },
    );
    serveRequestsFrom(BETA_HOST);

    for (const task of afterTasks.splice(0)) await task();

    expect(send).toHaveBeenCalledOnce();
    expect(messagesLoadedFor).toEqual([ACME.id]);
  });
});

describe("the shop's lead notice", () => {
  it("is written in the words of the organization the route serves", async () => {
    serveRequestsFrom(BETA_HOST);
    const { makeContactProductionPorts } = await import(
      "@/lib/server/contact/contact-production-ports"
    );

    await makeContactProductionPorts(new Headers());

    expect(messagesLoadedFor).toEqual([BETA.id]);
  });
});

describe("the price dashboard's name sources", () => {
  it("name the cabinets in the words of the organization they are given", async () => {
    const { romanianCabinetNamesOf } = await import(
      "@/price-dashboard/romanian-cabinet-names"
    );

    await romanianCabinetNamesOf(ACME.id, SAMPLE_PRICE_BOOK);

    expect(messagesLoadedFor).toEqual([ACME.id]);
  });
});
