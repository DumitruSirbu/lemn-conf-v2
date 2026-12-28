// M21 W4, QA. Who the consumer organization's mint and copy are made for, what a refusal writes down, and what
// organization 2 sees. Every store answers for the organization it is asked for and the test records which one that was
// (`support/qa-m21-w4-organization-aware-world.ts`): the shared worlds hand every caller the one session store and drop the
// organization of a repository read, so a call that names the wrong organization stays green there.
import { DailyAllowanceStoreError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONSUMER,
  LEMNARIA,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import { seedSignedInAccountOf } from "../../../support/account-world";
import { copyRequest, paramsOf } from "../../../support/consumer-copy-world";
import {
  FIGURE_VARIABLE,
  mintRequest,
} from "../../../support/consumer-mint-world";
import {
  CONSUMER_SESSION_COOKIE_NAME,
  KITCHEN_ID_A,
  KITCHEN_ID_B,
  admitEveryBucketOf,
  awareTrace,
  clientOf,
  seedKitchenOf,
  staffOf,
  unconfirmedClientOf,
  startOrganizationAwareConsumerWorld,
  usedOnDay,
  type OrganizationAwareConsumerWorld,
} from "../../../support/qa-m21-w4-organization-aware-world";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareSessionStoreModule(),
  ),
);
vi.mock("@/lib/server/account/account-kitchen-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.organizationAwareAccountKitchenStoreModule(),
  ),
);
vi.mock("@/lib/server/price-dashboard/new-kitchen-defaults", () =>
  import("../../../support/consumer-mint-world").then((world) =>
    world.newKitchenDefaultsModule(),
  ),
);
vi.mock("@/lib/server/repository", () =>
  import("../../../support/qa-m21-w4-organization-aware-world").then((world) =>
    world.organizationAwareRepositoryModule(),
  ),
);

const { POST: MINT } = await import("../../../../src/app/api/designs/route");
const { POST: COPY } = await import(
  "../../../../src/app/api/account/kitchens/[id]/duplicate/route"
);

let world: OrganizationAwareConsumerWorld;
let stores: OrganizationAwareConsumerWorld["stores"];
let accounts: OrganizationAwareConsumerWorld["accounts"];

