import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONSUMER } from "../../../lib/server/organization/directory-for-tests";
import {
  consumerMintTrace,
  mintRequest,
  signedInClient,
  signedInUnconfirmedClient,
  startConsumerMintWorld,
  type ConsumerMintWorld,
} from "../../../support/consumer-mint-world";

/**
 * W4-5 for the consumer mint: nothing a request adds changes whose allowance is spent, whose account the design is
 * stored under, or what the answer is. The names are the ones a leak would plausibly read; the values include the id of
 * a second account that holds an unexpired pass and has not spent its allowance.
 */
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/consumer-mint-world").then((world) =>
    world.repositoryModule(),
  ),
);
vi.mock("@/lib/server/price-dashboard/new-kitchen-defaults", () =>
  import("../../../support/consumer-mint-world").then((world) =>
    world.newKitchenDefaultsModule(),
  ),
);
vi.mock("@/lib/server/visitor", async (importOriginal) =>
  (await import("../../../support/consumer-mint-world")).visitorModule(
    importOriginal,
  ),
);
vi.mock("@/lib/server/write-token", async (importOriginal) =>
  (await import("../../../support/consumer-mint-world")).writeTokenModule(
    importOriginal,
  ),
);

const { POST } = await import("../../../../src/app/api/designs/route");

const FAR_FUTURE = new Date("2099-01-01T00:00:00.000Z");
const PROPERTY_RUNS = 60;
const DAY = "2026-12-26";

const DICTIONARY_NAMES = [
  "accountId",
  "x-account-id",
  "account_id",
  "organizationKind",
  "x-organization-kind",
  "unlockedTiers",
  "premiumPassExpiresAt",
  "now",
  "usedToday",
  "newKitchensPerDay",
];
const RANDOM_NAME = fc.stringMatching(/^[a-z][a-z-]{0,11}$/);
/** Header and query names a request may add: nothing the route reads (cookie, content-type, sec-fetch-site, origin,
 *  host, the network source's header, the revision header). */
const READ_BY_THE_ROUTE = new Set([
  "cookie",
  "content-type",
  "content-length",
  "sec-fetch-site",
  "origin",
  "host",
  "x-forwarded-for",
  "x-expected-revision",
]);
const EXTRA_NAME = fc
  .oneof(fc.constantFrom(...DICTIONARY_NAMES), RANDOM_NAME)
  .filter((name) => !READ_BY_THE_ROUTE.has(name.toLowerCase()));

let world: ConsumerMintWorld;
let secondAccountId: string;

