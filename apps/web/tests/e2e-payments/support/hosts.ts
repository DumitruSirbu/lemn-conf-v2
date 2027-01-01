import { request, type IncomingHttpHeaders } from "node:http";

import { expect } from "@playwright/test";

import { CONSUMER_HOST } from "./consumer-world";

// Asking a server of a payment run by HTTP under a `Host` of the test's choosing, and waiting until it knows the
// planted one.

/** Unmapped, so it resolves to the fallback organization, Lemnaria. */
export const MANUFACTURER_HOST = "localhost";

/** Longer than the 30 s a server holds its reading of the host table (`SNAPSHOT_INTERVAL_MS`). */
const HOST_LEARNED_TIMEOUT_MS = 60_000;

const FALLBACK_BRAND = "Lemnaria";

export interface Asked {
  readonly port: number;
  readonly host: string;
  readonly method: string;
  readonly path: string;
}

export interface Answered {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly markup: string;
}

/** The markup without its scripts: the page data holds the whole catalogue, so a sentence is looked for outside it. */
export function ask({ port, host, method, path }: Asked): Promise<Answered> {
  return new Promise((resolve, reject) => {
    const sent = request(
      {
        host: "localhost",
        port,
        method,
        path,
        headers: {
          host: `${host}:${String(port)}`,
          "content-type": "application/json",
          "sec-fetch-site": "same-origin",
        },
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => (text += chunk));
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            markup: text.replace(/<script[\s\S]*?<\/script>/g, ""),
          });
        });
      },
    );
    sent.on("error", reject);
    sent.end(method === "POST" ? "{}" : undefined);
  });
}

/**
 * A server that read the host table before the row was planted answers the planted host as Lemnaria, which would fail
 * the journey for the wrong reason and pass every `404` of the production check for no reason. This waits until the
 * host's own login page no longer names Lemnaria, while the fallback's still does.
 */
export async function expectTheConsumerHostServed(port: number): Promise<void> {
  await expect
    .poll(() => namesTheFallback(port, CONSUMER_HOST), {
      timeout: HOST_LEARNED_TIMEOUT_MS,
      intervals: [1_000],
    })
    .toBe(false);
  expect(await namesTheFallback(port, MANUFACTURER_HOST)).toBe(true);
}

async function namesTheFallback(port: number, host: string): Promise<boolean> {
  const path = "/ro/account/login";
  const { markup } = await ask({ port, host, method: "GET", path });
  const title = /<title>([^<]*)<\/title>/.exec(markup)?.[1];
  if (title === undefined) throw new Error(`${host}${path} has no title`);
  return title.includes(FALLBACK_BRAND);
}
