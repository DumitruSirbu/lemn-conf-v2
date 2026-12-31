import {
  createMockPaymentProvider,
  findCreditPackProblems,
  findRoutingTableProblems,
  routePayment,
  type CreditPack,
  type PaymentGateway,
  type RoutingRow,
} from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import {
  assertUsablePaymentOffer,
  InvalidPaymentConfigurationError,
  L5_ROUTING_TABLE,
  PLACEHOLDER_CREDIT_PACKS,
  type PaymentConfigurationProblem,
} from "@/lib/server/payments/payment-configuration";

const mockGateway = createMockPaymentProvider({
  sign: () => "",
  nextPaymentId: () => "",
}).gateway;
const realGateway: PaymentGateway = { ...mockGateway, provider: "maib" };
const adapters = [mockGateway, realGateway];

const realRow: RoutingRow = {
  line: "consumer-credits",
  country: "MD",
  provider: "maib",
};
const realPack: CreditPack = {
  id: "pack-10",
  credits: 10,
  money: { amountMinor: 700, currency: "EUR" },
};

function problemsOf(offer: {
  table?: readonly RoutingRow[];
  packs?: readonly CreditPack[];
}): readonly PaymentConfigurationProblem[] {
  try {
    assertUsablePaymentOffer({
      table: L5_ROUTING_TABLE,
      packs: PLACEHOLDER_CREDIT_PACKS,
      adapters,
      ...offer,
    });
  } catch (error) {
    if (error instanceof InvalidPaymentConfigurationError) {
      return error.problems;
    }
    throw error;
  }
  return [];
}

describe("the shipped L5 configuration", () => {
  it("has no problem of table or packs", () => {
    expect(
      findRoutingTableProblems({
        table: L5_ROUTING_TABLE,
        adapters: [mockGateway],
      }),
    ).toEqual([]);
    expect(findCreditPackProblems(PLACEHOLDER_CREDIT_PACKS)).toEqual([]);
    expect(problemsOf({})).toEqual([]);
  });

  it("routes consumer credits of any country to the mock and no other line", () => {
    const routing = { table: L5_ROUTING_TABLE, adapters: [mockGateway] };

    expect(
      routePayment({ line: "consumer-credits", country: "MD" }, routing),
    ).toEqual({ ok: true, adapter: mockGateway });
    expect(
      routePayment({ line: "b2b-subscription", country: "MD" }, routing),
    ).toEqual({ ok: false, code: "NO_ROUTE" });
  });

  it("sells report 02's three placeholder packs, every id marked as one", () => {
    expect(PLACEHOLDER_CREDIT_PACKS).toEqual(
      [
        [10, 500],
        [30, 1200],
        [75, 2500],
      ].map(([credits, amountMinor]) => ({
        id: `placeholder-${String(credits)}`,
        credits,
        money: { amountMinor, currency: "USD" },
      })),
    );
  });
});

describe("an offer with a problem", () => {
  it("names the routing row of a bad row", () => {
    const table = [...L5_ROUTING_TABLE, { ...realRow, country: "md" }];

    expect(problemsOf({ table, packs: [realPack] })).toEqual([
      { code: "INVALID_COUNTRY", rowIndex: 1 },
    ]);
  });

  it("names a bad pack by its index and never by its configured id", () => {
    const packs = [realPack, { ...realPack, id: "SENTINEL", credits: 0 }];

    expect(() => {
      assertUsablePaymentOffer({ table: [], adapters, packs });
    }).toThrow("INVALID_ID at credit pack 1; INVALID_CREDITS at credit pack 1");
    expect(JSON.stringify(problemsOf({ packs }))).not.toContain("SENTINEL");
  });

  it("refuses an offer with no pack", () => {
    expect(problemsOf({ packs: [] })).toEqual([{ code: "NO_PACKS" }]);
  });

  it("raises only the named error when a list reports a length no array has", () => {
    const endless = new Proxy<RoutingRow[]>([], {
      get: (target, name) =>
        name === "length" ? Infinity : (Reflect.get(target, name) as unknown),
    });

    expect(() => {
      assertUsablePaymentOffer({
        table: endless,
        adapters,
        packs: PLACEHOLDER_CREDIT_PACKS,
      });
    }).toThrow(InvalidPaymentConfigurationError);
  });

  it("raises only the named error when a list, or a read of its index, raises", () => {
    const { proxy, revoke } = Proxy.revocable<RoutingRow[]>([], {});
    revoke();
    const raisingAtIndex = Object.defineProperty([] as RoutingRow[], 0, {
      get: () => {
        throw new Error("SENTINEL");
      },
    });

    for (const table of [proxy, raisingAtIndex]) {
      expect(() => {
        assertUsablePaymentOffer({
          table,
          adapters,
          packs: PLACEHOLDER_CREDIT_PACKS,
        });
      }).toThrow(InvalidPaymentConfigurationError);
    }
  });
});

describe("placeholder packs", () => {
  it("are refused beside a row naming a provider other than the mock", () => {
    const table = [...L5_ROUTING_TABLE, realRow];

    expect(problemsOf({ table })).toEqual([
      { code: "PLACEHOLDER_PACKS_WITH_REAL_PROVIDER", rowIndex: 1 },
    ]);
  });

  it("are refused when one of them sits among real packs", () => {
    const packs = [realPack, ...PLACEHOLDER_CREDIT_PACKS.slice(0, 1)];

    expect(problemsOf({ table: [realRow], packs })).toEqual([
      { code: "PLACEHOLDER_PACKS_WITH_REAL_PROVIDER", rowIndex: 0 },
    ]);
  });

  it("are refused for an unknown real provider too, not only reported unknown", () => {
    const table = [{ ...realRow, provider: "polar" }];

    expect(problemsOf({ table }).map(({ code }) => code)).toEqual([
      "PLACEHOLDER_PACKS_WITH_REAL_PROVIDER",
      "UNKNOWN_PROVIDER",
    ]);
  });

  it("leave a real provider with real packs alone", () => {
    expect(problemsOf({ table: [realRow], packs: [realPack] })).toEqual([]);
  });
});