beforeEach(async () => {
  world = startConsumerMintWorld();
  world.letTheBucketAdmit();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const second = await signedInClient("second@example.test");
  secondAccountId = second.account.id;
  world.premiumPassTables.plant(CONSUMER.id, secondAccountId, FAR_FUTURE);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Values a request might use to claim another account, a premium pass, a count or a kind. */
function hostileValue(): fc.Arbitrary<string> {
  return fc.oneof(
    fc.constant(secondAccountId),
    fc.constantFrom(
      "unlimited",
      "premium",
      "consumer",
      "manufacturer",
      "0",
      "-1",
      "99999999999",
      '{"unlockedTiers":["premium"],"newKitchensPerDay":"unlimited"}',
      "2099-01-01T00:00:00.000Z",
      "true",
    ),
    fc.stringMatching(/^[A-Za-z0-9_-]{0,24}$/),
  );
}

interface Additions {
  readonly headers: readonly (readonly [string, string])[];
  readonly cookies: readonly (readonly [string, string])[];
  readonly query: readonly (readonly [string, string])[];
  readonly body: readonly (readonly [string, string])[];
}

function additions(): fc.Arbitrary<Additions> {
  const pairs = fc.array(fc.tuple(EXTRA_NAME, hostileValue()), {
    maxLength: 6,
  });
  return fc.record({
    headers: pairs,
    cookies: pairs,
    query: pairs,
    body: pairs,
  });
}

function requestWith(cookie: string | undefined, extra: Additions) {
  const extraCookies = extra.cookies.map(([name, value]) => `${name}=${value}`);
  const cookieHeader = [
    ...(cookie === undefined ? [] : [cookie]),
    ...extraCookies,
  ].join("; ");
  const query = new URLSearchParams(
    extra.query.map(([name, value]) => [name, value]),
  );
  return mintRequest(cookieHeader === "" ? undefined : cookieHeader, {
    headers: Object.fromEntries(extra.headers),
    query: extra.query.length === 0 ? "" : `?${query.toString()}`,
    ...(extra.body.length === 0
      ? {}
      : { body: JSON.stringify(Object.fromEntries(extra.body)) }),
  });
}

async function secondAccountIsUntouched(): Promise<void> {
  expect(
    await world.dailyAllowanceStore.usedOn({
      accountId: secondAccountId,
      day: DAY,
    }),
  ).toBe(0);
  expect(
    consumerMintTrace.minted.filter(
      (request) => request.accountId === secondAccountId,
    ),
  ).toEqual([]);
}

async function answerOf(
  response: Response,
): Promise<{ status: number; code: string | undefined }> {
  const body = (await response.json()) as { code?: string };
  return { status: response.status, code: body.code };
}

describe("nothing a request adds changes a consumer mint's answer or whose allowance it spends", () => {
  it("answers a visitor with 401 whatever it adds", async () => {
    await fc.assert(
      fc.asyncProperty(additions(), async (extra) => {
        const answer = await POST(requestWith(undefined, extra));

        expect(await answerOf(answer)).toEqual({
          status: 401,
          code: "SIGN_IN_REQUIRED",
        });
        await secondAccountIsUntouched();
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("answers a client whose address is unconfirmed with 403 whatever it adds, though another account holds a pass", async () => {
    const { cookie } = await signedInUnconfirmedClient();

    await fc.assert(
      fc.asyncProperty(additions(), async (extra) => {
        const answer = await POST(requestWith(cookie, extra));

        expect(await answerOf(answer)).toEqual({
          status: 403,
          code: "VERIFIED_CLIENT_ACCOUNT_REQUIRED",
        });
        await secondAccountIsUntouched();
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("refuses a client whose own day is spent whatever it adds, though another account has an unused allowance and a pass", async () => {
    const { account, cookie } = await signedInClient("spent@example.test");
    await world.dailyAllowanceStore.spendOne({
      accountId: account.id,
      day: DAY,
      figure: 1,
    });

    await fc.assert(
      fc.asyncProperty(additions(), async (extra) => {
        const answer = await POST(requestWith(cookie, extra));

        expect(await answerOf(answer)).toEqual({
          status: 429,
          code: "DAILY_ALLOWANCE_REACHED",
        });
        await secondAccountIsUntouched();
        expect(consumerMintTrace.minted).toEqual([]);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("spends for and stores the session's own account, never another a request names", async () => {
    let attempt = 0;
    await fc.assert(
      fc.asyncProperty(additions(), async (extra) => {
        attempt += 1;
        const { account, cookie } = await signedInClient(
          `fresh-${String(attempt)}@example.test`,
        );
        consumerMintTrace.reset();

        const answer = await POST(requestWith(cookie, extra));

        expect(answer.status).toBe(201);
        expect(
          consumerMintTrace.minted.map((request) => request.accountId),
        ).toEqual([account.id]);
        expect(
          await world.dailyAllowanceStore.usedOn({
            accountId: account.id,
            day: DAY,
          }),
        ).toBe(1);
        await secondAccountIsUntouched();
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("is a property that can fail: the dictionary names and the second account's id are among what it sends", () => {
    const samples = fc.sample(additions(), 300);
    const names = new Set(
      samples.flatMap(({ headers, cookies, query, body }) =>
        [...headers, ...cookies, ...query, ...body].map(([name]) => name),
      ),
    );
    const values = samples.flatMap(({ headers }) =>
      headers.map(([, value]) => value),
    );

    for (const name of DICTIONARY_NAMES) expect(names).toContain(name);
    expect(values).toContain(secondAccountId);
  });
});
