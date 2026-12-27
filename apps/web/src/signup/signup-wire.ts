import { readJsonOrNothing } from "@/account/send-account-request";

import type { SignUpAvailability } from "./signup-availability-answer";

// What a request to the sign-up routes came to: the browser's reading of an answer, and what the availability route's
// answer says. No React here, so every decision in it is a plain function a test calls.

const JSON_MEDIA_TYPE = "application/json";
const OK_STATUS = 200;

export const SUBMIT_PATH = "/api/signup/submit";
export const AVAILABILITY_PATH = "/api/signup/availability";

/**
 * How long the form waits for the submit route before it gives up: above the route's worst case (32 s if every step ran
 * to its deadline and still succeeded, plan section 6), so a request that is merely slow is never abandoned. Provisional.
 */
export const SUBMIT_TIMEOUT_MS = 35_000;

/** The status of a request the form gave up on: no server answers with it, and it matches no word of the routes. */
export const GAVE_UP_STATUS = 0;

/** What the browser has of an answer: its status, its `Retry-After` and what its JSON read as. */
export interface Answer {
  readonly status: number;
  readonly retryAfter: string | null;
  readonly body: unknown;
}

/**
 * A request that got no answer at all is `undefined`, never a throw. With `timeoutMs`, a request still unanswered then is
 * abandoned and answered `GAVE_UP_STATUS`: the connection is not known to be down, so it is not "no answer".
 */
export async function postJson(
  path: string,
  body: object,
  timeoutMs?: number,
): Promise<Answer | undefined> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const gaveUp =
    timeoutMs === undefined
      ? undefined
      : new Promise<Answer>((resolve) => {
          timer = setTimeout(() => {
            abort.abort();
            resolve({
              status: GAVE_UP_STATUS,
              retryAfter: null,
              body: undefined,
            });
          }, timeoutMs);
        });
  try {
    const answered = readAnswer(path, body, abort.signal);
    return await (gaveUp === undefined
      ? answered
      : Promise.race([answered, gaveUp]));
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

async function readAnswer(
  path: string,
  body: object,
  signal: AbortSignal,
): Promise<Answer> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": JSON_MEDIA_TYPE },
    body: JSON.stringify(body),
    referrerPolicy: "same-origin",
    signal,
  });
  return {
    status: response.status,
    retryAfter: response.headers.get("retry-after"),
    body: await readJsonOrNothing(response),
  };
}

export function memberOf(body: unknown, name: string): unknown {
  return typeof body === "object" && body !== null && Object.hasOwn(body, name)
    ? (body as Readonly<Record<string, unknown>>)[name]
    : undefined;
}

export const wordOf = (body: unknown): unknown => memberOf(body, "status");

/** What the address's check says: the four words the route answers, or that it could not be asked. */
export function availabilityOfAnswer(
  answer: Answer | undefined,
): SignUpAvailability["kind"] {
  if (answer === undefined || answer.status !== OK_STATUS)
    return "unanswerable";
  const word = wordOf(answer.body);
  return word === "available" ||
    word === "taken" ||
    word === "reserved" ||
    word === "invalid"
    ? word
    : "unanswerable";
}
