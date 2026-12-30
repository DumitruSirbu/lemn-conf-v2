// Adversarial pass over M22 W3a-i routing (§11.2 D5, §11.4 W3a-1 and W3a-1b). It adds what
// `route-payment.test.ts` does not: holes in a table, objects that run code when read (`fc.anything()` never
// generates an accessor), lookalike values, generated multi-row tables against generated adapters, row order,
// and adapters that share a name.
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

const local = adapterDouble("local");
const merchant = adapterDouble("merchant", { merchantOfRecord: true });

const REQUEST: RouteRequest = { line: "consumer-credits", country: "MD" };
const ROW: RoutingRow = { ...REQUEST, provider: "local" };

function routingOf(
  table: readonly unknown[],
  adapters: readonly PaymentGateway[] = [local, merchant],
): PaymentRouting {
  return { table: table as readonly RoutingRow[], adapters };
}

/** A table with a hole at each index no row is given for, as `[rowA, , rowB]` would leave. */
function sparseTable(
  length: number,
  rows: Readonly<Record<number, RoutingRow>>,
): readonly RoutingRow[] {
  const table = new Array<RoutingRow>(length);
  for (const [index, row] of Object.entries(rows)) table[Number(index)] = row;
  return table;
}

describe("routing: a hole in the table is a row that is not an object", () => {
  it("is reported like a null row, not passed as a clean table", () => {
    const holed = findRoutingTableProblems(routingOf(sparseTable(1, {})));

    expect(holed).toEqual(findRoutingTableProblems(routingOf([null])));
  });

  it("is reported when it follows the last row", () => {
    const table = sparseTable(2, { 0: ROW });

    expect(findRoutingTableProblems(routingOf(table))).not.toEqual([]);
  });

  it("does not make routePayment throw when it precedes the matching row", () => {
    const table = sparseTable(2, { 1: ROW });

    expect(() => routePayment(REQUEST, routingOf(table))).not.toThrow();
  });

  it("does not make routePayment throw when no row matches", () => {
    const table = sparseTable(2, { 0: ROW });
    const unmatched: RouteRequest = { line: "lead-fee", country: "MD" };

    expect(() => routePayment(unmatched, routingOf(table))).not.toThrow();
  });

  it("does not make findRoutingTableProblems throw when it precedes a row", () => {
    const table = sparseTable(2, { 1: ROW });

    expect(() => findRoutingTableProblems(routingOf(table))).not.toThrow();
  });
});

function withThrowingGetter(source: object, field: string): unknown {
  return Object.defineProperty({ ...source }, field, {
    get: () => {
      throw new Error("hostile getter");
    },
    enumerable: true,
  });
}

function revokedProxy(): unknown {
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return proxy;
}

// W3a-1b: "Neither function throws for any input". `book-reading.ts` `readDeclared` is the in-repo precedent.
describe("routing: an input that raises when read", () => {
  const hostileRequests: readonly (readonly [string, () => unknown])[] = [
    ["a throwing line", () => withThrowingGetter(REQUEST, "line")],
    ["a throwing country", () => withThrowingGetter(REQUEST, "country")],
    ["a revoked proxy", revokedProxy],
  ];
  const hostileRows: readonly (readonly [string, () => unknown])[] = [
    ["a throwing line", () => withThrowingGetter(ROW, "line")],
    ["a throwing country", () => withThrowingGetter(ROW, "country")],
    ["a throwing provider", () => withThrowingGetter(ROW, "provider")],
    ["a revoked proxy", revokedProxy],
  ];

  it.each(hostileRequests)(
    "routePayment refuses a request with %s instead of throwing",
    (_label, request) => {
      const route = () =>
        routePayment(request() as RouteRequest, routingOf([ROW]));

      expect(route).not.toThrow();
      expect(route().ok).toBe(false);
    },
  );

  it.each(hostileRows)(
    "routePayment does not throw on a row with %s",
    (_label, row) => {
      expect(() => routePayment(REQUEST, routingOf([row()]))).not.toThrow();
    },
  );

  it.each(hostileRows)(
    "findRoutingTableProblems does not throw on a row with %s",
    (_label, row) => {
      expect(() => findRoutingTableProblems(routingOf([row()]))).not.toThrow();
    },
  );
});

// A guard against throwing does not close this one: the request has to be read once and judged on that reading.
describe("routing: a request that answers differently on a later read", () => {
  function changingRequest(leadFeeReads: number): RouteRequest {
    let reads = 0;
    return {
      country: "MD",
      get line(): RevenueLine {
        reads += 1;
        return reads <= leadFeeReads ? "lead-fee" : "consumer-credits";
      },
    };
  }

  it.each([1, 2, 3, 4, 5, 6])(
    "never takes a lead-fee row to a merchant of record when the line changes after %i reads",
    (leadFeeReads) => {
      const table = routingOf([
        { line: "lead-fee", country: "MD", provider: "merchant" },
      ]);

      expect(routePayment(changingRequest(leadFeeReads), table).ok).toBe(false);
    },
  );
});

