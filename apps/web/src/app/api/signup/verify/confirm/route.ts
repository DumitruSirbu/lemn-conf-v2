import { type NextRequest } from "next/server";

import { POST as answerUnmatched } from "@/app/api/[...unmatched]/route";
import { confirmSignUp } from "@/lib/server/signup/confirm-sign-up";
import { hostsServedTo } from "@/lib/server/signup/served-sign-up-hosts";

// Every other method answers as `api/[...unmatched]` does, so that naming this route changes nothing for a method it
// does not serve: a named route would otherwise answer `405`, and `OPTIONS` itself, on every host.
export {
  DELETE,
  GET,
  OPTIONS,
  PATCH,
  PUT,
} from "@/app/api/[...unmatched]/route";

// Talks to Postgres through the persistence package's driver; must not run on the Edge runtime.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The deadlines add up to about 25 s (the network's ceiling 3 s, the link's read 5 s, the breach check 1.5 s, the
 * provisioning attempt 10 s and its settlement 5 s) and the hash is fast beside them, so the limit is above it. A
 * literal, since Next reads it statically.
 */
export const maxDuration = 30;

/**
 * The confirmation (plan section 5, row verify): the password and the terms, then the organization, made once by whoever
 * holds the link. Only this `POST` provisions; a `GET` answers as the catch-all does. On any host but the sign-up host,
 * or with the surface off, it answers exactly as `api/[...unmatched]` does and asks no store, directory, limiter or
 * hasher.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const hosts = hostsServedTo(request);
  return hosts === undefined
    ? answerUnmatched()
    : confirmSignUp(request, hosts);
}
