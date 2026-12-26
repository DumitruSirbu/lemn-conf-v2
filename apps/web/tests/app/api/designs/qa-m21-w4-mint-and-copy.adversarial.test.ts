// M21 W4, QA. The consumer organization's mint and account copy, under what the implementer's worlds cannot show:
// the session store, the allowance store and the source read all answer for the organization they are asked for, and the
// test records which one that was. Their own worlds hand every caller the one store.
//
// What is proved here is the route's wiring over a fake that spends atomically, as the real statement does
// (`insert … on conflict do update … where used < figure`). Whether two real connections cannot both spend the last unit
// is the statement's property; it needs the live file and is not proved here.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import {
  DailyAllowanceStoreError,
  type OrganizationId,
} from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getRateLimitStore } from "@/lib/server/rate-limit/rate-limit-store-instance";

import {
  accountRequest,
  freshOrganizationAwareAccountWorld,
  seedSignedInAccountOf,
  type OrganizationAwareAccountWorld,
  type OrganizationSignedInAccount,
} from "../../../support/account-world";
import {
  FIGURE_VARIABLE,
  NOON_UTC_MS,
} from "../../../support/consumer-mint-world";
import {
  CONSUMER,
  LEMNARIA,
  directoryWithFallback,
} from "../../../lib/server/organization/directory-for-tests";
import {
  serveRequestsAsConsumerOrganization,
  serveRequestsFrom,
  useOrganizationDirectory,
  type ConsumerStores,
} from "../../../support/request-world";

const trace = vi.hoisted(() => ({
  minted: [] as { organization: number; accountId?: string }[],
  existenceReads: [] as { organization: number; accountId: string }[],
  accounts: undefined as unknown as {
    storesOf: (organization: OrganizationId) => {
      kitchens: { held: (id: string) => HeldKitchen | undefined };
    };
  },
}));
interface HeldKitchen {
  organizationId: number;
  accountId: string;
  hiddenAt: Date | undefined;
  deletedAt: Date | undefined;
  design: Design;
}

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
vi.mock("@/lib/server/price-dashboard/new-kitchen-defaults", () => ({
  readNewKitchenDefaults: () => Promise.resolve({}),
}));
vi.mock("@/lib/server/repository", () => ({
  getRepository: (organization: OrganizationId) => ({
    mint: (request: { accountId?: string }) => {
      trace.minted.push({
        organization,
        ...(request.accountId === undefined
          ? {}
          : { accountId: request.accountId }),
      });
      return Promise.resolve({
        id: `design-${String(trace.minted.length)}`,
        revision: "1",
      });
    },
  }),
  getEditableDesignRepository: (organization: OrganizationId) => ({
    loadEditable: ({
      id,
      credential,
    }: {
      id: string;
      credential: { kind: string; accountId?: string };
    }) => {
      trace.existenceReads.push({
        organization,
        accountId: credential.accountId ?? "",
      });
      const held = trace.accounts.storesOf(organization).kitchens.held(id);
      const isReadable =
        held !== undefined &&
        held.organizationId === organization &&
        credential.kind === "account" &&
        held.accountId === credential.accountId &&
        held.hiddenAt === undefined &&
        held.deletedAt === undefined;
      return Promise.resolve(
        isReadable
          ? { kind: "found", design: held.design, revision: "1", isSent: false }
          : { kind: "none" },
      );
    },
  }),
}));

const { POST: MINT } = await import("../../../../src/app/api/designs/route");
const { POST: COPY } = await import(
  "../../../../src/app/api/account/kitchens/[id]/duplicate/route"
);

const SESSION_COOKIE = "__Host-lemnaria_session";
const MIDNIGHT_MS = Date.parse("2026-12-27T00:00:00.000Z");
const TODAY = "2026-12-26";
const TOMORROW = "2026-12-27";

const consoleLines = {} as Record<
  "error" | "warn" | "info" | "log",
  ReturnType<typeof vi.spyOn>
