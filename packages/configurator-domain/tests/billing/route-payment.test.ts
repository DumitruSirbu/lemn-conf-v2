import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  ANY_COUNTRY,
  createMockPaymentProvider,
  findRoutingTableProblems,
  REVENUE_LINES,
  routePayment,
  type PaymentGateway,
  type PaymentRouting,
  type ProviderCapabilities,
  type RevenueLine,
  type RouteRequest,
  type RoutingRow,
} from "../../src/index.js";

const mockGateway = createMockPaymentProvider({
  sign: (body) => body,
  nextPaymentId: () => "pay_1",
}).gateway;

function adapterDouble(
  provider: string,
  capabilities: Partial<ProviderCapabilities> = {},
): PaymentGateway {
  return {
    ...mockGateway,
    provider,
    capabilities: { ...mockGateway.capabilities, ...capabilities },
  };
}

const local = adapterDouble("local", { merchantOfRecord: false });
const abroad = adapterDouble("abroad", { merchantOfRecord: false });
const merchant = adapterDouble("merchant", { merchantOfRecord: true });
const creditsOnlyMerchant = adapterDouble("credits-merchant", {
  merchantOfRecord: true,
  revenueLines: ["consumer-credits"],
});
const creditsOnly = adapterDouble("credits-only", {
  revenueLines: ["consumer-credits"],
});
const adapters = [
  local,
  abroad,
  merchant,
  creditsOnlyMerchant,
  creditsOnly,
] as const;

function row(line: RevenueLine, country: string, provider: string): RoutingRow {
  return { line, country, provider };
}

function routing(...table: RoutingRow[]): PaymentRouting {
  return { table, adapters };
}

const LINES_CLOSED_TO_MERCHANTS = ["lead-fee", "featured-placement"] as const;
const LINES_OPEN_TO_MERCHANTS = [
  "consumer-credits",
  "b2b-subscription",
] as const;

const countryCode = fc.stringMatching(/^[A-Z]{2}$/);
const rowCountry = fc.oneof(fc.constant(ANY_COUNTRY), countryCode);

describe("routePayment: the merchant-of-record rule", () => {
  propertyTest.prop([
    fc.constantFrom(...LINES_CLOSED_TO_MERCHANTS),
    rowCountry,
    countryCode,
  ])(
    "refuses a lead fee or featured placement to a merchant of record that declares the line",
    (line, country, anyRequestCountry) => {
      const requestCountry =
        country === ANY_COUNTRY ? anyRequestCountry : country;
      const table = routing(row(line, country, "merchant"));

      expect(routePayment({ line, country: requestCountry }, table)).toEqual({
        ok: false,
        code: "MERCHANT_OF_RECORD_FORBIDDEN",
      });
      expect(findRoutingTableProblems(table)).toEqual([
        { code: "MERCHANT_OF_RECORD_FORBIDDEN", rowIndex: 0 },
      ]);
    },
  );

  it.each(LINES_CLOSED_TO_MERCHANTS)(
    "routes %s to an adapter that is not a merchant of record",
    (line) => {
      const table = routing(row(line, "MD", "local"));

      expect(routePayment({ line, country: "MD" }, table)).toEqual({
        ok: true,
        adapter: local,
      });
      expect(findRoutingTableProblems(table)).toEqual([]);
    },
  );

  it.each(LINES_OPEN_TO_MERCHANTS)(
    "routes %s to a merchant of record that declares it",
    (line) => {
      const table = routing(row(line, "MD", "merchant"));

      expect(routePayment({ line, country: "MD" }, table)).toEqual({
        ok: true,
        adapter: merchant,
      });
      expect(findRoutingTableProblems(table)).toEqual([]);
    },
  );

  it.each(
    LINES_CLOSED_TO_MERCHANTS.flatMap((line) =>
      [undefined, null, 0, "", "false"].map((declared) => ({ line, declared })),
    ),
  )(
    "refuses $line to an adapter whose merchantOfRecord is $declared",
    ({ line, declared }) => {
      const unsure = adapterDouble("unsure", {
        merchantOfRecord: declared as unknown as boolean,
      });
      const table = {
        table: [row(line, "MD", "unsure")],
        adapters: [unsure],
      };

      expect(routePayment({ line, country: "MD" }, table)).toEqual({
        ok: false,
        code: "MERCHANT_OF_RECORD_FORBIDDEN",
      });
      expect(findRoutingTableProblems(table)).toEqual([
        { code: "MERCHANT_OF_RECORD_FORBIDDEN", rowIndex: 0 },
      ]);
    },
  );

  it("names the merchant-of-record rule before the undeclared line", () => {
    const table = routing(row("lead-fee", "MD", "credits-merchant"));

    expect(routePayment({ line: "lead-fee", country: "MD" }, table)).toEqual({
      ok: false,
      code: "MERCHANT_OF_RECORD_FORBIDDEN",
    });
    expect(findRoutingTableProblems(table)).toEqual([
      { code: "MERCHANT_OF_RECORD_FORBIDDEN", rowIndex: 0 },
    ]);
  });
});

