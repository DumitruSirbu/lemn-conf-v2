import { describe, expect, it } from "vitest";

import {
  claimFirstLine,
  UNRESOLVED_ORGANIZATION,
  type LineOrganization,
  type LoggedOrganization,
} from "@/lib/server/organization/log-organization";

import {
  LEMNARIA_ORGANIZATION,
  ACME_ORGANIZATION,
} from "../../../support/test-organizations";

describe("the organization a log line names", () => {
  it("says 'unresolved' for a line written because the organization could not be told", () => {
    expect(UNRESOLVED_ORGANIZATION).toBe("unresolved");
  });

  it("accepts an organization id and the unresolved marker, and no other text", () => {
    const named: LoggedOrganization = LEMNARIA_ORGANIZATION;
    const unnamed: LoggedOrganization = UNRESOLVED_ORGANIZATION;
    // @ts-expect-error free text is neither an id nor the marker, so a line cannot name a host or a label instead.
    const text: LoggedOrganization = "acme.example";

    expect([named, unnamed, text]).toHaveLength(3);
  });

  it("is required on a line's input, so a line that names none does not compile", () => {
    // @ts-expect-error `organizationId` has no default: a line input without it is refused by the compiler.
    const withoutOrganization: LineOrganization = {};

    expect(withoutOrganization).toEqual({});
  });
});

describe("claiming the first line of a key for an organization", () => {
  it("answers true for the first claim and false for the second of the same organization and key", () => {
    const written = new Set<string>();

    expect([
      claimFirstLine(written, LEMNARIA_ORGANIZATION, "event/cause"),
      claimFirstLine(written, LEMNARIA_ORGANIZATION, "event/cause"),
    ]).toEqual([true, false]);
  });

  it("does not let one organization's claim hide another's first claim of the same key", () => {
    const written = new Set<string>();

    claimFirstLine(written, LEMNARIA_ORGANIZATION, "event/cause");

    expect(claimFirstLine(written, ACME_ORGANIZATION, "event/cause")).toBe(
      true,
    );
    expect(claimFirstLine(written, ACME_ORGANIZATION, "event/cause")).toBe(
      false,
    );
  });

  it("keeps a different key of the same organization apart", () => {
    const written = new Set<string>();

    claimFirstLine(written, LEMNARIA_ORGANIZATION, "event/one");

    expect(claimFirstLine(written, LEMNARIA_ORGANIZATION, "event/two")).toBe(
      true,
    );
  });

  it("keeps the unresolved marker apart from every organization", () => {
    const written = new Set<string>();

    claimFirstLine(written, LEMNARIA_ORGANIZATION, "event/cause");

    expect(
      claimFirstLine(written, UNRESOLVED_ORGANIZATION, "event/cause"),
    ).toBe(true);
  });

  it("answers for the set it is handed, so two modules' sets never share a claim", () => {
    const first = new Set<string>();
    const second = new Set<string>();

    claimFirstLine(first, LEMNARIA_ORGANIZATION, "event/cause");

    expect(claimFirstLine(second, LEMNARIA_ORGANIZATION, "event/cause")).toBe(
      true,
    );
  });
});
