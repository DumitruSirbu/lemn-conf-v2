// M22 W3b-E, adversarial pass at the proxy. `proxy-account-pages.test.ts` reads the bare page paths; this asks whether
// any header tells one order from another, or an environment that takes payments from one that does not.
import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { routing } from "../src/i18n/routing";
import { proxy } from "../src/proxy";

const QUERIES = [
  "",
  "?order=abcdefghij_-123456789",
  "?order=nobody-drew-this-ref1",
  "?order=",
  "?order=%00",
  "?order=a&order=b",
  "?order[]=a",
  `?order=${"x".repeat(2_000)}`,
];
const PAGES = ["credits", "test-payment"];

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Every header of the answer, with the per-request nonce taken out. */
async function headersOf(path: string): Promise<Record<string, string>> {
  const response = await proxy(
    new NextRequest(new URL(path, "https://lemnaria.test")),
  );
  return Object.fromEntries(
    [...response.headers].map(([name, value]) => [
      name,
      value
        .replaceAll(/nonce-[A-Za-z0-9+/=_-]+/g, "nonce-*")
        .replace(/^[A-Za-z0-9+/=]{16,}$/, "*"),
    ]),
  );
}

/** Headers that may name the request's own address back to it, and so differ by construction. */
function withoutEchoes(
  headers: Record<string, string>,
): Record<string, string> {
  const echoes = ["link", "x-middleware-rewrite", "x-middleware-request-url"];
  return Object.fromEntries(
    Object.entries(headers).filter(
      ([name]) =>
        !echoes.includes(name) && !name.startsWith("x-middleware-request-"),
    ),
  );
}

describe.each(routing.locales)(
  "the payment pages at the proxy, in %s",
  (locale) => {
    describe.each(PAGES)("the page %s", (page) => {
      const path = `/${locale}/account/${page}`;

      it.each(["", "/"])(
        "answers every query with the same private, unindexed headers (ending %j)",
        async (ending) => {
          const answers = await Promise.all(
            QUERIES.map(async (query) =>
              withoutEchoes(await headersOf(`${path}${ending}${query}`)),
            ),
          );

          expect(answers[0]).toMatchObject({
            "cache-control": "private, no-store",
            "x-robots-tag": "noindex, nofollow",
          });
          for (const answer of answers) expect(answer).toEqual(answers[0]);
        },
      );

      it("answers the same whether the mock is selected, refused or off", async () => {
        const off = withoutEchoes(await headersOf(path));

        vi.stubEnv("PAYMENT_PROVIDER", "mock");
        const selected = withoutEchoes(await headersOf(path));
        vi.stubEnv("VERCEL_ENV", "production");
        const refused = withoutEchoes(await headersOf(path));

        expect(selected).toEqual(off);
        expect(refused).toEqual(off);
      });
    });
  },
);
