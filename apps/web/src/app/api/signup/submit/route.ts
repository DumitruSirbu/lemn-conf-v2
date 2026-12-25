import { type NextRequest } from "next/server";

import { POST as answerUnmatched } from "@/app/api/[...unmatched]/route";
import { readSignUpSurface } from "@/lib/server/signup/signup-services";
import { isSignUpHost } from "@/lib/server/signup/signup-surface";
import { submitSignUp } from "@/lib/server/signup/submit-sign-up";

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
 * The request's own deadlines add up to 21 s (the network's ceiling 3 s, Cloudflare 3 s, the name's two questions 2 s
 * each, the address's ceiling 3 s, the platform's 3 s and the hold 5 s), and the mail goes out in `after()`, which the
 * function's limit also bounds (1 s for the mail ceiling and up to 10 s for the send): 32 s at the very worst, so the limit is above it.
 * A literal, since Next reads it statically.
 */
export const maxDuration = 60;

/**
 * A sign-up's submission (plan section 5, row submit). On any host but the sign-up host, or with the surface off, it
 * answers exactly as `api/[...unmatched]` does and asks no store, directory, limiter or sender; on the sign-up host
 * `submitSignUp` runs its steps in their order. Every answer is a code and never a text.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const surface = readSignUpSurface();
  if (surface.kind !== "on" || !isServedOnThisHost(request)) {
    return answerUnmatched();
  }
  return submitSignUp(request, surface.hosts);
}

/** The surface may be on in the environment while this request is for another host, which gets the unmatched answer. */
function isServedOnThisHost({ headers }: NextRequest): boolean {
  return isSignUpHost({ environment: process.env, headers });
}
