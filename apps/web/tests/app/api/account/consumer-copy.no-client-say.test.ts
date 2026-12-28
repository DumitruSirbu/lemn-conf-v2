import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  currentAccountWorld,
  seedSession,
  seedUnverifiedAccount,
  type SeededAccount,
} from "../../../support/account-world";
import {
  consumerCopyTrace,
  ownKitchen,
  paramsOf,
  startConsumerCopyWorld,
} from "../../../support/consumer-copy-world";
import {
  signedInClient,
  type ConsumerMintWorld,
} from "../../../support/consumer-mint-world";
import {
  DICTIONARY_NAMES,
  additions,
  cookieHeaderOf,
  queryStringOf,
  type Additions,
} from "../../../support/hostile-request-additions";
import { accountRequest } from "../../../support/account-world";
import { CONSUMER } from "../../../lib/server/organization/directory-for-tests";

/**
 * W4-5 for the consumer copy: nothing a request adds changes whose allowance is spent, whose account the copy is
 * stored under, or what the answer is. The values include the id of a second account that holds an unexpired pass, has
 * not spent its allowance and owns a kitchen of its own.
 */
vi.mock("@/lib/server/account/account-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountStoreModule(),
  ),
);
vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.accountKitchenStoreModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/consumer-copy-world").then((world) =>
    world.repositoryWithExistenceModule(),
  ),
);

const { POST: duplicateRoute } = await import(
  "@/app/api/account/kitchens/[id]/duplicate/route"
);

const FAR_FUTURE = new Date("2099-01-01T00:00:00.000Z");
const PROPERTY_RUNS = 60;
const DAY = "2026-12-26";

let world: ConsumerMintWorld;
let second: SeededAccount;
let secondsKitchen: string;

beforeEach(async () => {
  world = startConsumerCopyWorld();
  consumerCopyTrace.admitEveryBucket = true;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  ({ account: second } = await signedInClient("second@example.test"));
  world.premiumPassTables.plant(CONSUMER.id, second.id, FAR_FUTURE);
  secondsKitchen = ownKitchen(second);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function copyWith(
  id: string,
  cookie: string | undefined,
  extra: Additions,
): Promise<Response> {
  const cookieHeader = cookieHeaderOf(cookie, extra);
  const request = accountRequest(`/api/account/kitchens/${id}/duplicate`, {
    method: "POST",
    json: { name: "Copy of it", ...Object.fromEntries(extra.body) },
    headers: Object.fromEntries(extra.headers),
    search: queryStringOf(extra),
    ...(cookieHeader === undefined ? {} : { cookie: cookieHeader }),
  });
  return duplicateRoute(request, paramsOf(id));
}

async function bodyOf(response: Response): Promise<unknown> {
  return response.json();
}

async function secondAccountIsUntouched(): Promise<void> {
  expect(
    await world.dailyAllowanceStore.usedOn({ accountId: second.id, day: DAY }),
  ).toBe(0);
  expect(await currentAccountWorld().kitchens.countListed(second.id)).toBe(1);
}

describe("nothing a request adds changes a consumer copy's answer or whose allowance it spends", () => {
  it("answers a visitor with 401 whatever it adds", async () => {
    await fc.assert(
      fc.asyncProperty(additions(second.id), async (extra) => {
        const answer = await copyWith(secondsKitchen, undefined, extra);

        expect(answer.status).toBe(401);
        await secondAccountIsUntouched();
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("answers a client whose address is unconfirmed with 403 whatever it adds", async () => {
    const account = await seedUnverifiedAccount("unconfirmed@example.test");
    const { cookie } = await seedSession(account);

    await fc.assert(
      fc.asyncProperty(additions(second.id), async (extra) => {
        const answer = await copyWith(secondsKitchen, cookie, extra);

        expect(answer.status).toBe(403);
        await secondAccountIsUntouched();
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("answers 404 for another account's kitchen whatever it adds, and spends nothing for either account", async () => {
    const { account, cookie } = await signedInClient("first@example.test");

    await fc.assert(
      fc.asyncProperty(additions(second.id), async (extra) => {
        const answer = await copyWith(secondsKitchen, cookie, extra);

        expect(answer.status).toBe(404);
        await secondAccountIsUntouched();
        expect(
          await world.dailyAllowanceStore.usedOn({
            accountId: account.id,
            day: DAY,
          }),
        ).toBe(0);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("refuses a client whose own day is spent whatever it adds, though another account has an unused allowance and a pass", async () => {
    const { account, cookie } = await signedInClient("spent@example.test");
    const own = ownKitchen(account);
    await world.dailyAllowanceStore.spendOne({
      accountId: account.id,
      day: DAY,
      figure: 1,
    });

    await fc.assert(
      fc.asyncProperty(additions(second.id), async (extra) => {
        const answer = await copyWith(own, cookie, extra);

        expect(answer.status).toBe(429);
        expect(await bodyOf(answer)).toEqual({ status: "rate-limited" });
        await secondAccountIsUntouched();
        expect(
          await currentAccountWorld().kitchens.countListed(account.id),
        ).toBe(1);
      }),
      { numRuns: PROPERTY_RUNS },
    );
  });

  it("spends for and stores under the session's own account, never another a request names", async () => {
    let attempt = 0;
    await fc.assert(
      fc.asyncProperty(additions(second.id), async (extra) => {
        attempt += 1;
        const { account, cookie } = await signedInClient(
          `fresh-${String(attempt)}@example.test`,
        );
        const own = ownKitchen(account);

        const answer = await copyWith(own, cookie, extra);

        expect(answer.status).toBe(201);
        const { id } = (await bodyOf(answer)) as { id: string };
        expect(currentAccountWorld().kitchens.held(id)?.accountId).toBe(
          account.id,
        );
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
    const samples = fc.sample(additions(second.id), 300);
    const names = new Set(
      samples.flatMap(({ headers, cookies, query, body }) =>
        [...headers, ...cookies, ...query, ...body].map(([name]) => name),
      ),
    );
    const values = samples.flatMap(({ headers }) =>
      headers.map(([, value]) => value),
    );

    for (const name of DICTIONARY_NAMES) expect(names).toContain(name);
    expect(values).toContain(second.id);
  });
});
