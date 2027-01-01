// M22 §13.4 W3b-12, the production half: off is a `404` everywhere, and a mock selected in production is refused for
// the consumer organization alone. See `playwright.payments-production.config.ts` for what the run needs.
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import type RomanianCatalogue from "../../src/messages/ro.json";
import {
  CONSUMER_HOST,
  plantConsumerHost,
  removeConsumerHost,
  type PlantedHost,
} from "./support/consumer-world";
import {
  ask,
  expectTheConsumerHostServed,
  MANUFACTURER_HOST,
} from "./support/hosts";
import { OFF_PORT, REFUSED_PORT } from "./support/servers";

const ro = JSON.parse(
  readFileSync(new URL("../../src/messages/ro.json", import.meta.url), "utf8"),
) as typeof RomanianCatalogue;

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
// `/ro` itself is the resume route, which redirects.
const OTHER_PAGES = ["/ro/configurator/room", "/ro/account/login"];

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

// Without this a consumer host still read as Lemnaria would pass every `404` below.
test.beforeAll(async () => {
  planted = await plantConsumerHost();
  await expectTheConsumerHostServed(OFF_PORT);
  await expectTheConsumerHostServed(REFUSED_PORT);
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

test("with the mock refused, the consumer's two pages show the unavailable screen, unstored and unindexed", async () => {
  for (const path of PAGES) {
    const answer = await ask({
      port: REFUSED_PORT,
      host: CONSUMER_HOST,
      method: "GET",
      path,
    });

    expect(answer.status, path).toBe(200);
    expect(answer.markup, path).toContain(ro.accountForm.unavailableTitle);
    expect(answer.headers["cache-control"], path).toContain("private");
    expect(answer.headers["cache-control"], path).toContain("no-store");
    expect(answer.headers["x-robots-tag"], path).toContain("noindex");
  }
});

test("with the mock refused, every payment address of the manufacturer stays a 404", async () => {
  expect(
    await statusesOf(REFUSED_PORT, MANUFACTURER_HOST, EVERY_ADDRESS),
  ).toEqual(answeringAll(404, EVERY_ADDRESS));
});