describe("routing: values that only look right", () => {
  const PROTOTYPE_KEYS = [
    "__proto__",
    "constructor",
    "toString",
    "hasOwnProperty",
    "valueOf",
  ];
  const LOOKALIKE_COUNTRIES: readonly unknown[] = [
    "MD\n",
    "\nMD",
    " MD",
    "MD ",
    "MD\u0000",
    "\u039cD",
    "\uff2d\uff24",
    new String("MD"),
  ];

  it.each(PROTOTYPE_KEYS)("knows no provider named %s", (provider) => {
    const table = routingOf([{ ...ROW, provider }]);

    expect(routePayment(REQUEST, table)).toEqual({
      ok: false,
      code: "UNKNOWN_PROVIDER",
    });
  });

  it.each(PROTOTYPE_KEYS)("knows no revenue line named %s", (line) => {
    const table = routingOf([{ ...ROW, line }]);

    expect(findRoutingTableProblems(table)).toEqual([
      { code: "INVALID_LINE", rowIndex: 0 },
    ]);
    expect(
      routePayment({ ...REQUEST, line: line as RevenueLine }, table),
    ).toEqual({ ok: false, code: "INVALID_REQUEST" });
  });

  it.each(LOOKALIKE_COUNTRIES)(
    "refuses the country %j in a row and in a request",
    (country) => {
      const table = routingOf([{ ...ROW, country }]);
      const request = { ...REQUEST, country: country as string };

      expect(findRoutingTableProblems(table)).toEqual([
        { code: "INVALID_COUNTRY", rowIndex: 0 },
      ]);
      expect(routePayment(request, routingOf([ROW]))).toEqual({
        ok: false,
        code: "INVALID_REQUEST",
      });
    },
  );

  it("routes a null-prototype request and row", () => {
    const request = Object.assign(Object.create(null), REQUEST) as RouteRequest;
    const row = Object.assign(Object.create(null), ROW) as RoutingRow;

    expect(routePayment(request, routingOf([row]))).toEqual({
      ok: true,
      adapter: local,
    });
  });

  it("answers UNKNOWN_PROVIDER when there is no adapter at all", () => {
    expect(routePayment(REQUEST, routingOf([ROW], []))).toEqual({
      ok: false,
      code: "UNKNOWN_PROVIDER",
    });
  });

  it("does not let an adapter's holder widen the revenue lines through the mock", () => {
    const declared = mockGateway.capabilities.revenueLines as RevenueLine[];

    expect(() => declared.push("donation" as RevenueLine)).toThrow(TypeError);
    expect(REVENUE_LINES).toHaveLength(4);
  });
});

describe("routing: several problems and several rows", () => {
  it("reports both later copies of a route declared three times", () => {
    expect(findRoutingTableProblems(routingOf([ROW, ROW, ROW]))).toEqual([
      { code: "DUPLICATE_ROW", rowIndex: 1 },
      { code: "DUPLICATE_ROW", rowIndex: 2 },
    ]);
  });

  it("reports the merchant rule and the duplicate on one row", () => {
    const leadFee: RoutingRow = { ...ROW, line: "lead-fee" };
    const table = routingOf([leadFee, { ...leadFee, provider: "merchant" }]);

    expect(findRoutingTableProblems(table)).toEqual([
      { code: "MERCHANT_OF_RECORD_FORBIDDEN", rowIndex: 1 },
      { code: "DUPLICATE_ROW", rowIndex: 1 },
    ]);
  });

  it("answers LINE_NOT_ALLOWED for a subscription a merchant of record does not declare", () => {
    const narrow = adapterDouble("merchant", {
      merchantOfRecord: true,
      revenueLines: ["consumer-credits"],
    });
    const line: RevenueLine = "b2b-subscription";
    const table = routingOf([{ ...ROW, line, provider: "merchant" }], [narrow]);

    expect(routePayment({ line, country: "MD" }, table)).toEqual({
      ok: false,
      code: "LINE_NOT_ALLOWED",
    });
  });

  // D5 names no code for two adapters of one name; what matters is that validation and routing judge the same one.
  it.each([
    [
      "merchant first",
      [
        adapterDouble("twin", { merchantOfRecord: true }),
        adapterDouble("twin"),
      ],
    ],
    [
      "merchant second",
      [
        adapterDouble("twin"),
        adapterDouble("twin", { merchantOfRecord: true }),
      ],
    ],
  ])(
    "judges one adapter of a shared name in both functions, %s",
    (_label, twins) => {
      const table = routingOf(
        [{ line: "lead-fee", country: "MD", provider: "twin" }],
        twins,
      );
      const route = routePayment({ line: "lead-fee", country: "MD" }, table);

      expect(route.ok).toBe(findRoutingTableProblems(table).length === 0);
      expect(route.ok && route.adapter.capabilities.merchantOfRecord).toBe(
        false,
      );
    },
  );
});