describe("routePayment: resolution", () => {
  const request: RouteRequest = { line: "consumer-credits", country: "MD" };
  const anyRow = row("consumer-credits", ANY_COUNTRY, "abroad");

  it.each([
    ["before", [row("consumer-credits", "MD", "local"), anyRow]],
    ["after", [anyRow, row("consumer-credits", "MD", "local")]],
  ])(
    "prefers the exact country row listed %s the catch-all one",
    (_position, table) => {
      expect(routePayment(request, routing(...table))).toEqual({
        ok: true,
        adapter: local,
      });
    },
  );

  it("uses the catch-all row for a country with no row of its own", () => {
    const table = routing(row("consumer-credits", "MD", "local"), anyRow);

    expect(routePayment({ ...request, country: "RO" }, table)).toEqual({
      ok: true,
      adapter: abroad,
    });
  });

  it.each([
    ["an empty table", []],
    ["rows for another country", [row("consumer-credits", "RO", "local")]],
    ["rows for another line", [row("lead-fee", ANY_COUNTRY, "local")]],
  ])("answers NO_ROUTE and no provider for %s", (_label, table) => {
    expect(routePayment(request, routing(...table))).toEqual({
      ok: false,
      code: "NO_ROUTE",
    });
  });

  it("does not fall back to the catch-all row when the exact row names an unknown provider", () => {
    const table = routing(row("consumer-credits", "MD", "nobody"), anyRow);

    expect(routePayment(request, table)).toEqual({
      ok: false,
      code: "UNKNOWN_PROVIDER",
    });
    expect(findRoutingTableProblems(table)).toEqual([
      { code: "UNKNOWN_PROVIDER", rowIndex: 0 },
    ]);
  });

  it.each([
    ["lead-fee", "merchant", "MERCHANT_OF_RECORD_FORBIDDEN"],
    ["b2b-subscription", "credits-only", "LINE_NOT_ALLOWED"],
  ] as const)(
    "does not fall back to the catch-all row when the exact %s row is refused",
    (line, provider, code) => {
      const table = routing(
        row(line, "MD", provider),
        row(line, ANY_COUNTRY, "local"),
      );

      expect(routePayment({ line, country: "MD" }, table)).toEqual({
        ok: false,
        code,
      });
    },
  );

  it("refuses a line the adapter does not declare", () => {
    const table = routing(row("b2b-subscription", "MD", "credits-only"));
    const subscription = { line: "b2b-subscription", country: "MD" } as const;

    expect(routePayment(subscription, table)).toEqual({
      ok: false,
      code: "LINE_NOT_ALLOWED",
    });
    expect(findRoutingTableProblems(table)).toEqual([
      { code: "LINE_NOT_ALLOWED", rowIndex: 0 },
    ]);
  });

  it.each([
    ["an unknown line", { line: "donation", country: "MD" }],
    ["the catch-all country", { line: "consumer-credits", country: "*" }],
    ["a lower-case country", { line: "consumer-credits", country: "md" }],
    ["a list as country", { line: "consumer-credits", country: ["MD"] }],
    ["no country", { line: "consumer-credits" }],
    ["null", null],
  ])("answers INVALID_REQUEST for %s", (_label, malformed) => {
    const table = routing(anyRow);

    expect(routePayment(malformed as RouteRequest, table)).toEqual({
      ok: false,
      code: "INVALID_REQUEST",
    });
  });

  it("judges the request before it looks for a route", () => {
    const malformed = { line: "donation", country: "MD" } as unknown;

    expect(routePayment(malformed as RouteRequest, routing())).toEqual({
      ok: false,
      code: "INVALID_REQUEST",
    });
  });
});

