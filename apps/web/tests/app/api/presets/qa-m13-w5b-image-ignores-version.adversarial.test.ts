import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as readImage } from "@/app/api/presets/[id]/image/route";

import {
  endPresetWorld,
  imageParams,
  imageRequest,
  presetWorld,
  seedPublishedPreset,
  startPresetWorld,
} from "../../../support/preset-exemption-world";

/**
 * M13 W5b, adversarial: the image route did not change, and `?v=` is for the cache's key only. Whatever value it
 * carries, and however stale, the route serves the preset's current bytes with the headers it serves without one; an
 * address that does not name a servable preset answers the one `404` it always did. A regression guard on the route.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoriesModule(),
  ),
);
vi.mock("@/lib/server/preset/preset-repository-instance", () =>
  import("../../../support/preset-exemption-world").then((world) =>
    world.presetRepositoryInstanceModule(),
  ),
);

const EDITED_IMAGE = Uint8Array.of(8, 6, 7, 5, 3, 0, 9);

let presetId: string;

beforeEach(async () => {
  startPresetWorld();
  presetId = await seedPublishedPreset();
});

afterEach(endPresetWorld);

function withQuery(query: string): NextRequest {
  const asked = imageRequest({}, presetId);
  return new NextRequest(`${asked.url}${query}`, { headers: asked.headers });
}

interface Answered {
  readonly status: number;
  readonly headers: readonly (readonly [string, string])[];
  readonly body: Uint8Array;
}

async function answeredTo(request: NextRequest): Promise<Answered> {
  const answer = await readImage(request, imageParams(presetId));
  return {
    status: answer.status,
    headers: [...answer.headers.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    ),
    body: new Uint8Array(await answer.arrayBuffer()),
  };
}

function reviseTwice(): void {
  const image = {
    thumbnail: EDITED_IMAGE,
    thumbnailType: "image/png",
  } as const;
  presetWorld.presets.reviseContent(presetId, image);
  presetWorld.presets.reviseContent(presetId, image);
}

describe("the image route and the ?v= it ignores", () => {
  it("serves the current bytes at the address of an earlier revision, after two updates", async () => {
    reviseTwice();

    const old = await answeredTo(withQuery("?v=1"));

    expect(old.status).toBe(200);
    expect(old.body).toEqual(EDITED_IMAGE);
  });

  it.each([
    ["a revision that never existed", "?v=999999"],
    ["text", "?v=garbage"],
    ["a negative number", "?v=-1"],
    ["an empty value", "?v="],
    ["a repeated parameter", "?v=1&v=2"],
    ["an unrelated parameter", "?utm=1&x=%00"],
    ["a very long value", `?v=${"9".repeat(4096)}`],
  ])(
    "answers %s exactly as it answers no query: the same status, the full header set and the same bytes",
    async (_name, query) => {
      reviseTwice();
      const bare = await answeredTo(withQuery(""));

      const withVersion = await answeredTo(withQuery(query));

      expect(withVersion).toEqual(bare);
      expect(withVersion.status).toBe(200);
      expect(Object.fromEntries(withVersion.headers)["cache-control"]).toBe(
        "public, max-age=60",
      );
    },
  );

  it("answers a hidden preset at any ?v= with the 404 it gives without one, byte for byte", async () => {
    presetWorld.presets.hide(presetId);
    const bare = await answeredTo(withQuery(""));

    const answers = await Promise.all(
      ["?v=1", "?v=2", "?v=garbage"].map((query) =>
        answeredTo(withQuery(query)),
      ),
    );

    expect(bare.status).toBe(404);
    for (const answer of answers) expect(answer).toEqual(bare);
    expect(Object.fromEntries(bare.headers)["cache-control"]).toBe("no-store");
  });

  it("answers an id that no preset holds, at any ?v=, with the same 404 as a hidden one", async () => {
    presetWorld.presets.hide(presetId);
    const hidden = await answeredTo(withQuery("?v=1"));
    const unknownId = "Z".repeat(21);
    const asked = imageRequest({}, unknownId);

    const answer = await readImage(
      new NextRequest(`${asked.url}?v=1`, { headers: asked.headers }),
      imageParams(unknownId),
    );

    expect(answer.status).toBe(hidden.status);
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(hidden.body);
    expect(
      [...answer.headers.entries()].sort(([a], [b]) => a.localeCompare(b)),
    ).toEqual(hidden.headers);
  });
});
