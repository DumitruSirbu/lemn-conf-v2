import {
  FakeOrganizationDirectory,
  type FakeOrganization,
  type OrganizationId,
} from "@lemnaria/persistence";
import { createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import roMessages from "../../src/messages/ro.json";
import { LEMNARIA } from "../lib/server/organization/directory-for-tests";
import { freshOrganizationAwareAccountWorld } from "../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../support/request-world";

/**
 * The same 404 as `qa-m20-w1-kind-gate.adversarial.test.ts` held against the REAL `next/navigation`: the signal
 * the kind check throws inside `try` must come out of the gate with the framework's own not-found digest, which is what
 * makes it a 404 and not the "unavailable" notice. Only the cookie jar and the translations are replaced.
 */

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const CONSUMER = {
  id: 6 as OrganizationId,
  slug: "platform",
  kind: "consumer",
  displayName: "platform",
  status: "active",
  isFallbackForUnmappedHosts: false,
} satisfies FakeOrganization;
const CONSUMER_HOST = "platform.example";

vi.mock("next/server", () => ({ connection: () => Promise.resolve() }));
vi.mock("next/headers", () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock("next-intl/server", () => ({
  getTranslations: ({ locale }: { locale: "ro" }) =>
    Promise.resolve(createTranslator({ locale, messages: roMessages })),
}));
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);

const { readStaffPage } = await import("@/lib/server/staff/staff-page");
const { default: CabinetsPage } = await import(
  "../../src/app/[locale]/staff/catalog/cabinets/page"
);
const { default: AccessoryPage } = await import(
  "../../src/app/[locale]/staff/catalog/accessories/[accessoryId]/page"
);

let sessionReads: OrganizationId[];

beforeEach(() => {
  sessionReads = freshOrganizationAwareAccountWorld([LEMNARIA.id, CONSUMER.id])
    .asked.sessions;
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [LEMNARIA, CONSUMER],
      domains: [{ host: CONSUMER_HOST, organizationId: CONSUMER.id }],
    }),
  );
  serveRequestsFrom(CONSUMER_HOST);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the consumer organization's price catalog, through the real framework signals", () => {
  const NOT_FOUND = expect.objectContaining({
    digest: NOT_FOUND_DIGEST,
  }) as unknown;

  it("rejects the gate of a price page with the framework's 404", async () => {
    const failure: unknown = await readStaffPage({
      locale: "ro",
      page: "cabinets",
    }).catch((thrown: unknown) => thrown);

    expect(failure).toEqual(NOT_FOUND);
    expect(sessionReads).toEqual([]);
  });

  it.each([
    [
      "a list page",
      () => CabinetsPage({ params: Promise.resolve({ locale: "ro" }) }),
    ],
    [
      "a detail page",
      () =>
        AccessoryPage({
          params: Promise.resolve({ locale: "ro", accessoryId: "anything" }),
        }),
    ],
  ])(
    "rejects %s with the framework's 404, and not with a notice",
    async (_label, render) => {
      const failure: unknown = await render().then(
        (screen: unknown) => ({ rendered: screen }),
        (thrown: unknown) => thrown,
      );

      expect(failure).toEqual(NOT_FOUND);
      expect(sessionReads).toEqual([]);
    },
  );
});
