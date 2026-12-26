import { describe, expect, it } from "vitest";

import { getOrganizationEntries } from "@/lib/server/organization/organization-directory-instance";

import { useOrganizationDirectory } from "../../../support/request-world";
import { ACME, BETA, LEMNARIA, SUSPENDED } from "./directory-for-tests";
import { FakeOrganizationDirectory } from "@lemnaria/persistence";

// The shared mock answers `getOrganizationEntries` from the test's own directory, so a mail test reads the same entries the
// snapshot would hold, canonical host included.

describe("the test world's getOrganizationEntries", () => {
  it("answers the entries of the request world's directory by id, with their canonical host", async () => {
    useOrganizationDirectory(
      new FakeOrganizationDirectory({
        organizations: [LEMNARIA, ACME, BETA, SUSPENDED],
        domains: [
          { host: "acme.example", organizationId: ACME.id, isCanonical: true },
          { host: "www.acme.example", organizationId: ACME.id },
          { host: "beta.example", organizationId: BETA.id },
        ],
      }),
    );
    const entries = getOrganizationEntries();

    expect(await entries.entryOfOrganization(ACME.id)).toMatchObject({
      hosts: ["acme.example", "www.acme.example"],
      canonical: { kind: "host", host: "acme.example" },
    });
    expect(await entries.entryOfOrganization(BETA.id)).toMatchObject({
      canonical: { kind: "none" },
    });
    expect(await entries.entryOfOrganization(77 as typeof ACME.id)).toEqual({
      kind: "not-in-directory",
    });
  });

  it("answers Lemnaria's entry from the default world directory", async () => {
    expect(
      await getOrganizationEntries().entryOfOrganization(LEMNARIA.id),
    ).toMatchObject({
      isFallbackForUnmappedHosts: true,
      canonical: { kind: "none" },
    });
  });
});
