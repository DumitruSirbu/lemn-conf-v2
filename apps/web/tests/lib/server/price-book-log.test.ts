import { afterEach, describe, expect, it, vi } from "vitest";

import {
  NO_PRICE_BOOK_CAUSES,
  reportNoPriceBook,
} from "@/lib/server/price-book-log";

import {
  ACME_ORGANIZATION,
  BETA_ORGANIZATION,
  LEMNARIA_ORGANIZATION,
} from "../../support/test-organizations";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the line a request handed no price book writes", () => {
  it("names one cause of a closed list", () => {
    expect([...NO_PRICE_BOOK_CAUSES]).toEqual([
      "store-unavailable",
      "store-failed",
      "book-unparseable",
      "version-mismatch",
      "availability-unreadable",
      "availability-too-large",
      "unexpected",
    ]);
  });

  it("holds the organization and the cause alone, or the cause with the store's operation and kind", () => {
    const written = vi.spyOn(console, "error").mockImplementation(() => {
      // Collected through the spy.
    });

    reportNoPriceBook({
      organizationId: LEMNARIA_ORGANIZATION,
      cause: "book-unparseable",
    });
    reportNoPriceBook({
      organizationId: LEMNARIA_ORGANIZATION,
      cause: "store-failed",
      store: { operation: "read the active price version", kind: "database" },
    });

    expect(written.mock.calls).toEqual([
      [
        "[price-book]",
        {
          event: "no-price-book",
          organizationId: LEMNARIA_ORGANIZATION,
          cause: "book-unparseable",
        },
      ],
      [
        "[price-book]",
        {
          event: "no-price-book",
          organizationId: LEMNARIA_ORGANIZATION,
          cause: "store-failed",
          operation: "read the active price version",
          kind: "database",
        },
      ],
    ]);
  });

  it("names the organization it was written for, not the one written before it", () => {
    const written = vi.spyOn(console, "error").mockImplementation(() => {
      // Collected through the spy.
    });

    reportNoPriceBook({
      organizationId: ACME_ORGANIZATION,
      cause: "unexpected",
    });
    reportNoPriceBook({
      organizationId: BETA_ORGANIZATION,
      cause: "unexpected",
    });

    expect(
      written.mock.calls.map(
        ([, line]) => (line as { organizationId: number }).organizationId,
      ),
    ).toEqual([ACME_ORGANIZATION, BETA_ORGANIZATION]);
  });

  it("is a type error to write a line that names no organization", () => {
    const writesWithoutOrganization = (): void => {
      // @ts-expect-error `organizationId` is required, so this call does not compile.
      reportNoPriceBook({ cause: "unexpected" });
    };

    expect(typeof writesWithoutOrganization).toBe("function");
  });

  it("never throws, whatever the transport does", () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("the transport failed");
    });

    expect(() => {
      reportNoPriceBook({
        organizationId: LEMNARIA_ORGANIZATION,
        cause: "unexpected",
      });
    }).not.toThrow();
  });
});
