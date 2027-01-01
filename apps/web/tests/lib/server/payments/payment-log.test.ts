import type { OrganizationId } from "@lemnaria/persistence";
import { beforeEach, describe, expect, it, vi } from "vitest";

const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

const FIRST = 1 as OrganizationId;
const SECOND = 7 as OrganizationId;

let log: typeof import("@/lib/server/payments/payment-log");

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  log = await import("@/lib/server/payments/payment-log");
});

function organizationsOf(calls: unknown[][]): unknown[] {
  return calls.map(
    ([, line]) => (line as { organizationId: unknown }).organizationId,
  );
}

describe("the payment lines", () => {
  it("names the organization it was written for", () => {
    const report = {
      organizationId: FIRST,
      provider: "mock",
      eventStatus: "succeeded",
      outcome: "no-intent",
      orderRef: "A".repeat(21),
    } as const;

    log.reportProviderEventAlert(report);
    log.reportProviderEventWarning(report);
    log.reportRejectedEvent({ organizationId: SECOND, provider: "mock" });
    log.reportUnverifiableEvent({ organizationId: SECOND, provider: "mock" });
    log.reportUnavailablePayments({ organizationId: SECOND, failure: 1 });
    log.reportUnresolvedPaymentOrganization(1);

    expect(organizationsOf(warn.mock.calls)).toEqual([FIRST, SECOND]);
    expect(organizationsOf(error.mock.calls)).toEqual([
      FIRST,
      SECOND,
      SECOND,
      "unresolved",
    ]);
  });

  it("writes each checkout that was not opened, and a reason outside the list as other", () => {
    const reasons = ["NO_ROUTE", "NO_ROUTE", "mock_an-id"] as never[];

    for (const reason of reasons) {
      log.reportCheckoutNotOpened({ organizationId: FIRST, reason });
    }

    expect(error.mock.calls.map(([, line]): unknown => line)).toEqual(
      ["NO_ROUTE", "NO_ROUTE", "other"].map((reason) => ({
        organizationId: FIRST,
        event: "payment-checkout-not-opened",
        reason,
      })),
    );
  });

  it("writes a rejection once for each organization", () => {
    for (const organizationId of [FIRST, FIRST, SECOND, SECOND, FIRST]) {
      log.reportRejectedEvent({ organizationId, provider: "mock" });
    }

    expect(organizationsOf(warn.mock.calls)).toEqual([FIRST, SECOND]);
  });

  it("writes an unavailable configuration once for each organization and error name", () => {
    class OtherError extends Error {
      override name = "OtherError";
    }

    for (const failure of [new Error("a"), new Error("b"), new OtherError()]) {
      log.reportUnavailablePayments({ organizationId: FIRST, failure });
    }

    expect(error.mock.calls.map(([, line]): unknown => line)).toEqual([
      expect.objectContaining({ error: "Error" }),
      expect.objectContaining({ error: "OtherError" }),
    ]);
  });

  it("writes an unresolved organization once for each cause, by its name alone", () => {
    class LaterError extends Error {
      override name = "LaterError";
    }

    for (const failure of [
      new Error("a-value"),
      new Error("another-value"),
      new LaterError("a-value"),
    ]) {
      log.reportUnresolvedPaymentOrganization(failure);
    }

    expect(error.mock.calls.map(([, line]): unknown => line)).toEqual(
      ["Error", "LaterError"].map((name) => ({
        organizationId: "unresolved",
        event: "payments-organization-unresolved",
        error: name,
      })),
    );
  });

  it("names neither an error's message nor a name that is not one word", () => {
    const failure = new Error("value-of-a-variable");
    failure.name = "value of a variable";

    log.reportUnavailablePayments({ organizationId: FIRST, failure });

    expect(error.mock.calls[0]?.[1]).toEqual({
      organizationId: FIRST,
      event: "payments-unavailable",
      error: "other",
    });
  });

  it.each(["A".repeat(20), "A".repeat(22), `${"A".repeat(20)} `, ""])(
    "leaves out the order reference %j",
    (orderRef) => {
      log.reportProviderEventAlert({
        organizationId: FIRST,
        provider: "mock",
        eventStatus: "succeeded",
        outcome: "no-intent",
        orderRef,
      });

      expect(error.mock.calls[0]?.[1]).not.toHaveProperty("orderRef");
    },
  );
});
