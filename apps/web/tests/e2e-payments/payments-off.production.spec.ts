// M22 §13.4 W3b-12, the production half: off is a `404` everywhere, and a mock selected in production is refused for
// the consumer organization alone. See `playwright.payments-production.config.ts` for what the run needs.
import { readFileSync } from "node:fs";
import { request } from "node:http";

import { expect, test } from "@playwright/test";

import type RomanianCatalogue from "../../src/messages/ro.json";
import {
  CONSUMER_HOST,
  plantConsumerHost,
  removeConsumerHost,
  type PlantedHost,
} from "./support/consumer-world";
import { OFF_PORT, REFUSED_PORT } from "./support/servers";

const ro = JSON.parse(
  readFileSync(new URL("../../src/messages/ro.json", import.meta.url), "utf8"),
) as typeof RomanianCatalogue;

/** Unmapped, so it resolves to the fallback organization, Lemnaria. */
const MANUFACTURER_HOST = "localhost";

const PAGES = [
  "/ro/account/credits",
  "/ro/account/credits?order=nobody-drew-this-ref1",
  "/ro/account/test-payment?order=nobody-drew-this-ref1",
];
const ROUTES = [
  "/api/payments/checkout",
  "/api/payments/callback/mock",
  "/api/payments/mock/completion",
];
const ROUTE_METHODS = [
  "GET",
  "HEAD",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
];
const OTHER_PAGES = ["/ro", "/ro/account/login"];

interface Asked {
  readonly port: number;
  readonly host: string;
  readonly method: string;
  readonly path: string;
}

interface Answered {
  readonly status: number;
  readonly markup: string;
}

/** The markup without its scripts: the page data holds the whole catalogue, so a sentence is looked for outside it. */
function ask({ port, host, method, path }: Asked): Promise<Answered> {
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
            markup: text.replace(/<script[\s\S]*?<\/script>/g, ""),
          });
        });
      },
    );
    sent.on("error", reject);
    sent.end(method === "POST" ? "{}" : undefined);
  });
}

async function statusesOf(
  port: number,
  host: string,
  asks: readonly (readonly [string, string])[],
): Promise<string[]> {
  return Promise.all(
    asks.map(async ([method, path]) => {
      const { status } = await ask({ port, host, method, path });
      return `${method} ${path} ${String(status)}`;
    }),
  );
}

const EVERY_ADDRESS: readonly (readonly [string, string])[] = [
  ...PAGES.map((path) => ["GET", path] as const),
  ...ROUTES.flatMap((path) =>
    ROUTE_METHODS.map((method) => [method, path] as const),
  ),
];

const answeringAll = (
  status: number,
  asks: readonly (readonly [string, string])[],
): string[] =>
  asks.map(([method, path]) => `${method} ${path} ${String(status)}`);

let planted: PlantedHost;

test.beforeAll(async () => {
  planted = await plantConsumerHost();
});

test.afterAll(async () => {
  await removeConsumerHost(planted);
});

for (const host of [CONSUMER_HOST, MANUFACTURER_HOST]) {
  test(`with no payment variable every payment address is a 404 on ${host}`, async () => {
    expect(await statusesOf(OFF_PORT, host, EVERY_ADDRESS)).toEqual(
      answeringAll(404, EVERY_ADDRESS),
    );
  });

  for (const [name, port] of [
    ["off", OFF_PORT],
    ["refused", REFUSED_PORT],
  ] as const) {
    test(`the other pages of ${host} still serve with payments ${name}`, async () => {
      const asks = OTHER_PAGES.map((path) => ["GET", path] as const);

      expect(await statusesOf(port, host, asks)).toEqual(
        answeringAll(200, asks),
      );
    });
  }
}

test("with the mock refused, the consumer's three routes answer a POST with 503", async () => {
  const asks = ROUTES.map((path) => ["POST", path] as const);

  expect(await statusesOf(REFUSED_PORT, CONSUMER_HOST, asks)).toEqual(
    answeringAll(503, asks),
  );
});

test("with the mock refused, the consumer's two pages show the unavailable screen", async () => {
  for (const path of PAGES) {
    const answer = await ask({
      port: REFUSED_PORT,
      host: CONSUMER_HOST,
      method: "GET",
      path,
    });

    expect(answer.status, path).toBe(200);
    expect(answer.markup, path).toContain(ro.accountForm.requestFailedTitle);
  }
});

test("with the mock refused, every payment address of the manufacturer stays a 404", async () => {
  expect(
    await statusesOf(REFUSED_PORT, MANUFACTURER_HOST, EVERY_ADDRESS),
  ).toEqual(answeringAll(404, EVERY_ADDRESS));
});