>;
let stores: ConsumerStores;
let accounts: OrganizationAwareAccountWorld;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON_UTC_MS);
  vi.stubEnv(FIGURE_VARIABLE, "1");
  trace.minted.length = 0;
  trace.existenceReads.length = 0;
  stores = serveRequestsAsConsumerOrganization();
  accounts = freshOrganizationAwareAccountWorld([CONSUMER.id, LEMNARIA.id]);
  trace.accounts = accounts;
  admitEveryBucket();
  for (const level of ["error", "warn", "info", "log"] as const) {
    consoleLines[level] = vi
      .spyOn(console, level)
      .mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

function admitEveryBucket(): void {
  vi.spyOn(getRateLimitStore(CONSUMER.id), "recordHits").mockImplementation(
    (buckets) => Promise.resolve(buckets.map(() => 1)),
  );
}

function mintRequest(cookie?: string, headers: Record<string, string> = {}) {
  return new NextRequest("https://consumer.example/api/designs", {
    method: "POST",
    headers: {
      "sec-fetch-site": "same-origin",
      ...(cookie === undefined ? {} : { cookie }),
      ...headers,
    },
  });
}

function copyRequest(id: string, cookie: string) {
  return accountRequest(`/api/account/kitchens/${id}/duplicate`, {
    method: "POST",
    json: { name: "Copy of it" },
    cookie,
  });
}

function copy(id: string, cookie: string): Promise<Response> {
  return COPY(copyRequest(id, cookie), { params: Promise.resolve({ id }) });
}

function client(email: string): Promise<OrganizationSignedInAccount> {
  return seedSignedInAccountOf(CONSUMER.id, email);
}

function ownKitchen(accountId: string, id: string): string {
  accounts.storesOf(CONSUMER.id).kitchens.seed({
    id,
    accountId,
    design: KITCHEN_L_DESIGN,
  });
  return id;
}

const KITCHEN_ID_A = "aaaaaaaaaaaaaaaaaaaaa";
const KITCHEN_ID_B = "bbbbbbbbbbbbbbbbbbbbb";

function usedToday(accountId: string, day = TODAY): Promise<number> {
  return stores.dailyAllowanceStore.usedOn({ accountId, day });
}

describe("mints and copies made at the same instant, at figure 1", () => {
  it("lets exactly one of six parallel mints by one account through, and stores one row", async () => {
    const holder = await client("one@example.test");

    const answers = await Promise.all(
      Array.from({ length: 6 }, () => MINT(mintRequest(holder.cookie))),
    );

    expect(answers.map(({ status }) => status).sort()).toEqual([
      201, 429, 429, 429, 429, 429,
    ]);
    expect(trace.minted).toEqual([
      { organization: CONSUMER.id, accountId: holder.accountId },
    ]);
    expect(await usedToday(holder.accountId)).toBe(1);
  });

  it.each([2, 3, 5])(
    "lets exactly the figure of eight parallel mints through at figure %i",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, String(figure));
      const holder = await client("many@example.test");

      const answers = await Promise.all(
        Array.from({ length: 8 }, () => MINT(mintRequest(holder.cookie))),
      );

      expect(answers.filter(({ status }) => status === 201)).toHaveLength(
        figure,
      );
      expect(trace.minted).toHaveLength(figure);
      expect(await usedToday(holder.accountId)).toBe(figure);
    },
  );

  it("counts two accounts' days apart under parallel mints", async () => {
    const first = await client("first@example.test");
    const second = await client("second@example.test");

    const answers = await Promise.all([
      MINT(mintRequest(first.cookie)),
      MINT(mintRequest(second.cookie)),
      MINT(mintRequest(first.cookie)),
      MINT(mintRequest(second.cookie)),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([
      201, 201, 429, 429,
    ]);
    expect(trace.minted.map(({ accountId }) => accountId).sort()).toEqual(
      [first.accountId, second.accountId].sort(),
    );
  });

  it("lets exactly one of a mint and a copy through when both are made at once", async () => {
    const holder = await client("both@example.test");
    ownKitchen(holder.accountId, KITCHEN_ID_A);

    const [minted, copied] = await Promise.all([
      MINT(mintRequest(holder.cookie)),
      copy(KITCHEN_ID_A, holder.cookie),
    ]);

    expect([minted.status, copied.status].sort()).toEqual([201, 429]);
    expect(await usedToday(holder.accountId)).toBe(1);
  });

  it("lets exactly one of two copies of two kitchens through", async () => {
    const holder = await client("copies@example.test");
    ownKitchen(holder.accountId, KITCHEN_ID_A);
    ownKitchen(holder.accountId, KITCHEN_ID_B);

    const answers = await Promise.all([
      copy(KITCHEN_ID_A, holder.cookie),
      copy(KITCHEN_ID_B, holder.cookie),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([201, 429]);
  });
});

describe("the one clock of a request", () => {
  /** A clock that moves a millisecond with every read, from `startMs`. */
  function tickingClockFrom(startMs: number): void {
    let now = startMs;
    vi.spyOn(Date, "now").mockImplementation(() => now++);
  }

  it.each(Array.from({ length: 60 }, (_, offset) => offset))(
    "gives a refusal the day key's wait and spends on the day it names, when the clock runs through midnight %i ms in",
    async (offset) => {
      const holder = await client(`tick${String(offset)}@example.test`);
      await stores.dailyAllowanceStore.spendOne({
        accountId: holder.accountId,
        day: TODAY,
        figure: 1,
      });
      tickingClockFrom(MIDNIGHT_MS - 30 + offset);

      const answer = await MINT(mintRequest(holder.cookie));

      const spentTomorrow = await usedToday(holder.accountId, TOMORROW);
      expect(await usedToday(holder.accountId)).toBe(1);
      if (answer.status === 429) {
        expect(spentTomorrow).toBe(0);
        expect(answer.headers.get("Retry-After")).toBe("1");
      } else {
        expect(answer.status).toBe(201);
        expect(spentTomorrow).toBe(1);
      }
    },
  );

  it("starts a new day for a copy exactly at midnight and not a millisecond before", async () => {
    const holder = await client("copyday@example.test");
    ownKitchen(holder.accountId, KITCHEN_ID_A);
    await stores.dailyAllowanceStore.spendOne({
      accountId: holder.accountId,
      day: TODAY,
      figure: 1,
    });

    vi.setSystemTime(MIDNIGHT_MS - 1);
    const before = await copy(KITCHEN_ID_A, holder.cookie);
    vi.setSystemTime(MIDNIGHT_MS);
    const after = await copy(KITCHEN_ID_A, holder.cookie);

    expect([before.status, after.status]).toEqual([429, 201]);
    expect(before.headers.get("Retry-After")).toBe("1");
  });
});

describe("a figure that changes during the day", () => {
  it("refuses the next mint when the figure is lowered below what the day already spent, and keeps the count", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "3");
    const holder = await client("lowered@example.test");
    await MINT(mintRequest(holder.cookie));
    await MINT(mintRequest(holder.cookie));

    vi.stubEnv(FIGURE_VARIABLE, "1");
    const refused = await MINT(mintRequest(holder.cookie));
    vi.stubEnv(FIGURE_VARIABLE, "0");
    const refusedAtZero = await MINT(mintRequest(holder.cookie));
    vi.stubEnv(FIGURE_VARIABLE, "3");
    const allowed = await MINT(mintRequest(holder.cookie));

    expect([refused.status, refusedAtZero.status, allowed.status]).toEqual([
      429, 429, 201,
    ]);
    expect(await usedToday(holder.accountId)).toBe(3);
  });

  it("lets a raised figure admit a second mint the same day", async () => {
    const holder = await client("raised@example.test");
    const first = await MINT(mintRequest(holder.cookie));
    vi.stubEnv(FIGURE_VARIABLE, "2");
    const second = await MINT(mintRequest(holder.cookie));

    expect([first.status, second.status]).toEqual([201, 201]);
  });

  it("refuses the first mint and the first copy at figure 0, writes no usage row, and tells the wait", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "0");
    const holder = await client("zero@example.test");
    ownKitchen(holder.accountId, KITCHEN_ID_A);

    const mint = await MINT(mintRequest(holder.cookie));
    const copied = await copy(KITCHEN_ID_A, holder.cookie);

    expect([mint.status, copied.status]).toEqual([429, 429]);
    expect(mint.headers.get("Retry-After")).toBe("43200");
    expect(copied.headers.get("Retry-After")).toBe("43200");
    expect(await usedToday(holder.accountId)).toBe(0);
    expect(trace.minted).toEqual([]);
  });
});

