// M21 W4, QA. The consumer organization's mint and account copy made at the same instant, across a UTC midnight, and
// with a figure that changes under them. Every store answers for the organization it is asked for and the test records
// which one that was (`support/qa-m21-w4-organization-aware-world.ts`), where the shared worlds hand every caller the one
// store.
//
// What is proved here is the route's wiring over a fake that spends atomically, as the real statement does
// (`insert … on conflict do update … where used < figure`). Whether two real connections cannot both spend the last unit
// is the statement's property; it needs the live file and is not proved here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONSUMER } from "../../../lib/server/organization/directory-for-tests";
import { copyRequest, paramsOf } from "../../../support/consumer-copy-world";
import {
  FIGURE_VARIABLE,
  mintRequest,
} from "../../../support/consumer-mint-world";
import {
  KITCHEN_ID_A,
  KITCHEN_ID_B,
  TODAY,
  TOMORROW,
  awareTrace,
  clientOf,
  seedKitchenOf,
  startOrganizationAwareConsumerWorld,
  usedOnDay,
  type OrganizationAwareConsumerWorld,
} from "../../../support/qa-m21-w4-organization-aware-world";
import {} from "../../../support/request-world";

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

const MIDNIGHT_MS = Date.parse("2026-12-27T00:00:00.000Z");

describe("mints and copies made at the same instant, at figure 1", () => {
  it("lets exactly one of six parallel mints by one account through, and stores one row", async () => {
    const holder = await clientOf("one@example.test");

    const answers = await Promise.all(
      Array.from({ length: 6 }, () => MINT(mintRequest(holder.cookie))),
    );

    expect(answers.map(({ status }) => status).sort()).toEqual([
      201, 429, 429, 429, 429, 429,
    ]);
    expect(awareTrace.minted).toEqual([
      { organization: CONSUMER.id, accountId: holder.accountId },
    ]);
    expect(await usedOnDay(stores, holder.accountId)).toBe(1);
  });

  it.each([2, 3, 5])(
    "lets exactly the figure of eight parallel mints through at figure %i",
    async (figure) => {
      vi.stubEnv(FIGURE_VARIABLE, String(figure));
      const holder = await clientOf("many@example.test");

      const answers = await Promise.all(
        Array.from({ length: 8 }, () => MINT(mintRequest(holder.cookie))),
      );

      expect(answers.filter(({ status }) => status === 201)).toHaveLength(
        figure,
      );
      expect(awareTrace.minted).toHaveLength(figure);
      expect(await usedOnDay(stores, holder.accountId)).toBe(figure);
    },
  );

  it("counts two accounts' days apart under parallel mints", async () => {
    const first = await clientOf("first@example.test");
    const second = await clientOf("second@example.test");

    const answers = await Promise.all([
      MINT(mintRequest(first.cookie)),
      MINT(mintRequest(second.cookie)),
      MINT(mintRequest(first.cookie)),
      MINT(mintRequest(second.cookie)),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([
      201, 201, 429, 429,
    ]);
    expect(awareTrace.minted.map(({ accountId }) => accountId).sort()).toEqual(
      [first.accountId, second.accountId].sort(),
    );
  });

  it("lets exactly one of a mint and a copy through when both are made at once", async () => {
    const holder = await clientOf("both@example.test");
    seedKitchenOf(accounts, holder.accountId, KITCHEN_ID_A);

    const [minted, copied] = await Promise.all([
      MINT(mintRequest(holder.cookie)),
      copy(KITCHEN_ID_A, holder.cookie),
    ]);

    expect([minted.status, copied.status].sort()).toEqual([201, 429]);
    expect(await usedOnDay(stores, holder.accountId)).toBe(1);
  });

  it("lets exactly one of two copies of two kitchens through", async () => {
    const holder = await clientOf("copies@example.test");
    seedKitchenOf(accounts, holder.accountId, KITCHEN_ID_A);
    seedKitchenOf(accounts, holder.accountId, KITCHEN_ID_B);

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
      const holder = await clientOf(`tick${String(offset)}@example.test`);
      await stores.dailyAllowanceStore.spendOne({
        accountId: holder.accountId,
        day: TODAY,
        figure: 1,
      });
      tickingClockFrom(MIDNIGHT_MS - 30 + offset);

      const answer = await MINT(mintRequest(holder.cookie));

      const spentTomorrow = await usedOnDay(stores, holder.accountId, TOMORROW);
      expect(await usedOnDay(stores, holder.accountId)).toBe(1);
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
    const holder = await clientOf("copyday@example.test");
    seedKitchenOf(accounts, holder.accountId, KITCHEN_ID_A);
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
    const holder = await clientOf("lowered@example.test");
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
    expect(await usedOnDay(stores, holder.accountId)).toBe(3);
  });

  it("lets a raised figure admit a second mint the same day", async () => {
    const holder = await clientOf("raised@example.test");
    const first = await MINT(mintRequest(holder.cookie));
    vi.stubEnv(FIGURE_VARIABLE, "2");
    const second = await MINT(mintRequest(holder.cookie));

    expect([first.status, second.status]).toEqual([201, 201]);
  });

  it("refuses the first mint and the first copy at figure 0, writes no usage row, and tells the wait", async () => {
    vi.stubEnv(FIGURE_VARIABLE, "0");
    const holder = await clientOf("zero@example.test");
    seedKitchenOf(accounts, holder.accountId, KITCHEN_ID_A);

    const mint = await MINT(mintRequest(holder.cookie));
    const copied = await copy(KITCHEN_ID_A, holder.cookie);

    expect([mint.status, copied.status]).toEqual([429, 429]);
    expect(mint.headers.get("Retry-After")).toBe("43200");
    expect(copied.headers.get("Retry-After")).toBe("43200");
    expect(await usedOnDay(stores, holder.accountId)).toBe(0);
    expect(awareTrace.minted).toEqual([]);
  });
});
