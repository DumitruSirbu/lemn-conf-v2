import { OrganizationDirectoryError } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import {
  directoryFailureFieldsOf,
  presentDirectoryFailureFields,
} from "@/lib/server/organization/directory-failure-fields";

// What a cron's listing line says of why the directory could not list: the closed kind, the variable only for a
// misconfiguration, and nothing at all for a failure that is not the directory's own.

describe("the fields a listing failure adds to a cron's line", () => {
  it("names the misconfigured kind and DATABASE_URL, never a value", () => {
    const failure = new OrganizationDirectoryError("misconfigured", {
      cause: { name: "InvalidConnectionUrlError" },
    });

    expect(directoryFailureFieldsOf(failure)).toEqual({
      directoryFailure: "misconfigured",
      variable: "DATABASE_URL",
    });
  });

  it.each(["unavailable", "unexpected-answer", "database"] as const)(
    "names an outage of kind %s without a variable, so it is not read as a misconfiguration",
    (kind) => {
      expect(
        directoryFailureFieldsOf(new OrganizationDirectoryError(kind)),
      ).toEqual({ directoryFailure: kind });
    },
  );

  it("adds nothing for a failure that is not the directory's own, so such a line is as it was", () => {
    expect(directoryFailureFieldsOf(new Error("DATABASE_URL=secret"))).toEqual(
      {},
    );
    expect(directoryFailureFieldsOf("text")).toEqual({});
  });

  it("keeps no undefined key when a carrier holds none of the fields", () => {
    expect(Object.keys(presentDirectoryFailureFields({}))).toEqual([]);
    expect(
      presentDirectoryFailureFields({ directoryFailure: "database" }),
    ).toEqual({ directoryFailure: "database" });
  });
});