describe("the session a consumer mint and copy are judged by", () => {
  it("answers 401 to a revoked session and spends nothing", async () => {
    const holder = await client("revoked@example.test");
    await accounts.storesOf(CONSUMER.id).sessions.revoke(holder.tokenHash);

    const answer = await MINT(mintRequest(holder.cookie));

    expect(answer.status).toBe(401);
    expect(await usedToday(holder.accountId)).toBe(0);
    expect(trace.minted).toEqual([]);
    expect(answer.headers.getSetCookie()).toEqual([]);
  });

  it("answers 401 to a session that has expired by the database's clock", async () => {
    const holder = await client("expired@example.test");
    accounts.advance(31 * 24 * 60 * 60 * 1000);

    const mint = await MINT(mintRequest(holder.cookie));

    expect(mint.status).toBe(401);
    expect(await usedToday(holder.accountId)).toBe(0);
  });

  it("answers 401 to a live session of the other organization's account, asks this organization's store, and spends nothing", async () => {
    const foreign = await seedSignedInAccountOf(
      LEMNARIA.id,
      "foreign@example.test",
    );

    const mint = await MINT(mintRequest(foreign.cookie));

    expect(mint.status).toBe(401);
    expect(new Set(accounts.asked.sessions)).toEqual(new Set([CONSUMER.id]));
    expect(await usedToday(foreign.accountId)).toBe(0);
    expect(trace.minted).toEqual([]);
  });

  it("answers 401 to the other organization's session on the copy route as well, asking nothing about the kitchen", async () => {
    const foreign = await seedSignedInAccountOf(
      LEMNARIA.id,
      "foreign@example.test",
    );

    const answer = await copy(KITCHEN_ID_A, foreign.cookie);

    expect(answer.status).toBe(401);
    expect(trace.existenceReads).toEqual([]);
  });

  it("spends for, and stores, exactly one of two accounts' sessions whichever order the cookies come in, the same one it spends for", async () => {
    const first = await client("cookie-one@example.test");
    const second = await client("cookie-two@example.test");
    const spenders: string[] = [];

    for (const header of [
      `${first.cookie}; ${second.cookie}`,
      `${second.cookie}; ${first.cookie}`,
    ]) {
      trace.minted.length = 0;
      stores.dailyAllowanceTables.rowsByKey.clear();
      const before = await Promise.all(
        [first, second].map((holder) => usedToday(holder.accountId)),
      );

      const answer = await MINT(mintRequest(header));

      const spends = await Promise.all(
        [first, second].map((holder) => usedToday(holder.accountId)),
      );
      expect(before).toEqual([0, 0]);
      expect(answer.status).toBe(201);
      expect(spends.reduce((sum, used) => sum + used, 0)).toBe(1);
      const spender = [first, second][spends.indexOf(1)]?.accountId;
      expect(trace.minted).toEqual([
        { organization: CONSUMER.id, accountId: spender },
      ]);
      spenders.push(spender ?? "");
    }

    expect(new Set(spenders).size).toBe(2);
  });

  it("answers the same 401 whether the cookie names no session, a revoked one, or none at all", async () => {
    const revoked = await client("gone@example.test");
    await accounts.storesOf(CONSUMER.id).sessions.revoke(revoked.tokenHash);

    const answers = await Promise.all([
      MINT(mintRequest(undefined)),
      MINT(mintRequest(`${SESSION_COOKIE}=${"x".repeat(43)}`)),
      MINT(mintRequest(revoked.cookie)),
    ]);
    const bodies = await Promise.all(answers.map((answer) => answer.text()));

    expect(answers.map(({ status }) => status)).toEqual([401, 401, 401]);
    expect(new Set(bodies).size).toBe(1);
  });
});

