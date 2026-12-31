import { randomBytes } from "node:crypto";

import type {
  PaymentEnvironment,
  PaymentSelection,
} from "@/lib/server/payments/payment-selection";

export function newSigningSecret(): string {
  return randomBytes(32).toString("hex");
}

interface EnvironmentRow {
  readonly name: string;
  readonly environment: PaymentEnvironment;
  /** What a selected mock meets there; with nothing selected every row is off. */
  readonly withMock: Extract<PaymentSelection, "mock" | "mock-refused">;
}

/** M22 §11.2 D2's table, every row. */
export const ENVIRONMENT_ROWS: readonly EnvironmentRow[] = [
  row("mock-refused", { VERCEL_ENV: "production", NODE_ENV: "production" }),
  row("mock-refused", { VERCEL_ENV: "production", NODE_ENV: "development" }),
  row("mock-refused", { VERCEL_ENV: "production", NODE_ENV: "test" }),
  row("mock-refused", { VERCEL_ENV: "production" }),
  row("mock", { VERCEL_ENV: "preview", NODE_ENV: "production" }),
  row("mock", { VERCEL_ENV: "preview" }),
  row("mock", { VERCEL_ENV: "development", NODE_ENV: "production" }),
  row("mock-refused", { VERCEL_ENV: "", NODE_ENV: "development" }),
  row("mock-refused", { VERCEL_ENV: "Production", NODE_ENV: "test" }),
  row("mock-refused", { VERCEL_ENV: "staging", NODE_ENV: "development" }),
  row("mock-refused", { VERCEL_ENV: "preview ", NODE_ENV: "development" }),
  row("mock-refused", { VERCEL_ENV: undefined, NODE_ENV: "development" }),
  row("mock", { NODE_ENV: "development" }),
  row("mock", { NODE_ENV: "test" }),
  row("mock-refused", { NODE_ENV: "production" }),
  row("mock-refused", { NODE_ENV: "Development" }),
  row("mock-refused", {}),
];

function row(
  withMock: EnvironmentRow["withMock"],
  environment: PaymentEnvironment,
): EnvironmentRow {
  // A member that is present and undefined must not print as an absent one.
  const name = JSON.stringify(environment, (_key, value: unknown) =>
    value === undefined ? "(undefined)" : value,
  );
  return { name, environment, withMock };
}