describe("findRoutingTableProblems", () => {
  it("accepts one row for every declared line, exact and catch-all", () => {
    const table = REVENUE_LINES.flatMap((line) => [
      row(line, ANY_COUNTRY, "local"),
      row(line, "MD", "local"),
    ]);

    expect(findRoutingTableProblems(routing(...table))).toEqual([]);
  });

  it.each(["MD", ANY_COUNTRY])(
    "reports the later of two rows for one line and country %s",
    (country) => {
      const table = routing(
        row("consumer-credits", country, "local"),
        row("consumer-credits", country, "abroad"),
      );

      expect(findRoutingTableProblems(table)).toEqual([
        { code: "DUPLICATE_ROW", rowIndex: 1 },
      ]);
    },
  );

  it.each(["md", "MDA", "", "M1", "**"])(
    "reports the country %j as INVALID_COUNTRY",
    (country) => {
      const table = routing(row("consumer-credits", country, "local"));

      expect(findRoutingTableProblems(table)).toEqual([
        { code: "INVALID_COUNTRY", rowIndex: 0 },
      ]);
    },
  );

  it("reports an unknown line as INVALID_LINE and nothing about its capability", () => {
    const table = routing(row("donation" as RevenueLine, "MD", "local"));

    expect(findRoutingTableProblems(table)).toEqual([
      { code: "INVALID_LINE", rowIndex: 0 },
    ]);
  });

  it("reports every problem of a row that is not an object, and no duplicate", () => {
    const table = routing(null as unknown as RoutingRow, {} as RoutingRow);
    const problemsOfEmptyRow = [
      "INVALID_LINE",
      "INVALID_COUNTRY",
      "UNKNOWN_PROVIDER",
    ];

    expect(findRoutingTableProblems(table)).toEqual(
      [0, 1].flatMap((rowIndex) =>
        problemsOfEmptyRow.map((code) => ({ code, rowIndex })),
      ),
    );
  });
});

describe("routing: only own properties are read", () => {
  const request: RouteRequest = { line: "consumer-credits", country: "MD" };
  const ownRow = row("consumer-credits", "MD", "local");
  const problemsOfEmptyRow = [
    "INVALID_LINE",
    "INVALID_COUNTRY",
    "UNKNOWN_PROVIDER",
  ].map((code) => ({ code, rowIndex: 0 }));

  it("answers INVALID_REQUEST for a request that only inherits its fields", () => {
    const inherited = Object.create(request) as RouteRequest;

    expect(routePayment(inherited, routing(ownRow))).toEqual({
      ok: false,
      code: "INVALID_REQUEST",
    });
  });

  it("reads a row that only inherits its fields as an empty one", () => {
    const table = routing(Object.create(ownRow) as RoutingRow);

    expect(routePayment(request, table)).toEqual({
      ok: false,
      code: "NO_ROUTE",
    });
    expect(findRoutingTableProblems(table)).toEqual(problemsOfEmptyRow);
  });

  it("does not fill a hole from the table's prototype", () => {
    const rows = new Array<RoutingRow>(1);
    Object.setPrototypeOf(
      rows,
      Object.assign(Object.create(Array.prototype) as object, { 0: ownRow }),
    );
    const table = { ...routing(), table: rows };

    expect(routePayment(request, table)).toEqual({
      ok: false,
      code: "NO_ROUTE",
    });
    expect(findRoutingTableProblems(table)).toEqual(problemsOfEmptyRow);
  });
});

