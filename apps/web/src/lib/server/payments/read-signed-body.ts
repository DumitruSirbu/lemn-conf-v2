import "server-only";

import {
  readUtf8BodyWithLimit,
  type BoundedBodyFailure,
} from "@/lib/server/read-body-with-limit";

// A callback's signature covers the body's bytes (M22 plan D25), while the verifier takes text. The text handed on must
// therefore encode back to exactly the bytes received: the reader every other route uses drops a byte-order mark and
// writes U+FFFD for what is not UTF-8, so that bytes nobody signed would verify.

/** `not-exact-text`: no text says these bytes, so no signature can be over them. */
export type SignedBodyOutcome =
  | { readonly ok: true; readonly text: string }
  | {
      readonly ok: false;
      readonly failure: BoundedBodyFailure | "not-exact-text";
    };

const STREAM_FAILED = Object.freeze({
  ok: false,
  failure: "stream-failed",
} as const);

/** Keeps a byte-order mark as a character and refuses what is not UTF-8. */
const EXACT_UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export async function readSignedBody(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<SignedBodyOutcome> {
  // A stream somebody else holds cannot be piped, which would throw where every other failure is answered.
  if (body?.locked) return STREAM_FAILED;
  const received: Uint8Array[] = [];
  // The shared reader holds the bound and the stream's failures; only its text is not used.
  const bounded = await readUtf8BodyWithLimit(
    body && keptIn(received, body),
    maxBytes,
  );
  if (!bounded.ok) return bounded;
  return exactTextOf(Buffer.concat(received));
}

function keptIn(
  received: Uint8Array[],
  body: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform: (chunk, controller) => {
        received.push(chunk);
        controller.enqueue(chunk);
      },
    }),
  );
}

function exactTextOf(bytes: Uint8Array): SignedBodyOutcome {
  try {
    return { ok: true, text: EXACT_UTF8.decode(bytes) };
  } catch {
    return { ok: false, failure: "not-exact-text" };
  }
}
