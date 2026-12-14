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
  seedPublishedPreset,
  startPresetWorld,
  type ReadSent,
} from "../../../support/preset-exemption-world";
import { setRequestHeaders } from "../../../support/request-world";

/**
 * W6b-14 (D7): the public listing and image are kept for a minute by whatever sits in front, and carry no `Vary`. That is
 * safe only while the organization of an answer is a function of the `Host` alone, so each host's answer holds its own
 * organization's presets, and no other header moves it. The routes are the real ones over the persistence package's
 * fakes, one database shared by every organization; `TRUSTED_HOST_SOURCE=host`, with Acme and Beta mapped.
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
const WELL_FORMED_UNKNOWN_ID = "A".repeat(21);
const ONE_MINUTE = "public, max-age=60";

let acmePresetId: string;
let betaPresetId: string;
let lemnariaPresetId: string;

beforeEach(async () => {
  startPresetWorld();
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

async function listedIdsOn(
  host: string,
  sent: ReadSent = {},
): Promise<{ response: Response; ids: string[]; text: string }> {
  setRequestHeaders({ host });
  const response = await readListing(listRequest(sent));
  const text = await response.clone().text();
  const { presets } = JSON.parse(text) as { presets: { id: string }[] };
  return { response, ids: presets.map((preset) => preset.id), text };
}

async function textOfListingWithExtraHeaders(
  host: string,
  extra: Record<string, string>,
): Promise<string> {
  setRequestHeaders({ host, ...extra });
  const response = await readListing(listRequest({ headers: extra }));
  return response.text();
}

async function imageOn(host: string, id: string): Promise<Response> {
  setRequestHeaders({ host });
  return readImage(imageRequest({}, id), imageParams(id));
}

function allHeaders(response: Response): [string, string][] {
  return [...response.headers.entries()].sort(([a], [b]) => a.localeCompare(b));
}

describe("GET /api/presets, kept for a minute and sent with no Vary", () => {
  beforeEach(() => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  });

  it("lists Acme's presets alone on Acme's host and Beta's alone on Beta's", async () => {
    const onAcme = await listedIdsOn(ACME_HOST);
    const onBeta = await listedIdsOn(BETA_HOST);

    expect(onAcme.ids).toEqual([acmePresetId]);
    expect(onBeta.ids).toEqual([betaPresetId]);
  });

  it("carries exactly the minute on a found listing, and no Vary, s-maxage or CDN-Cache-Control", async () => {
    for (const host of [ACME_HOST, BETA_HOST]) {
      const { response } = await listedIdsOn(host);

      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe(ONE_MINUTE);
      expect(response.headers.get("vary")).toBeNull();
      expect(response.headers.get("cdn-cache-control")).toBeNull();
      expect(response.headers.get("cache-control")).not.toContain("s-maxage");
    }
  });

  it.each([
    ["an x-forwarded-host naming Beta", { "x-forwarded-host": BETA_HOST }],
    [
      "an x-lemnaria-organization naming Beta's id",
      { "x-lemnaria-organization": String(B) },
    ],
  ])(
    "answers Acme's host byte for byte as it does with %s added",
    async (_name, extra) => {
      const plain = await listedIdsOn(ACME_HOST);

      const withExtra = await textOfListingWithExtraHeaders(ACME_HOST, extra);

      expect(plain.ids).toEqual([acmePresetId]);
      expect(withExtra).toBe(plain.text);
    },
  );
});

describe("GET /api/presets/{id}/image, kept for a minute", () => {
  beforeEach(() => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", "host");
  });

  it("answers Acme's published id on Acme's host with the image and the minute", async () => {
    const answer = await imageOn(ACME_HOST, acmePresetId);

    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe(ONE_MINUTE);
    expect(answer.headers.get("vary")).toBeNull();
  });

  it("answers Acme's id on Beta's host as it answers an id nobody holds: the same status, body and headers, never kept", async () => {
    const unknown = await imageOn(BETA_HOST, WELL_FORMED_UNKNOWN_ID);
    const acmesOnBeta = await imageOn(BETA_HOST, acmePresetId);

    expect(unknown.status).toBe(404);
    expect(acmesOnBeta.status).toBe(unknown.status);
    expect(await acmesOnBeta.text()).toBe(await unknown.text());
    expect(allHeaders(acmesOnBeta)).toEqual(allHeaders(unknown));
    expect(acmesOnBeta.headers.get("cache-control")).toBe("no-store");
  });
});

describe("the same routes with no host source", () => {
  beforeEach(() => {
    vi.stubEnv("TRUSTED_HOST_SOURCE", undefined);
  });

  it("lists the fallback's presets on both hosts, which is today's behaviour", async () => {
    const onAcme = await listedIdsOn(ACME_HOST);
    const onBeta = await listedIdsOn(BETA_HOST);

    expect(onAcme.ids).toEqual([lemnariaPresetId]);
    expect(onBeta.ids).toEqual([lemnariaPresetId]);
  });
});