beforeEach(() => {
  world = startOrganizationAwareConsumerWorld();
  ({ stores, accounts } = world);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function copy(id: string, cookie: string): Promise<Response> {
  return COPY(copyRequest(id, cookie), paramsOf(id));
}

describe("the session a consumer mint and copy are judged by", () => {
  it("answers 401 to a revoked session and spends nothing", async () => {
    const holder = await clientOf("revoked@example.test");
    await accounts.storesOf(CONSUMER.id).sessions.revoke(holder.tokenHash);

    const answer = await MINT(mintRequest(holder.cookie));

    expect(answer.status).toBe(401);
    expect(await usedOnDay(stores, holder.accountId)).toBe(0);
    expect(awareTrace.minted).toEqual([]);
    expect(answer.headers.getSetCookie()).toEqual([]);
  });

  it("answers 401 to a session that has expired by the database's clock", async () => {
    const holder = await clientOf("expired@example.test");
    accounts.advance(31 * 24 * 60 * 60 * 1000);

    const mint = await MINT(mintRequest(holder.cookie));

    expect(mint.status).toBe(401);
    expect(await usedOnDay(stores, holder.accountId)).toBe(0);
  });

  it("answers 401 to a live session of the other organization's account, asks this organization's store, and spends nothing", async () => {
    const foreign = await seedSignedInAccountOf(
      LEMNARIA.id,
      "foreign@example.test",
    );

    const mint = await MINT(mintRequest(foreign.cookie));

    expect(mint.status).toBe(401);
    expect(new Set(accounts.asked.sessions)).toEqual(new Set([CONSUMER.id]));
    expect(await usedOnDay(stores, foreign.accountId)).toBe(0);
    expect(awareTrace.minted).toEqual([]);
  });

  it("answers 401 to the other organization's session on the copy route as well, asking nothing about the kitchen", async () => {
    const foreign = await seedSignedInAccountOf(
      LEMNARIA.id,
      "foreign@example.test",
    );

    const answer = await copy(KITCHEN_ID_A, foreign.cookie);

    expect(answer.status).toBe(401);
    expect(awareTrace.existenceReads).toEqual([]);
  });

  it("spends for, and stores, exactly one of two accounts' sessions whichever order the cookies come in, the same one it spends for", async () => {
    const first = await clientOf("cookie-one@example.test");
    const second = await clientOf("cookie-two@example.test");
    const spenders: string[] = [];

    for (const header of [
      `${first.cookie}; ${second.cookie}`,
      `${second.cookie}; ${first.cookie}`,
    ]) {
      awareTrace.minted.length = 0;
      stores.dailyAllowanceTables.rowsByKey.clear();
      const before = await Promise.all(
        [first, second].map((holder) => usedOnDay(stores, holder.accountId)),
      );

      const answer = await MINT(mintRequest(header));

      const spends = await Promise.all(
        [first, second].map((holder) => usedOnDay(stores, holder.accountId)),
      );
      expect(before).toEqual([0, 0]);
      expect(answer.status).toBe(201);
      expect(spends.reduce((sum, used) => sum + used, 0)).toBe(1);
      const spender = [first, second][spends.indexOf(1)]?.accountId;
      expect(awareTrace.minted).toEqual([
        { organization: CONSUMER.id, accountId: spender },
      ]);
      spenders.push(spender ?? "");
    }

    expect(new Set(spenders).size).toBe(2);
  });

  it("answers the same 401 whether the cookie names no session, a revoked one, or none at all", async () => {
    const revoked = await clientOf("gone@example.test");
    await accounts.storesOf(CONSUMER.id).sessions.revoke(revoked.tokenHash);

    const answers = await Promise.all([
      MINT(mintRequest(undefined)),
      MINT(mintRequest(`${CONSUMER_SESSION_COOKIE_NAME}=${"x".repeat(43)}`)),
      MINT(mintRequest(revoked.cookie)),
    ]);
    const bodies = await Promise.all(answers.map((answer) => answer.text()));

    expect(answers.map(({ status }) => status)).toEqual([401, 401, 401]);
    expect(new Set(bodies).size).toBe(1);
  });
});

describe("the source a copy is spent for", () => {
  it("is read in the consumer organization and under the session's own account", async () => {
    const holder = await clientOf("source@example.test");
    seedKitchenOf(accounts, holder.accountId, KITCHEN_ID_A);

    const answer = await copy(KITCHEN_ID_A, holder.cookie);

    expect(answer.status).toBe(201);
    expect(awareTrace.existenceReads).toEqual([
      { organization: CONSUMER.id, accountId: holder.accountId },
    ]);
  });

  it("answers 404 for another account's kitchen and spends nothing", async () => {
    const owner = await clientOf("owner@example.test");
    const other = await clientOf("other@example.test");
    seedKitchenOf(accounts, owner.accountId, KITCHEN_ID_A);

    const answer = await copy(KITCHEN_ID_A, other.cookie);

    expect(answer.status).toBe(404);
    expect(await usedOnDay(stores, other.accountId)).toBe(0);
    expect(await usedOnDay(stores, owner.accountId)).toBe(0);
  });
});

describe("organization 2 with the consumer figure malformed", () => {
  const WHATEVER_IS_WRONG = ["", "garbage", "-1", "2147483648", " 1"];

  it.each(WHATEVER_IS_WRONG)(
    "mints for an anonymous caller as before when the variable is %j, and asks neither store",
    async (value) => {
      vi.stubEnv(FIGURE_VARIABLE, value);
      useOrganizationDirectory(directoryWithFallback());
      serveRequestsFrom("unmapped.example");
      admitEveryBucketOf(LEMNARIA.id);

      const answer = await MINT(mintRequest(undefined));

      expect(answer.status).toBe(201);
      expect(awareTrace.minted).toEqual([{ organization: LEMNARIA.id }]);
      expect(answer.headers.getSetCookie().length).toBeGreaterThan(0);
    },
  );

  it("stores the signed-in client's account on the row, as today, and spends nothing", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "garbage");
    const holder = await seedSignedInAccountOf(
      LEMNARIA.id,
      "lemnaria@example.test",
    );
    useOrganizationDirectory(directoryWithFallback());
    serveRequestsFrom("unmapped.example");
    admitEveryBucketOf(LEMNARIA.id);

    const first = await MINT(mintRequest(holder.cookie));
    const second = await MINT(mintRequest(holder.cookie));

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(awareTrace.minted.map(({ accountId }) => accountId)).toEqual([
      holder.accountId,
      holder.accountId,
    ]);
  });
});

