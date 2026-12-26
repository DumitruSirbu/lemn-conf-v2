import { type NextRequest } from "next/server";

import { POST as answerUnmatched } from "@/app/api/[...unmatched]/route";
import { readSignUpLink } from "@/lib/server/signup/confirm-sign-up";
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
 * What a confirmation link says: the page reads it on load, since the token is in the fragment and no server sees it
 * (plan D8). A `POST`, because the token travels in the body and never in an address; a `GET` answers as the catch-all
 * does and provisions nothing, as does this. On any host but the sign-up host, or with the surface off, it answers
 * exactly as `api/[...unmatched]` does. Its deadlines (the network's ceiling 3 s, the link's read 5 s) end within 8 s,
 * far inside any platform default, so it names no `maxDuration`.
 */
export async function POST(request: NextRequest): Promise<Response> {
  const hosts = hostsServedTo(request);
  return hosts === undefined
    ? answerUnmatched()
    : readSignUpLink(request, hosts);
}
