import { afterEach, describe, expect, it, vi } from "vitest";

import { InvalidConnectionUrlError } from "../src/open-database.js";
import { NeonOrganizationDirectory } from "../src/neon-organization-directory.js";
import { OrganizationDirectoryError } from "../src/organization-directory.js";
import {
  FAKE_MARKERS,
  REFUSED_VALUES,
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";

/**
 * A directory made with `DATABASE_URL` missing or malformed is the directory's own `misconfigured` failure, not a bare
 * configuration error: the one error type every caller of the directory answers. It names the variable and never its
 * value, and it is not a transient outage, so it is not one of the outage kinds.
 */

function thrownBy(make: () => unknown): unknown {
  try {
    make();
  } catch (failure) {
    return failure;
  }
  throw new Error("expected the directory to refuse its connection");
}

function directoryOver(databaseUrl: string | undefined) {
  vi.stubEnv("DATABASE_URL", databaseUrl);
  return () => new NeonOrganizationDirectory();
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("a directory made without a usable DATABASE_URL", () => {
  it("is the directory's misconfigured failure when the variable is missing, and names the variable", () => {
    const failure = thrownBy(directoryOver(undefined));

    expect(failure).toBeInstanceOf(OrganizationDirectoryError);
    expect((failure as OrganizationDirectoryError).failure).toBe(
      "misconfigured",
    );
    expect((failure as OrganizationDirectoryError).message).toContain(
      "DATABASE_URL",
    );
  });

  it("is the same failure when the variable is empty", () => {
    const failure = thrownBy(directoryOver(""));

    expect((failure as OrganizationDirectoryError).failure).toBe(
      "misconfigured",
    );
  });

  it.each(REFUSED_VALUES)(
    "is the same failure for a malformed value ($label), and no marker of the value is anywhere on the error",
    ({ value }) => {
      const failure = thrownBy(directoryOver(value));

      expect(failure).toBeInstanceOf(OrganizationDirectoryError);
      expect((failure as OrganizationDirectoryError).failure).toBe(
        "misconfigured",
      );
      expect(markersFoundOn(failure, FAKE_MARKERS)).toEqual([]);
    },
  );

  it("keeps only the type of what was refused as its cause, and is named apart from an outage", () => {
    const failure = thrownBy(
      directoryOver(REFUSED_VALUES[0]?.value),
    ) as OrganizationDirectoryError;

    expect(failure.cause).toEqual({ name: "InvalidConnectionUrlError" });
    expect(failure.name).toBe("OrganizationDirectoryMisconfiguredError");
    expect(new OrganizationDirectoryError("database").name).toBe(
      "OrganizationDirectoryError",
    );
  });

  it("makes a directory from a well-formed value, which is not misconfigured whatever it can reach", () => {
    expect(directoryOver(WELL_FORMED_UNREACHABLE_VALUE)).not.toThrow();
  });

  it("refuses a value handed in as it always did, since DATABASE_URL is not what it was read from", () => {
    vi.stubEnv("DATABASE_URL", WELL_FORMED_UNREACHABLE_VALUE);

    const failure = thrownBy(
      () => new NeonOrganizationDirectory(REFUSED_VALUES[0]?.value),
    );

    expect(failure).toBeInstanceOf(InvalidConnectionUrlError);
  });
});
