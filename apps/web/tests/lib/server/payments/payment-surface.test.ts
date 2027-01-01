// M22 §13.2 D20: the gate of every payment route and page. The route half is also driven through the callback route.
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  ACME_HOST,
  CONSUMER,
  CONSUMER_HOST,
  SUSPENDED_HOST,
  directoryWithConsumer,
  directoryWithFallback,
  directoryWithoutFallback,
} from "../organization/directory-for-tests";
import {
  serveRequestsFrom,
  useOrganizationDirectory,
} from "../../../support/request-world";
import {
  forgetThePaymentProcess,
  selectTheMock,
} from "./payment-callback-world";

const doubles = vi.hoisted(() => ({ configurationReads: vi.fn() }));

vi.mock(
  "@/lib/server/payments/payment-gateway-instance",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("@/lib/server/payments/payment-gateway-instance")
      >();
    return {
      ...actual,
      getPaymentConfiguration: () => {
        doubles.configurationReads();
        return actual.getPaymentConfiguration();
      },
    };
  },
);

const NOT_FOUND_DIGEST = "NEXT_HTTP_ERROR_FALLBACK;404";
const UNMAPPED_HOST = "nobody-mapped-this.example";

const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
const error = vi.spyOn(console, "error").mockImplementation(() => undefined);

let surface: typeof import("@/lib/server/payments/payment-surface");

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  forgetThePaymentProcess();
  surface = await import("@/lib/server/payments/payment-surface");
  serveAs(CONSUMER_HOST);
});

function serveAs(host: string): void {
  useOrganizationDirectory(
    host === CONSUMER_HOST ? directoryWithConsumer() : directoryWithFallback(),
  );
  serveRequestsFrom(host);
}

const NOT_FOUND = expect.objectContaining({
  digest: NOT_FOUND_DIGEST,
}) as unknown;

function lines(): unknown[] {
  return [...warn.mock.calls, ...error.mock.calls];
}

describe("the page's gate", () => {
  it("admits the consumer organization with payments on", async () => {
    selectTheMock();

    await expect(surface.admitPaymentPage()).resolves.toMatchObject({
      kind: "admitted",
      organization: CONSUMER.id,
      payments: { kind: "on" },
    });
  });

  it("is the framework's 404 with payments off", async () => {
    await expect(surface.admitPaymentPage()).rejects.toEqual(NOT_FOUND);
    expect(lines()).toEqual([]);
  });

  it("is the framework's 404 in a manufacturer, with the configuration unread", async () => {
    selectTheMock();
    vi.stubEnv("VERCEL_ENV", "production");
    serveAs(ACME_HOST);

    await expect(surface.admitPaymentPage()).rejects.toEqual(NOT_FOUND);
    expect(doubles.configurationReads).not.toHaveBeenCalled();
    expect(lines()).toEqual([]);
  });

  it("draws the unavailable screen for a refused mock, with one line", async () => {
    selectTheMock();
    vi.stubEnv("VERCEL_ENV", "production");

    await expect(surface.admitPaymentPage()).resolves.toEqual({
      kind: "unavailable",
    });
    await surface.admitPaymentPage();

    expect(lines()).toHaveLength(1);
  });

  it("lets a suspended organization's refusal through", async () => {
    selectTheMock();
    serveAs(SUSPENDED_HOST);

    await expect(surface.admitPaymentPage()).rejects.toMatchObject({
      name: "OrganizationSuspendedError",
    });
    expect(doubles.configurationReads).not.toHaveBeenCalled();
  });

  it("draws the unavailable screen when the organization cannot be told", async () => {
    selectTheMock();
    vi.stubEnv("TRUSTED_HOST_SOURCE", "no-such-source");

    await expect(surface.admitPaymentPage()).resolves.toEqual({
      kind: "unavailable",
    });
    expect(doubles.configurationReads).not.toHaveBeenCalled();
    expect(lines()).toHaveLength(1);
  });
});

describe("the route's gate", () => {
  it("says a manufacturer has no such address", async () => {
    selectTheMock();
    serveAs(ACME_HOST);

    await expect(surface.admitPaymentRoute()).resolves.toEqual({
      kind: "absent",
    });
    expect(doubles.configurationReads).not.toHaveBeenCalled();
  });

  it("lets the framework's 404 out for a host nobody mapped", async () => {
    selectTheMock();
    useOrganizationDirectory(directoryWithoutFallback());
    serveRequestsFrom(UNMAPPED_HOST);

    await expect(surface.admitPaymentRoute()).rejects.toEqual(NOT_FOUND);
  });
});
