import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { proxy } from "../src/proxy";
import {
  cspResponseHeaderName,
  PRESET_IMAGE_CONTENT_SECURITY_POLICY,
} from "../src/lib/security-headers";

// M13 P-18: the staff image path gets the closed image policy the public one has, and no neighbouring path does.

const PRESET_ID = "abcdefghijklmnopqrstu";

function policyOf(path: string): string | null {
  const answer = proxy(new NextRequest(new URL(path, "https://lemnaria.test")));
  if (answer instanceof Promise) {
    throw new Error("the interceptor made a request here wait for a promise");
  }
  return answer.headers.get(cspResponseHeaderName("enforce"));
}

describe("the closed image policy", () => {
  it.each([
    ["the public image", `/api/presets/${PRESET_ID}/image`],
    ["the staff image", `/api/staff/presets/${PRESET_ID}/image`],
  ])("is enforced on %s", (_label, path) => {
    expect(policyOf(path)).toBe(PRESET_IMAGE_CONTENT_SECURITY_POLICY);
  });

  it.each([
    ["the staff list", "/api/staff/presets"],
    ["the staff list with a slash", "/api/staff/presets/"],
    ["a staff preset with no image segment", `/api/staff/presets/${PRESET_ID}`],
    [
      "the staff image with a segment after it",
      `/api/staff/presets/${PRESET_ID}/image/extra`,
    ],
    ["the staff image with the id missing", "/api/staff/presets/image"],
    [
      "a staff preset's other action",
      `/api/staff/presets/${PRESET_ID}/visibility`,
    ],
    [
      "the staff image behind a locale",
      `/ro/api/staff/presets/${PRESET_ID}/image`,
    ],
    [
      "the staff image with another word for staff",
      `/api/stuff/presets/${PRESET_ID}/image`,
    ],
    [
      "the staff image under another family",
      `/api/staff/kitchens/${PRESET_ID}/image`,
    ],
    [
      "the staff image deeper in the path",
      `/api/staff/x/presets/${PRESET_ID}/image`,
    ],
    [
      "the staff image in another case",
      `/api/staff/Presets/${PRESET_ID}/image`,
    ],
  ])("is not set on %s", (_label, path) => {
    expect(policyOf(path)).not.toBe(PRESET_IMAGE_CONTENT_SECURITY_POLICY);
  });
});
