import { describe, expect, it } from "vitest";

import {
  UNRESOLVED_ORGANIZATION,
  type LineOrganization,
  type LoggedOrganization,
} from "@/lib/server/organization/log-organization";

import { LEMNARIA_ORGANIZATION } from "../../../support/test-organizations";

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