describe("routing: a table that is not a list", () => {
  const revoked = Proxy.revocable([], {});
  revoked.revoke();

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a string", "rows"],
    ["a number", 1],
    ["an array-like object", { length: 1, 0: {} }],
    ["a revoked proxy", revoked.proxy],
  ])("is a problem and routes nothing when it is %s", (_label, declared) => {
    const table = { ...routing(), table: declared as unknown as RoutingRow[] };

    expect(findRoutingTableProblems(table)).toEqual([
      { code: "INVALID_TABLE" },
    ]);
    expect(
      routePayment({ line: "consumer-credits", country: "MD" }, table),
    ).toEqual({ ok: false, code: "NO_ROUTE" });
  });
});

describe("routing: revenueLines that is not a list", () => {
  it.each([
    ["undefined", undefined],
    ["null", null],
    ["the line as a string", "consumer-credits"],
    ["an object with includes", { includes: () => true }],
  ])("refuses the line when it is %s", (_label, declared) => {
    const broken = adapterDouble("broken", {
      revenueLines: declared as unknown as RevenueLine[],
    });
    const table = {
      table: [row("consumer-credits", "MD", "broken")],
      adapters: [broken],
    };

    expect(
      routePayment({ line: "consumer-credits", country: "MD" }, table),
    ).toEqual({ ok: false, code: "LINE_NOT_ALLOWED" });
    expect(findRoutingTableProblems(table)).toEqual([
      { code: "LINE_NOT_ALLOWED", rowIndex: 0 },
    ]);
  });
});

describe("routing: a table entry that raises when read", () => {
  it("is reported as an unreadable row and routes nothing", () => {
    const rows = [row("consumer-credits", "MD", "local")];
    Object.defineProperty(rows, 0, {
      get: () => {
        throw new Error("hostile index");
      },
    });
    const table = routing();
    const hostile = { ...table, table: rows };

    expect(
      routePayment({ line: "consumer-credits", country: "MD" }, hostile),
    ).toEqual({ ok: false, code: "NO_ROUTE" });
    expect(findRoutingTableProblems(hostile).map(({ code }) => code)).toEqual([
      "INVALID_LINE",
      "INVALID_COUNTRY",
      "UNKNOWN_PROVIDER",
    ]);
  });
});

describe("routing: a malformed request or row never throws", () => {
  const anythingOr = (...values: readonly string[]): fc.Arbitrary<unknown> =>
    fc.oneof(fc.constantFrom(...values), fc.anything());

  const nearlyRow = fc.oneof(
    fc.anything(),
    fc.record(
      {
        line: anythingOr(...REVENUE_LINES),
        country: anythingOr("MD", ANY_COUNTRY),
        provider: anythingOr("local", "merchant"),
      },
      { requiredKeys: [] },
    ),
  );

  propertyTest.prop([nearlyRow, nearlyRow])(
    "routePayment and findRoutingTableProblems answer for any request and row",
    (request, declaredRow) => {
      const table = routing(declaredRow as RoutingRow);

      expect(() => routePayment(request as RouteRequest, table)).not.toThrow();
      expect(() => findRoutingTableProblems(table)).not.toThrow();
    },
  );

  const providerNames: readonly unknown[] = adapters.map(
    (adapter) => adapter.provider,
  );
  const strangerProvider = fc
    .anything()
    .filter((value) => !providerNames.includes(value));

  propertyTest.prop([fc.constantFrom("MD", ANY_COUNTRY), strangerProvider])(
    "answers UNKNOWN_PROVIDER for a matching row with any other provider value",
    (country, provider) => {
      const declaredRow = { line: "consumer-credits", country, provider };
      const table = routing(declaredRow as RoutingRow);
      const request = { line: "consumer-credits", country: "MD" } as const;

      expect(routePayment(request, table)).toEqual({
        ok: false,
        code: "UNKNOWN_PROVIDER",
      });
      expect(findRoutingTableProblems(table)).toEqual([
        { code: "UNKNOWN_PROVIDER", rowIndex: 0 },
      ]);
    },
  );
});
