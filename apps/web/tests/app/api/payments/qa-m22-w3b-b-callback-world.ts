// What the two W3b-B adversarial files share: a request to the callback, signed bodies and a reader of every line.
import { inspect } from "node:util";

import { NextRequest } from "next/server";
import { expect, vi } from "vitest";

import { createMockSigner } from "@/lib/server/payments/mock-signer";

import { CONSUMER_HOST } from "../../../lib/server/organization/directory-for-tests";

const CONSOLE_METHODS = [
  "debug",
  "error",
  "info",
  "log",
  "trace",
  "warn",
] as const;

/** Every console method, silenced and remembered: a line on any of them counts. */
export const consoleSpies = CONSOLE_METHODS.map((method) =>
  vi.spyOn(console, method).mockImplementation(() => undefined),
);

export function printedCalls(): unknown[][] {
  return consoleSpies.flatMap((spy) => spy.mock.calls as unknown[][]);
}

/** Every argument of every line, in full. */
export function printedText(): string {
  return inspect(printedCalls(), {
    depth: Infinity,
    breakLength: Infinity,
    maxArrayLength: Infinity,
    maxStringLength: Infinity,
  });
}

export interface Delivery {
  readonly body: BodyInit | Uint8Array;
  readonly headers?: HeadersInit;
  readonly provider?: string;
}

export function requestOf({
  body,
  headers = {},
  provider = "mock",
}: Delivery): NextRequest {
  return new NextRequest(
    `https://${CONSUMER_HOST}/api/payments/callback/${provider}`,
    { method: "POST", headers, body, duplex: "half" } as never,
  );
}

type Route = typeof import("@/app/api/payments/callback/[provider]/route");

export function deliverTo(
  route: Route,
  delivery: Delivery,
  request = requestOf(delivery),
): Promise<Response> {
  const provider = delivery.provider ?? "mock";
  return route.POST(request, { params: Promise.resolve({ provider }) });
}

/** A body of the caller's writing, signed as the mock signs. */
export function signedBody(
  secret: string,
  body: string,
): { body: string; headers: Record<string, string> } {
  return {
    body,
    headers: { "x-mock-signature": createMockSigner(secret)(body) },
  };
}

/** A payment answer says a status and nothing else, and nothing may store it. */
export async function expectBareAnswer(
  response: Response,
  status: number,
): Promise<void> {
  expect({
    status: response.status,
    body: await response.text(),
    headers: [...response.headers],
  }).toEqual({ status, body: "", headers: [["cache-control", "no-store"]] });
}
