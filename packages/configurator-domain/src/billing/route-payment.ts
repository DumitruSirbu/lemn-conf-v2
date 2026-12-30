import {
  readEntriesOnce,
  readFieldsOnce,
  type DeclaredFields,
} from "./declared-reading.js";
import {
  isRevenueLine,
  type PaymentGateway,
  type ProviderCapabilities,
  type RevenueLine,
} from "./payment-gateway.js";

// Which adapter takes a payment is configuration: (revenue line, customer country) -> provider, ADR 0200 d5.
// There is no default provider, and neither function throws for a malformed request, table or row.

const REQUEST_FIELDS = ["line", "country"] as const;
const ROW_FIELDS = ["line", "country", "provider"] as const;

/** The country of a table row that applies where no exact row does; never a request's country. */
export const ANY_COUNTRY = "*";

/** Shape only, not the ISO 3166 list. */
const COUNTRY_PATTERN = /^[A-Z]{2}$/;

/** Refused to a merchant of record even when its adapter declares them (roadmap OD-2 (c)). */
const LINES_CLOSED_TO_MERCHANTS_OF_RECORD: readonly RevenueLine[] = [
  "lead-fee",
  "featured-placement",
];

export interface RoutingRow {
  readonly line: RevenueLine;
  readonly country: string;
  readonly provider: string;
}

export interface PaymentRouting {
  readonly table: readonly RoutingRow[];
  readonly adapters: readonly PaymentGateway[];
}

export interface RouteRequest {
  readonly line: RevenueLine;
  readonly country: string;
}

export type AdapterRefusalCode =
  | "UNKNOWN_PROVIDER"
  | "MERCHANT_OF_RECORD_FORBIDDEN"
  | "LINE_NOT_ALLOWED";

export type RouteRefusalCode =
  | "INVALID_REQUEST"
  | "NO_ROUTE"
  | AdapterRefusalCode;

export type PaymentRoute =
  | { readonly ok: true; readonly adapter: PaymentGateway }
  | { readonly ok: false; readonly code: RouteRefusalCode };

export type RoutingTableProblemCode =
  | "INVALID_LINE"
  | "INVALID_COUNTRY"
  | "DUPLICATE_ROW"
  | AdapterRefusalCode;

/** `INVALID_TABLE` is a table that is not a list, so it has no row to name. */
export type RoutingTableProblem =
  | { readonly code: "INVALID_TABLE" }
  | { readonly code: RoutingTableProblemCode; readonly rowIndex: number };

type DeclaredRow = DeclaredFields<keyof RoutingRow>;

/** An exact country row wins over `ANY_COUNTRY`, and a refused exact row does not fall back to it. */
export function routePayment(
  request: RouteRequest,
  { table, adapters }: PaymentRouting,
): PaymentRoute {
  const { line, country } = readFieldsOnce(request, REQUEST_FIELDS);
  if (!isRevenueLine(line) || !isCountryCode(country))
    return refuse("INVALID_REQUEST");
  const rows = declaredRows(table) ?? [];
  const row =
    findRow(rows, { line, country }) ??
    findRow(rows, { line, country: ANY_COUNTRY });
  if (!row) return refuse("NO_ROUTE");

  const adapter = adapterNamed(adapters, row.provider);
  if (!adapter) return refuse("UNKNOWN_PROVIDER");
  const code = refusalByCapabilities(adapter.capabilities, line);
  return code ? refuse(code) : { ok: true, adapter };
}

/** Every problem of every row; a repeated (line, country) is reported on the later row. */
export function findRoutingTableProblems({
  table,
  adapters,
}: PaymentRouting): readonly RoutingTableProblem[] {
  const rows = declaredRows(table);
  if (!rows) return [{ code: "INVALID_TABLE" }];
  return rows.flatMap((row, rowIndex) => {
    const earlierRows = rows.slice(0, rowIndex);
    const codes = problemsOfRow(row, { adapters, earlierRows });
    return codes.map((code) => ({ code, rowIndex }));
  });
}

function problemsOfRow(
  row: DeclaredRow,
  {
    adapters,
    earlierRows,
  }: {
    adapters: readonly PaymentGateway[];
    earlierRows: readonly DeclaredRow[];
  },
): readonly RoutingTableProblemCode[] {
  const problems: RoutingTableProblemCode[] = [];
  if (!isRevenueLine(row.line)) problems.push("INVALID_LINE");
  if (!isRowCountry(row.country)) problems.push("INVALID_COUNTRY");
  const adapterProblem = problemOfAdapter(row, adapters);
  if (adapterProblem) problems.push(adapterProblem);
  if (isRepeatedRoute(row, earlierRows)) problems.push("DUPLICATE_ROW");
  return problems;
}

function problemOfAdapter(
  { line, provider }: DeclaredRow,
  adapters: readonly PaymentGateway[],
): AdapterRefusalCode | undefined {
  const adapter = adapterNamed(adapters, provider);
  if (!adapter) return "UNKNOWN_PROVIDER";
  if (!isRevenueLine(line)) return undefined;
  return refusalByCapabilities(adapter.capabilities, line);
}

function refusalByCapabilities(
  capabilities: ProviderCapabilities,
  line: RevenueLine,
): AdapterRefusalCode | undefined {
  const isClosedLine = LINES_CLOSED_TO_MERCHANTS_OF_RECORD.includes(line);
  if (isClosedLine && mayBeMerchantOfRecord(capabilities))
    return "MERCHANT_OF_RECORD_FORBIDDEN";
  return declaresLine(capabilities, line) ? undefined : "LINE_NOT_ALLOWED";
}

// Fails closed: only an adapter that says `false` outright is known not to be a merchant of record.
function mayBeMerchantOfRecord(capabilities: ProviderCapabilities): boolean {
  const declared: unknown = capabilities.merchantOfRecord;
  return declared !== false;
}

// Fails closed: a string has `includes` too, so only a list declares a line.
function declaresLine(
  capabilities: ProviderCapabilities,
  line: RevenueLine,
): boolean {
  const declared: unknown = capabilities.revenueLines;
  return Array.isArray(declared) && declared.includes(line);
}

// Two rows without a readable line or country are two bad rows, not one route declared twice.
function isRepeatedRoute(
  { line, country }: DeclaredRow,
  earlierRows: readonly DeclaredRow[],
): boolean {
  if (!isRevenueLine(line) || !isRowCountry(country)) return false;
  return findRow(earlierRows, { line, country }) !== undefined;
}

// A row that cannot be read is an empty one: it matches no request and is reported as invalid.
function declaredRows(table: unknown): readonly DeclaredRow[] | undefined {
  return readEntriesOnce(table)?.map((row) => readFieldsOnce(row, ROW_FIELDS));
}

function findRow(
  rows: readonly DeclaredRow[],
  { line, country }: DeclaredRow,
): DeclaredRow | undefined {
  return rows.find((row) => row.line === line && row.country === country);
}

function adapterNamed(
  adapters: readonly PaymentGateway[],
  provider: unknown,
): PaymentGateway | undefined {
  return adapters.find((adapter) => adapter.provider === provider);
}

function isRowCountry(country: unknown): boolean {
  return country === ANY_COUNTRY || isCountryCode(country);
}

function isCountryCode(country: unknown): country is string {
  return typeof country === "string" && COUNTRY_PATTERN.test(country);
}

function refuse(code: RouteRefusalCode): PaymentRoute {
  return { ok: false, code };
}
