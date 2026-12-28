// M21 W5 QA (W5-7, the property the plan asks for). The display and the lock list depend on the host's organization, the
// session cookie and the server's clock, and on nothing else a request carries. The S1 and S4 tests try two forged header
// sets by hand. This draws the headers: the dictionary of W4 plan §2.10 and every host-shaped header a proxy might honour,
// each with the other kind's host or kind as the value, plus random names and values, on top of a request whose real host
// is fixed, and holds the answer constant. The host header itself is the one thing that must move it, and it is asserted to,
// so the property is not a property of a request that was never read.
import { fc } from "@fast-check/vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { usePriceDisplay } from "@/price/price-book-provider";
import { cabinetLocksOf } from "@/lib/server/entitlement/page-cabinet-locks";
import { resolveRequestOrganization } from "@/lib/server/organization/request-organization";
import { cabinetTieringOf } from "@/lib/server/entitlement/cabinet-tiering";
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";

import { CONSUMER_HOST } from "./organization/directory-for-tests";
import { SAMPLE_PRICE_ROOT } from "../../support/sample-price-root";
import {
  serveRequestsAsConsumerOrganization,
  setRequestHeaders,
} from "../../support/request-world";
import { PREMIUM_TYPE_ID } from "../../support/premium-candidates";

const readActivePriceBook = vi.hoisted(() => vi.fn());
vi.mock("@/lib/server/active-price-book", () => ({ readActivePriceBook }));
vi.mock("@/lib/server/entitlement/cabinet-tiering", async (importOriginal) => {
  const original =
    await importOriginal<
      typeof import("@/lib/server/entitlement/cabinet-tiering")
    >();
  return {
    ...original,
    cabinetTieringOf: (
      design: Parameters<typeof original.cabinetTieringOf>[0],
    ) => {
      const live = original.cabinetTieringOf(design);
      return {
        ...live,
        tierOf: (buildId: string) =>
          buildId === "wall-lift" ? ("premium" as const) : live.tierOf(buildId),
      };
    },
  };
});

const { withActivePriceBook } = await import(
  "@/lib/server/with-active-price-book"
);

const MANUFACTURER_HOST = "unmapped.example";
const NOON_MS = Date.parse("2026-12-27T12:00:00.000Z");

/** Names a client could use to claim a kind, a tier, a pass, an account or another host. `host` is not among them. */
const CLAIM_NAMES = [
  "x-organization-kind",
  "x-organization-id",
  "x-price-display",
  "x-unlocked-tiers",
  "x-premium-pass-expires-at",
  "x-account-id",
  "unlockedTiers",
  "premiumPassExpiresAt",
  "accountId",
  "x-forwarded-host",
  "x-original-host",
  "x-host",
  "x-real-host",
  "x-forwarded-server",
  "forwarded",
  "x-vercel-deployment-url",
  "x-vercel-forwarded-host",
  "origin",
  "referer",
  "x-forwarded-proto",
];

const claimValueArbitrary = fc.oneof(
  fc.constantFrom(
    CONSUMER_HOST,
    MANUFACTURER_HOST,
    "consumer",
    "manufacturer",
    "hidden",
    "shown",
    "premium",
    `host=${CONSUMER_HOST}`,
    `https://${CONSUMER_HOST}/`,
    `https://${MANUFACTURER_HOST}/`,
  ),
  fc.string({ maxLength: 40 }).filter((value) => /^[\x20-\x7e]*$/u.test(value)),
);

const randomNameArbitrary = fc
  .stringMatching(/^[a-z][a-z0-9-]{1,20}$/u)
  .filter((name) => name !== "host" && !name.startsWith("sec-"));

const extraHeadersArbitrary = fc
  .array(
    fc.tuple(
      fc.oneof(fc.constantFrom(...CLAIM_NAMES), randomNameArbitrary),
      claimValueArbitrary.map((value) => value.trim()),
    ),
    { maxLength: 8 },
  )
  .map((pairs) => Object.fromEntries(pairs));

function Probe() {
  return createElement("p", { "data-display": usePriceDisplay() }, "probe");
}

async function displayOfThePage(): Promise<string | undefined> {
  const markup = renderToStaticMarkup(
    await withActivePriceBook(createElement(Probe)),
  );
  return /data-display="([^"]*)"/.exec(markup)?.[1];
}

async function locksOfThePage(): Promise<readonly string[]> {
  const organization = await resolveRequestOrganization();
  return cabinetLocksOf({
    organization,
    readCookies: () => Promise.resolve({ get: () => undefined }),
    nowMs: NOON_MS,
    tiering: cabinetTieringOf(KITCHEN_L_DESIGN),
  });
}

beforeEach(() => {
  readActivePriceBook.mockReset();
  readActivePriceBook.mockResolvedValue(SAMPLE_PRICE_ROOT);
  serveRequestsAsConsumerOrganization();
});

describe("what a client sends, with its real host fixed", () => {
  it("never moves a consumer host from hidden prices and a locked premium type", async () => {
    await fc.assert(
      fc.asyncProperty(extraHeadersArbitrary, async (extra) => {
        setRequestHeaders({ host: CONSUMER_HOST, ...extra });

        expect(await displayOfThePage()).toBe("hidden");
        expect(await locksOfThePage()).toEqual([PREMIUM_TYPE_ID]);
      }),
      { numRuns: 300, seed: 20_261_227 },
    );
  });

  it("never moves a manufacturer host from shown prices and no lock at all", async () => {
    await fc.assert(
      fc.asyncProperty(extraHeadersArbitrary, async (extra) => {
        setRequestHeaders({ host: MANUFACTURER_HOST, ...extra });

        expect(await displayOfThePage()).toBe("shown");
        expect(await locksOfThePage()).toEqual([]);
      }),
      { numRuns: 300, seed: 20_261_228 },
    );
  });

  it("does move with the host, which is what makes the two properties above about a request that was read", async () => {
    setRequestHeaders({ host: CONSUMER_HOST });
    const consumer = [await displayOfThePage(), await locksOfThePage()];
    setRequestHeaders({ host: MANUFACTURER_HOST });
    const manufacturer = [await displayOfThePage(), await locksOfThePage()];

    expect(consumer).toEqual(["hidden", [PREMIUM_TYPE_ID]]);
    expect(manufacturer).toEqual(["shown", []]);
  });
});
