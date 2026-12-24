import { ScopedExecutorError } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { designErrorResponse } from "../../../src/lib/server/design-errors";
import { ACME_ORGANIZATION } from "../../support/test-organizations";

/**
 * A-20's fallback reads a SQLSTATE from the reduced cause of a `ScopedExecutorError` and from nothing else. Any other
 * error's `cause` is whatever its thrower attached, so quoting its `code` would let that thrower choose what the line
 * says. The error's own `code` still wins where it carries one.
 */
let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function loggedErrorCode(): unknown {
  const line = errorSpy.mock.calls[0]?.[1] as Record<string, unknown>;
  return line.errorCode;
}

describe("the failure log's SQLSTATE fallback (M18 W4a, A-20)", () => {
  it("does not read a code from the cause of an error that is not a ScopedExecutorError", () => {
    const failure = new Error("some other store failed", {
      cause: { name: "NeonDbError", code: "42P01" },
    });

    expect(() =>
      designErrorResponse({
        organizationId: ACME_ORGANIZATION,
        operation: "load",
        error: failure,
      }),
    ).toThrow(failure);

    expect(loggedErrorCode()).toBe("unavailable");
  });

  it("keeps the error's own code ahead of its reduced cause's", () => {
    const failure = Object.assign(
      new ScopedExecutorError("database", {
        cause: { name: "NeonDbError", code: "42P01" },
      }),
      { code: "57014" },
    );

    expect(() =>
      designErrorResponse({
        organizationId: ACME_ORGANIZATION,
        operation: "load",
        error: failure,
      }),
    ).toThrow(failure);

    expect(loggedErrorCode()).toBe("57014");
  });

  it("writes `unavailable` for a reduced cause whose code is not text or a number", () => {
    const failure = new ScopedExecutorError("database", {
      cause: { name: "NeonDbError", code: { nested: "42P01" } } as never,
    });

    expect(() =>
      designErrorResponse({
        organizationId: ACME_ORGANIZATION,
        operation: "load",
        error: failure,
      }),
    ).toThrow(failure);

    expect(loggedErrorCode()).toBe("unavailable");
  });
});