const PROVIDERS = ["first", "second"] as const;
const COUNTRIES = ["MD", "RO", "DE"] as const;

const anyCapabilities = fc.record({
  merchantOfRecord: fc.boolean(),
  revenueLines: fc.subarray([...REVENUE_LINES]),
});

const anyAdapters = fc
  .tuple(anyCapabilities, anyCapabilities)
  .map(([first, second]) => [
    adapterDouble("first", first),
    adapterDouble("second", second),
  ]);

const anyRow: fc.Arbitrary<RoutingRow> = fc.record({
  line: fc.constantFrom(...REVENUE_LINES),
  country: fc.constantFrom(ANY_COUNTRY, "MD", "RO"),
  provider: fc.constantFrom(...PROVIDERS, "nobody"),
});

const anyRequest: fc.Arbitrary<RouteRequest> = fc.record({
  line: fc.constantFrom(...REVENUE_LINES),
  country: fc.constantFrom(...COUNTRIES),
});

const anyTable = fc.array(anyRow, { maxLength: 8 });

function matchedRowIndex(
  table: readonly RoutingRow[],
  { line, country }: RouteRequest,
): number {
  const indexFor = (wanted: string) =>
    table.findIndex((row) => row.line === line && row.country === wanted);
  const exact = indexFor(country);
  return exact === -1 ? indexFor(ANY_COUNTRY) : exact;
}

/** D5's answer, restated from the plan: resolution, then provider, merchant rule, declared line. */
function expectedAnswer(
  request: RouteRequest,
  { table, adapters }: PaymentRouting,
): string {
  const row = table[matchedRowIndex(table, request)];
  if (!row) return "NO_ROUTE";
  const adapter = adapters.find((one) => one.provider === row.provider);
  if (!adapter) return "UNKNOWN_PROVIDER";
  const isClosedLine =
    request.line === "lead-fee" || request.line === "featured-placement";
  if (adapter.capabilities.merchantOfRecord && isClosedLine)
    return "MERCHANT_OF_RECORD_FORBIDDEN";
  if (!adapter.capabilities.revenueLines.includes(request.line))
    return "LINE_NOT_ALLOWED";
  return `ok:${row.provider}`;
}

function answerOf(request: RouteRequest, routing: PaymentRouting): string {
  const route = routePayment(request, routing);
  return route.ok ? `ok:${route.adapter.provider}` : route.code;
}

describe("routing: generated tables against generated adapters", () => {
  propertyTest.prop([anyRequest, anyTable, anyAdapters], { numRuns: 2000 })(
    "answers as D5 says for every table, duplicates included",
    (request, table, adapters) => {
      const routing = { table, adapters };

      expect(answerOf(request, routing)).toBe(expectedAnswer(request, routing));
    },
  );

  propertyTest.prop([anyRequest, anyTable, anyAdapters], { numRuns: 2000 })(
    "reports on the matched row whatever refusal that row draws",
    (request, table, adapters) => {
      const route = routePayment(request, { table, adapters });
      if (route.ok || route.code === "NO_ROUTE") return;

      expect(findRoutingTableProblems({ table, adapters })).toContainEqual({
        code: route.code,
        rowIndex: matchedRowIndex(table, request),
      });
    },
  );

  propertyTest.prop([
    fc.uniqueArray(fc.record({ row: anyRow, rank: fc.nat() }), {
      maxLength: 8,
      selector: ({ row }) => `${row.line} ${row.country}`,
    }),
    anyAdapters,
    anyRequest,
  ])(
    "does not depend on row order when no route is declared twice",
    (ranked, adapters, request) => {
      const table = ranked.map(({ row }) => row);
      const shuffled = [...ranked]
        .sort((left, right) => left.rank - right.rank)
        .map(({ row }) => row);

      expect(answerOf(request, { table: shuffled, adapters })).toBe(
        answerOf(request, { table, adapters }),
      );
    },
  );

  propertyTest.prop([anyRequest, anyTable, anyAdapters])(
    "reads a frozen table without changing it, and answers the same twice",
    (request, table, adapters) => {
      const routing = Object.freeze({
        table: Object.freeze(table.map((row) => Object.freeze({ ...row }))),
        adapters: Object.freeze([...adapters]),
      });

      expect(answerOf(request, routing)).toBe(answerOf(request, routing));
      expect(findRoutingTableProblems(routing)).toEqual(
        findRoutingTableProblems(routing),
      );
    },
  );
});