describe("the source a copy is spent for", () => {
  it("is read in the consumer organization and under the session's own account", async () => {
    const holder = await client("source@example.test");
    ownKitchen(holder.accountId, KITCHEN_ID_A);

    const answer = await copy(KITCHEN_ID_A, holder.cookie);

    expect(answer.status).toBe(201);
    expect(trace.existenceReads).toEqual([
      { organization: CONSUMER.id, accountId: holder.accountId },
    ]);
  });

  it("answers 404 for another account's kitchen and spends nothing", async () => {
    const owner = await client("owner@example.test");
    const other = await client("other@example.test");
    ownKitchen(owner.accountId, KITCHEN_ID_A);

    const answer = await copy(KITCHEN_ID_A, other.cookie);

    expect(answer.status).toBe(404);
    expect(await usedToday(other.accountId)).toBe(0);
    expect(await usedToday(owner.accountId)).toBe(0);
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
      vi.spyOn(getRateLimitStore(LEMNARIA.id), "recordHits").mockImplementation(
        (buckets) => Promise.resolve(buckets.map(() => 1)),
      );

      const answer = await MINT(mintRequest(undefined));

      expect(answer.status).toBe(201);
      expect(trace.minted).toEqual([{ organization: LEMNARIA.id }]);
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
    vi.spyOn(getRateLimitStore(LEMNARIA.id), "recordHits").mockImplementation(
      (buckets) => Promise.resolve(buckets.map(() => 1)),
    );

    const first = await MINT(mintRequest(holder.cookie));
    const second = await MINT(mintRequest(holder.cookie));

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(trace.minted.map(({ accountId }) => accountId)).toEqual([
      holder.accountId,
      holder.accountId,
    ]);
  });
});

describe("what a refusal writes down", () => {
  it("names neither the account, the session value, the address nor the kitchen in any log line of a refused or failed mint and copy", async () => {
    const holder = await client("private-person@example.test");
    ownKitchen(holder.accountId, KITCHEN_ID_A);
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
      Object.values(consoleLines).flatMap((spy) => spy.mock.calls),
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
    const holder = await client("headers@example.test");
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
