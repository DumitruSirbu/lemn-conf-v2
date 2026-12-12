import type { OrganizationDirectory } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";

import { GET as getPresetImage } from "../../../../src/app/api/presets/[id]/image/route";
import { GET as listPresets } from "../../../../src/app/api/presets/route";
import { useOrganizationDirectory } from "../../../support/request-world";

/** The presets' reads, whose limiter fails open, still need an organization to count in: a request whose organization
 *  cannot be told is the route's own `503` and never the platform's `500`. */
const PRESET_ID = "A".repeat(21);
const SERVICE_UNAVAILABLE = 503;

const downDirectory: OrganizationDirectory = {
  resolveHost: () => Promise.reject(new Error("the directory is down")),
  listOrganizations: () => Promise.reject(new Error("not asked")),
};

beforeEach(() => {
  useOrganizationDirectory(downDirectory);
});

describe("a preset read whose request's organization cannot be told", () => {
  it("answers the listing's own 503, with no presets", async () => {
    const answer = await listPresets(
      new NextRequest("https://lemnaria.test/api/presets"),
    );

    expect(answer.status).toBe(SERVICE_UNAVAILABLE);
    expect(await answer.json()).toMatchObject({ presets: [] });
  });

  it("answers 503 for an image, not the 404 a missing preset gets", async () => {
    const answer = await getPresetImage(
      new NextRequest(`https://lemnaria.test/api/presets/${PRESET_ID}/image`),
      { params: Promise.resolve({ id: PRESET_ID }) },
    );

    expect(answer.status).toBe(SERVICE_UNAVAILABLE);
  });
});
