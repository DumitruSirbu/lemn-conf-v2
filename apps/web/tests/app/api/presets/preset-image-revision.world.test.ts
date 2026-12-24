import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET as readImage } from "@/app/api/presets/[id]/image/route";
import { GET as readListing } from "@/app/api/presets/route";

import {
  endPresetWorld,
  imageParams,
  imageRequest,
  listRequest,
  presetWorld,
  seedPublishedPreset,
  startPresetWorld,
} from "../../../support/preset-exemption-world";

/**
 * A listing and the image it names describe the same content within one 60-second cache, so an update
 * changes the image's address: the listing carries `?v={content_revision}`, and the address it carried before is no
 * longer the one it offers. The database is the persistence package's fake; the routes are the real ones.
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

async function listedImageUrl(): Promise<string> {
  const answer = await readListing(listRequest({}));
  expect(answer.status).toBe(200);
  const { presets } = (await answer.json()) as {
    presets: { id: string; imageUrl: string }[];
  };
  const listed = presets.find((preset) => preset.id === presetId);
  expect(listed, "the seeded preset is listed").toBeDefined();
  return listed?.imageUrl ?? "";
}

async function bytesServedAt(imageUrl: string): Promise<Uint8Array> {
  const asked = imageRequest({}, presetId);
  const request = new NextRequest(new URL(imageUrl, asked.url), {
    headers: asked.headers,
  });
  expect(request.nextUrl.pathname).toBe(`/api/presets/${presetId}/image`);
  expect(request.nextUrl.search).toBe(new URL(imageUrl, asked.url).search);
  const answer = await readImage(request, imageParams(presetId));
  expect(answer.status).toBe(200);
  return new Uint8Array(await answer.arrayBuffer());
}

describe("the image address a listing carries", () => {
  it("names the preset's content revision, 1 for a preset never updated", async () => {
    expect(await listedImageUrl()).toBe(`/api/presets/${presetId}/image?v=1`);
  });

  it("changes after an update, and serves the new bytes", async () => {
    const before = await listedImageUrl();
    const [held] = presetWorld.presets.heldPresets();
    expect(held?.thumbnail).not.toEqual(EDITED_IMAGE);

    presetWorld.presets.reviseContent(presetId, {
      thumbnail: EDITED_IMAGE,
      thumbnailType: "image/png",
    });
    const after = await listedImageUrl();

    expect(after).not.toBe(before);
    expect(after).toBe(`/api/presets/${presetId}/image?v=2`);
    expect(await bytesServedAt(after)).toEqual(EDITED_IMAGE);
  });

  it("moves with every update, not once", async () => {
    const image = {
      thumbnail: EDITED_IMAGE,
      thumbnailType: "image/png",
    } as const;

    presetWorld.presets.reviseContent(presetId, image);
    presetWorld.presets.reviseContent(presetId, image);

    expect(await listedImageUrl()).toBe(`/api/presets/${presetId}/image?v=3`);
  });
});
