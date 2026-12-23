import { FakeOrganizationDirectory } from "@lemnaria/persistence";
import type { FakeOrganization, OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  EXPORT_FALLBACK_FILE_NAME,
  sendExportRequest,
} from "@/account/send-account-request";

import {
  ACME,
  ACME_HOST,
  LEMNARIA,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
  seedSession,
  seedVerifiedAccount,
  type SeededSession,
} from "../../../support/account-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountKitchenStoreModule(),
  ),
);

const { POST } = await import("@/app/api/account/export/route");

/**
 * The account-data download's name (M23 W2 D12): Lemnaria's is the one it always had, another organization's begins with
 * its slug, no slug the table does not hold reaches a header, and the browser takes exactly the name the server gives.
 */

const OTHER_HOST = "other.example";
const LONGEST_SLUG = `a${"b".repeat(61)}c`;

let session: SeededSession;

beforeEach(async () => {
  freshAccountWorld();
  captureConsole();
  session = await seedSession(
    await seedVerifiedAccount({ email: "client@example.test", locale: "ro" }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function download() {
  return POST(
    accountRequest("/api/account/export", {
      method: "POST",
      json: {},
      cookie: session.cookie,
    }),
  );
}

function organizationWithSlug(slug: string): FakeOrganization {
  return { ...ACME, id: 6 as OrganizationId, slug };
}

function serveOrganizationWithSlug(slug: string): void {
  const other = organizationWithSlug(slug);
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [LEMNARIA, other],
      domains: [{ host: OTHER_HOST, organizationId: other.id }],
    }),
  );
  serveRequestsFrom(OTHER_HOST);
}

function dispositionOf(answer: Response): string | null {
  return answer.headers.get("content-disposition");
}

describe("the name the download carries", () => {
  it("is the one Lemnaria's has always had", async () => {
    useOrganizationDirectory(directoryWithFallback());

    const answer = await download();

    expect(dispositionOf(answer)).toBe(
      'attachment; filename="lemnaria-account-data.json"',
    );
  });

  it("begins with the slug of another organization", async () => {
    useOrganizationDirectory(directoryWithFallback());
    serveRequestsFrom(ACME_HOST);

    const answer = await download();

    expect(dispositionOf(answer)).toBe(
      'attachment; filename="acme-account-data.json"',
    );
  });

  it.each([
    ["a quote and a line break", 'a"b\r\nSet-Cookie: x=1'],
    ["a quote that ends the name early", 'a"; filename="x'],
    ["a path", "../etc"],
    ["capitals", "ACME"],
    ["a space", "two words"],
    ["a non-ASCII letter", "bücher"],
    ["nothing", ""],
    ["more than a DNS label holds", "a".repeat(64)],
  ])(
    "leaves out a slug of %s, and still names the file",
    async (_name, slug) => {
      serveOrganizationWithSlug(slug);

      const answer = await download();

      expect(answer.status).toBe(200);
      expect(dispositionOf(answer)).toBe(
        'attachment; filename="account-data.json"',
      );
    },
  );
});

describe("the browser and the server agree on the name", () => {
  it.each([
    ["Lemnaria's", undefined, "lemnaria-account-data.json"],
    ["a one-letter slug's", "a", "a-account-data.json"],
    ["a hyphenated slug's", "my-shop-2", "my-shop-2-account-data.json"],
    ["the longest slug's", LONGEST_SLUG, `${LONGEST_SLUG}-account-data.json`],
    ["a slug that is left out", "NOT A SLUG", EXPORT_FALLBACK_FILE_NAME],
  ])("takes %s as the server gave it", async (_name, slug, expected) => {
    if (slug === undefined) useOrganizationDirectory(directoryWithFallback());
    else serveOrganizationWithSlug(slug);
    const answer = await download();

    const received = await sendExportRequest(() => Promise.resolve(answer));

    expect(received).toMatchObject({ kind: "file", fileName: expected });
  });

  it("falls back to a name no organization's is", () => {
    expect(EXPORT_FALLBACK_FILE_NAME).toBe("account-data.json");
  });
});
