import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchPresetListing } from "@/room/preset-listing";

/**
 * Step 1 rebuilds each item from what it can check, and builds the image address from the id (a server's
 * address is never followed). The one thing it takes from the item's own `imageUrl` is a revision, and only from an
 * address that is exactly the server's versioned one for this very preset, so an edited preset's picture is a new
 * address in the browser as well and a cached listing cannot show the old picture beside the new content.
 */
const A_PRESET_ID = "P00000000000000000001";
const ANOTHER_PRESET_ID = "Q00000000000000000002";

afterEach(() => {
  vi.unstubAllGlobals();
});

function serverAnswering(imageUrl: unknown): void {
  const item = {
    id: A_PRESET_ID,
    typedName: "Kitchen in L",
    design: { ...KITCHEN_L_DESIGN, presetId: null },
    ...(imageUrl === undefined ? {} : { imageUrl }),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ presets: [item] }), { status: 200 }),
      ),
    ),
  );
}

async function imageUrlsListed(): Promise<readonly string[]> {
  const listing = await fetchPresetListing({
    room: KITCHEN_L_DESIGN.room,
    signal: new AbortController().signal,
  });
  expect(listing.kind).toBe("listed");
  return listing.kind === "listed"
    ? listing.presets.map((preset) => preset.imageUrl)
    : [];
}

describe("the image address Step 1 builds for a listed preset", () => {
  it("keeps the revision the server's address names", async () => {
    serverAnswering(`/api/presets/${A_PRESET_ID}/image?v=4`);

    expect(await imageUrlsListed()).toEqual([
      `/api/presets/${A_PRESET_ID}/image?v=4`,
    ]);
  });

  it.each([
    ["another preset's address", `/api/presets/${ANOTHER_PRESET_ID}/image?v=3`],
    [
      "another origin",
      `https://example.test/api/presets/${A_PRESET_ID}/image?v=3`,
    ],
  ])(
    "builds the unversioned address from the id for %s",
    async (_name, imageUrl) => {
      serverAnswering(imageUrl);

      expect(await imageUrlsListed()).toEqual([
        `/api/presets/${A_PRESET_ID}/image`,
      ]);
    },
  );
});
