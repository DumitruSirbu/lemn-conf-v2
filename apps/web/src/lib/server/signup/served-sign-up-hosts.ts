import "server-only";

import type { NextRequest } from "next/server";

import type { SignUpHosts } from "@/lib/server/organization/signup-availability";
import { readSignUpSurface } from "@/lib/server/signup/signup-services";
import { isSignUpHost } from "@/lib/server/signup/signup-surface";

/**
 * The two hosts the surface serves when it is on and this request is for the sign-up host, and nothing otherwise. A
 * handler that gets nothing answers exactly what `api/[...unmatched]` answers and asks no store, directory, limiter or
 * sender: the surface may be on in the environment while a request is for another host.
 */
export function hostsServedTo({
  headers,
}: NextRequest): SignUpHosts | undefined {
  const surface = readSignUpSurface();
  if (surface.kind !== "on") return undefined;
  return isSignUpHost({ environment: process.env, headers })
    ? surface.hosts
    : undefined;
}