function linesWritten(): unknown[][] {
  return Object.values(world.consoleLines).flatMap((spy) => spy.mock.calls);
}

describe("the order of the consumer checks, and what each stop costs", () => {
  const MALFORMED_FIGURES = ["", "one", "-1", "01", "2147483648"];

  it.each(MALFORMED_FIGURES)(
    "answers a copy of a kitchen that does not exist with 503, not 404, when the figure is %j: the figure is judged before the source is read",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, figure);
      const holder = await clientOf("figure@example.test");

      const answer = await copy(KITCHEN_ID_A, holder.cookie);

      expect(answer.status).toBe(503);
      expect(awareTrace.existenceReads).toEqual([]);
      expect(await usedOnDay(stores, holder.accountId)).toBe(0);
    },
  );

  it.each(MALFORMED_FIGURES)(
    "writes one unavailable kitchen-duplicate line, and no thrown error, for a copy of an own kitchen when the figure is %j",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, figure);
      const holder = await clientOf("figure@example.test");
      seedKitchenOf(accounts, holder.accountId, KITCHEN_ID_A);

      const answer = await copy(KITCHEN_ID_A, holder.cookie);

      expect(answer.status).toBe(503);
      expect(linesWritten()).toEqual([
        [
          "[account]",
          {
            organizationId: CONSUMER.id,
            event: "kitchen-duplicate",
            outcome: "unavailable",
          },
        ],
      ]);
      expect(awareTrace.existenceReads).toEqual([]);
      expect(await usedOnDay(stores, holder.accountId)).toBe(0);
    },
  );

  it.each(MALFORMED_FIGURES)(
    "answers 503 to every caller of a mint, the signed-out included, and makes no session read of its own, when the figure is %j",
    async (figure) => {
      const holder = await clientOf("figure@example.test");
      const reads = vi.spyOn(
        accounts.storesOf(CONSUMER.id).sessions,
        "findLive",
      );
      vi.stubEnv(FIGURE_VARIABLE, figure);

      const answers = await Promise.all([
        MINT(mintRequest(undefined)),
        MINT(mintRequest(holder.cookie)),
      ]);
      const readsWhileMisconfigured = reads.mock.calls.length;
      vi.stubEnv(FIGURE_VARIABLE, "1");
      await MINT(mintRequest(holder.cookie));

      // The one read is the rate limiter's exemption check, which asks every request that carries a cookie.
      expect(answers.map(({ status }) => status)).toEqual([503, 503]);
      expect(readsWhileMisconfigured).toBe(1);
      expect(reads.mock.calls.length - readsWhileMisconfigured).toBe(2);
      expect(await usedOnDay(stores, holder.accountId)).toBe(1);
    },
  );

  it.each(MALFORMED_FIGURES)(
    "mints nothing and writes one refusal line for each of those two mints when the figure is %j",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, figure);
      const holder = await clientOf("figure@example.test");

      await Promise.all([
        MINT(mintRequest(undefined)),
        MINT(mintRequest(holder.cookie)),
      ]);

      expect(awareTrace.minted).toEqual([]);
      expect(linesWritten()).toHaveLength(2);
      expect(await usedOnDay(stores, holder.accountId)).toBe(0);
    },
  );

  it("spends nothing, mints nothing and writes one line for each stop of a mint: signed out, unconfirmed, operator, administrator", async () => {
    const unconfirmed = await unconfirmedClientOf(
      accounts,
      "unconfirmed@example.test",
    );
    const operator = await staffOf(accounts, "operator");
    const administrator = await staffOf(accounts, "administrator");

    const answers: Response[] = [];
    for (const cookie of [
      undefined,
      unconfirmed.cookie,
      operator.cookie,
      administrator.cookie,
    ]) {
      answers.push(await MINT(mintRequest(cookie)));
    }

    expect(answers.map(({ status }) => status)).toEqual([401, 403, 403, 403]);
    expect(stores.dailyAllowanceTables.rowsByKey.size).toBe(0);
    expect(awareTrace.minted).toEqual([]);
    expect(linesWritten()).toHaveLength(4);
    expect(answers.flatMap((answer) => answer.headers.getSetCookie())).toEqual(
      [],
    );
  });

  it("spends nothing and writes one line for each stop of a copy: signed out, unconfirmed, staff, no such kitchen, another's kitchen", async () => {
    const owner = await clientOf("owner@example.test");
    const stranger = await clientOf("stranger@example.test");
    seedKitchenOf(accounts, owner.accountId, KITCHEN_ID_A);
    const unconfirmed = await unconfirmedClientOf(
      accounts,
      "unconfirmed@example.test",
    );
    const operator = await staffOf(accounts, "operator");

    const answers = [
      await COPY(copyRequest(KITCHEN_ID_A, undefined), paramsOf(KITCHEN_ID_A)),
      await copy(KITCHEN_ID_A, unconfirmed.cookie),
      await copy(KITCHEN_ID_A, operator.cookie),
      await copy(KITCHEN_ID_B, owner.cookie),
      await copy(KITCHEN_ID_A, stranger.cookie),
    ];

    expect(answers.map(({ status }) => status)).toEqual([
      401, 403, 403, 404, 404,
    ]);
    expect(stores.dailyAllowanceTables.rowsByKey.size).toBe(0);
    expect(linesWritten()).toHaveLength(5);
  });

  it("writes exactly one line for a copy the allowance refuses, and one for a copy it lets through", async () => {
    const holder = await clientOf("lines@example.test");
    seedKitchenOf(accounts, holder.accountId, KITCHEN_ID_A);

    const first = await copy(KITCHEN_ID_A, holder.cookie);
    const afterFirst = linesWritten().length;
    const second = await copy(KITCHEN_ID_A, holder.cookie);

    expect([first.status, second.status]).toEqual([201, 429]);
    expect(afterFirst).toBe(1);
    expect(linesWritten()).toHaveLength(2);
  });
});

