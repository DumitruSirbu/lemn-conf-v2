import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as readImage } from "@/app/api/presets/[id]/image/route";
import { GET as readListing } from "@/app/api/presets/route";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import {
  endPresetWorld,
  imageParams,
  imageRequest,
  listRequest,
  presetRepositoryOf,
  seedPublishedPreset,
  seededRoomQuery,
  startPresetWorld,
} from "../../../support/preset-exemption-world";
import { setRequestHeaders } from "../../../support/request-world";

/**
 * M18 W6b-14, adversarially: the organization of a public preset answer is a function of the `Host` alone. Every other
 * place a request can name one (a query parameter, a forwarding header, a cookie) is added in turn on Acme's host and must
 * move nothing; an answer that is not a found listing or a found image is never kept; a host nobody mapped never reads
 * a mapped organization's rows.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/preset/preset-repository-instance", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoryInstanceModule(),
  ),
);

const A = ACME.id;
const B = BETA.id;
const ONE_MINUTE = "public, max-age=60";

const NAMES_BETA: readonly (readonly [string, Record<string, string>])[] = [
  ["x-forwarded-host", { "x-forwarded-host": BETA_HOST }],
  ["x-lemnaria-organization", { "x-lemnaria-organization": String(B) }],
  ["x-organization-id", { "x-organization-id": String(B) }],
  ["x-original-host", { "x-original-host": BETA_HOST }],
  ["x-host", { "x-host": BETA_HOST }],
  ["x-forwarded-server", { "x-forwarded-server": BETA_HOST }],
  ["forwarded", { forwarded: `host=${BETA_HOST};proto=https` }],
  [
    "x-forwarded-host and forwarded",
    {
      "x-forwarded-host": BETA_HOST,
      forwarded: `host=${BETA_HOST}`,
    },
  ],
  ["a cookie", { cookie: `organization=${String(B)}; org=${String(B)}` }],
  ["x-vercel-deployment-url", { "x-vercel-deployment-url": BETA_HOST }],
];

const QUERY_NAMING_BETA = [
  `organization=${String(B)}`,
  `organizationId=${String(B)}`,
  `organization_id=${String(B)}`,
  `org=${String(B)}`,
  `host=${BETA_HOST}`,
  `tenant=${String(B)}`,
];

let acmePresetId: string;
let betaPresetId: string;
let lemnariaPresetId: string;

beforeEach(async () => {
  startPresetWorld();
  vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  acmePresetId = await seedPublishedPreset(undefined, A);
  betaPresetId = await seedPublishedPreset(undefined, B);
  lemnariaPresetId = await seedPublishedPreset(
    undefined,
    LEMNARIA_ORGANIZATION_ID,
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  endPresetWorld();
});

async function listOn(
  host: string,
  extra: Record<string, string> = {},
  query = seededRoomQuery(),
): Promise<{ status: number; text: string; cache: string | null }> {
  setRequestHeaders({ host, ...extra });
  const response = await readListing(listRequest({ headers: extra }, query));
  return {
    status: response.status,
    text: await response.text(),
    cache: response.headers.get("cache-control"),
  };
}

async function imageOn(
  host: string,
  id: string,
  extra: Record<string, string> = {},
): Promise<Response> {
  setRequestHeaders({ host, ...extra });
  return readImage(imageRequest({ headers: extra }, id), imageParams(id));
}

describe("a request that names another organization somewhere other than its Host", () => {
  it.each(NAMES_BETA)(
    "lists Acme's presets byte for byte as without it, and answers Beta's image as unknown, with %s on Acme's host",
    async (_name, extra) => {
      const plain = await listOn(ACME_HOST);
      expect(plain.text).toContain(acmePresetId);
      expect(plain.text).not.toContain(betaPresetId);

      const withExtra = await listOn(ACME_HOST, extra);
      const betaImage = await imageOn(ACME_HOST, betaPresetId, extra);
      const unknownImage = await imageOn(ACME_HOST, "Z".repeat(21));
      const acmeImage = await imageOn(ACME_HOST, acmePresetId, extra);

      expect(withExtra).toEqual(plain);
      expect(betaImage.status).toBe(404);
      expect(await betaImage.text()).toBe(await unknownImage.text());
      expect(betaImage.headers.get("cache-control")).toBe("no-store");
      expect(acmeImage.status).toBe(200);
    },
  );

  it.each(QUERY_NAMING_BETA)(
    "never lists Beta's preset on Acme's host with ?%s added to the room query",
    async (extraQuery) => {
      const plain = await listOn(ACME_HOST);

      const named = await listOn(
        ACME_HOST,
        {},
        `${seededRoomQuery()}&${extraQuery}`,
      );

      expect(named.text).not.toContain(betaPresetId);
      expect(named.text).not.toContain(lemnariaPresetId);
      if (named.status === 200) expect(named.text).toBe(plain.text);
    },
  );
});

describe("the same routes on hosts that are not Acme's", () => {
  it.each([
    ["Beta's host", BETA_HOST],
    ["a host nobody mapped", "unmapped.example"],
  ])("never lists or serves an Acme row on %s", async (_name, host) => {
    const listed = await listOn(host);
    const image = await imageOn(host, acmePresetId);

    expect(listed.text).not.toContain(acmePresetId);
    expect(image.status).toBe(404);
    expect(image.headers.get("cache-control")).toBe("no-store");
  });

  it("serves a host with different letters or a port as one organization's rows or none, never another's", async () => {
    for (const host of [
      ACME_HOST.toUpperCase(),
      `${ACME_HOST}:443`,
      `${ACME_HOST}.`,
    ]) {
      const listed = await listOn(host);

      expect(listed.text, host).not.toContain(betaPresetId);
    }
  });
});

describe("what is not a found listing or a found image is never kept", () => {
  it("sends no-store, and nothing public, on a malformed query, a store that fails and an unknown image", async () => {
    const malformed = await listOn(ACME_HOST, {}, "shape=nonsense");
    const unknownImage = await imageOn(ACME_HOST, "Z".repeat(21));
    const malformedImage = await imageOn(ACME_HOST, "not-an-id");
    const failing = vi
      .spyOn(presetRepositoryOf(A), "listPublishedNear")
      .mockRejectedValue(new Error("postgres://user:secret@db"));
    const unavailable = await listOn(ACME_HOST);
    failing.mockRestore();

    expect(malformed.status).toBe(400);
    expect(malformed.cache).toBe("no-store");
    expect(unavailable.status).toBe(503);
    expect(unavailable.cache).toBe("no-store");
    expect(unavailable.text).not.toContain("secret");
    for (const image of [unknownImage, malformedImage]) {
      expect(image.status).toBe(404);
      expect(image.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("keeps a found listing for one minute exactly, whichever organization it is", async () => {
    for (const host of [ACME_HOST, BETA_HOST]) {
      expect((await listOn(host)).cache, host).toBe(ONE_MINUTE);
    }
  });
});
