import "server-only";

import { type PresetThumbnailType } from "@lemnaria/configurator-domain";
import { NextResponse } from "next/server";

import { PRESET_IMAGE_CONTENT_SECURITY_POLICY } from "@/lib/security-headers";

/**
 * A stored preset image as both image routes send it; only `Cache-Control` differs between them. `nosniff` is the
 * site's and is stated again so the route does not depend on it; the policy is also set by `src/proxy.ts`, whose copy is
 * the one that reaches the browser.
 */
export function presetImageResponse(
  bytes: Uint8Array,
  type: PresetThumbnailType,
  cacheControl: string,
): NextResponse {
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      "Content-Type": type,
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": PRESET_IMAGE_CONTENT_SECURITY_POLICY,
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": cacheControl,
    },
  });
}