describe("what a refusal writes down", () => {
  it("names neither the account, the session value, the address nor the kitchen in any log line of a refused or failed mint and copy", async () => {
    const holder = await clientOf("private-person@example.test");
    seedKitchenOf(accounts, holder.accountId, KITCHEN_ID_A);
    const sessionValue = holder.value;
    await MINT(mintRequest(holder.cookie));
    await MINT(mintRequest(holder.cookie));
    await copy(KITCHEN_ID_A, holder.cookie);
    await MINT(mintRequest(undefined));
    vi.spyOn(stores.dailyAllowanceStore, "spendOne").mockRejectedValue(
      new DailyAllowanceStoreError("spend an allowance", {
        cause: new Error(`driver said ${holder.accountId} ${sessionValue}`),
      }),
    );
    await MINT(mintRequest(holder.cookie));
    await copy(KITCHEN_ID_A, holder.cookie);

    const written = JSON.stringify(
      Object.values(world.consoleLines).flatMap((spy) => spy.mock.calls),
    );

    expect(written.length).toBeGreaterThan(10);
    for (const secret of [
      holder.accountId,
      sessionValue,
      "private-person@example.test",
      KITCHEN_ID_A,
    ]) {
      expect(written).not.toContain(secret);
    }
  });

  it("marks every consumer refusal, the 401, the 429 and the 503, no-store", async () => {
    const holder = await clientOf("headers@example.test");
    await MINT(mintRequest(holder.cookie));
    const refused = [
      await MINT(mintRequest(undefined)),
      await MINT(mintRequest(holder.cookie)),
    ];
    vi.spyOn(stores.dailyAllowanceStore, "spendOne").mockRejectedValue(
      new Error("down"),
    );
    refused.push(await MINT(mintRequest(holder.cookie)));

    expect(refused.map(({ status }) => status)).toEqual([401, 429, 503]);
    expect(
      refused.map((answer) => answer.headers.get("Cache-Control")),
    ).toEqual(["no-store", "no-store", "no-store"]);
  });
});
