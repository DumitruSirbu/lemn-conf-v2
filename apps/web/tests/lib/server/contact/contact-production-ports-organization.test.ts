import { SAMPLE_PRICE_BOOK } from "@lemnaria/configurator-domain";
import type { DesignId } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../organization/directory-for-tests";
import {
  aDesign,
  aDesignId,
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
} from "../../../support/account-world";
import { serveRequestsFrom } from "../../../support/request-world";
import { SAMPLE_PRICE_ROOT } from "../../../support/sample-price-root";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountStoreModule(),
  ),
);
vi.mock("@/lib/server/contact/sent-mark-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSentMarkStoreModule(),
  ),
);
vi.mock("@/lib/server/contact/judge-contact-request", () => ({
  makeContactJudge: () => ({ everyRequest: () => Promise.resolve(undefined) }),
}));
vi.mock("@/lib/server/active-price-book", () => ({
  readActivePriceBook: () =>
    Promise.resolve({ ...SAMPLE_PRICE_ROOT, book: { ...SAMPLE_PRICE_BOOK } }),
}));
vi.mock("@/lib/server/contact/contact-submission-store-instance", () => ({
  getContactSubmissionStore: () => ({}),
}));
vi.mock("@/lib/server/repository", () => ({
  getSentKitchenViewRepository: () => ({}),
}));

const { makeContactProductionPorts } = await import(
  "@/lib/server/contact/contact-production-ports"
);

/**
 * M18 W4b-11 (h), the contact ports' profile fill and sent mark: both reach their store through the organization of the
 * request's host, asked when the port is used. B's account id and B's draft kitchen, handed to the ports of a request
 * that arrived on A's host, fill and mark nothing, and B's rows stay as they were. The same call on B's host is the
 * positive control.
 */
const FILL = {
  name: "Ana Pop",
  address: "Chisinau",
  phone: { entered: "+373 69 000 000", normalForm: "+37369000000" },
} as const;

let world: OrganizationAwareAccountWorld;
let accountIdOfB: string;
let kitchenOfB: DesignId;

beforeEach(async () => {
  world = freshOrganizationAwareAccountWorld([ACME.id, BETA.id]);
  accountIdOfB = (
    await seedSignedInAccountOf(BETA.id, "client-of-b@example.test")
  ).accountId;
  kitchenOfB = aDesignId();
  world.storesOf(BETA.id).kitchens.seed({
    id: kitchenOfB,
    accountId: accountIdOfB,
    design: aDesign("kitchen of b"),
  });
  world.asked.accounts.length = 0;
  world.asked.sentMarks.length = 0;
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function portsOnHost(host: string) {
  serveRequestsFrom(host);
  return makeContactProductionPorts(new Headers({ host }));
}

function profileOfB() {
  return world.storesOf(BETA.id).accounts.heldAccounts();
}

describe("the profile fill port", () => {
  it("fills B's blanks on B's host, which is the control", async () => {
    const ports = await portsOnHost(BETA_HOST);

    const outcome = await ports.profiles.fillProfileBlanks({
      accountId: accountIdOfB,
      fill: FILL,
    });

    expect(outcome.kind).toBe("filled");
    expect(world.asked.accounts).toEqual([BETA.id]);
  });

  it("fills nothing of B's when the request arrived on A's host, and leaves B's rows as they were", async () => {
    const ports = await portsOnHost(ACME_HOST);
    const before = JSON.stringify(profileOfB());

    const outcome = await ports.profiles.fillProfileBlanks({
      accountId: accountIdOfB,
      fill: FILL,
    });

    expect(outcome.kind).toBe("nothing-to-fill");
    expect(JSON.stringify(profileOfB())).toBe(before);
    expect(world.asked.accounts).toEqual([ACME.id]);
  });
});

describe("the sent mark port", () => {
  it("marks B's draft kitchen sent on B's host, which is the control", async () => {
    const ports = await portsOnHost(BETA_HOST);

    await ports.sentMarks.markSent(kitchenOfB);

    expect(
      world.storesOf(BETA.id).kitchens.held(kitchenOfB)?.sentAt,
    ).toBeInstanceOf(Date);
    expect(world.asked.sentMarks).toEqual([BETA.id]);
  });

  it("marks nothing of B's when the request arrived on A's host", async () => {
    const ports = await portsOnHost(ACME_HOST);

    await ports.sentMarks.markSent(kitchenOfB);

    expect(
      world.storesOf(BETA.id).kitchens.held(kitchenOfB)?.sentAt,
    ).toBeUndefined();
    expect(world.asked.sentMarks).toEqual([ACME.id]);
  });
});
