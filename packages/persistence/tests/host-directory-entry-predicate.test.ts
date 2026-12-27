import { describe, expect, it } from "vitest";

import {
  isHostDirectoryEntry,
  readableOrganizationOf,
} from "../src/organization-directory.js";

const FIELDS = {
  id: 3,
  slug: "acme",
  kind: "manufacturer",
  displayName: "Acme",
  status: "active",
} as const;

function entryOf(organization: unknown): Record<string, unknown> {
  return {
    organization,
    hosts: ["acme.example"],
    isFallbackForUnmappedHosts: false,
    canonical: { kind: "none" },
  };
}

describe("isHostDirectoryEntry", () => {
  it("accepts an entry whose organization readableOrganizationOf made, and an unreadable one", () => {
    const readable = readableOrganizationOf(FIELDS);

    expect(isHostDirectoryEntry(entryOf(readable))).toBe(true);
    expect(isHostDirectoryEntry(entryOf("unreadable"))).toBe(true);
  });

  it("accepts fields it does not know of, on the entry and on the organization", () => {
    const organization = { ...FIELDS, canonicalHost: "acme.example" };

    expect(
      isHostDirectoryEntry({ ...entryOf(organization), canonicalHost: "x" }),
    ).toBe(true);
  });

  it("refuses an id that is text, though readableOrganizationOf reads text as a number", () => {
    const fromText = readableOrganizationOf({ ...FIELDS, id: "3" });

    expect(fromText).toEqual({ ...FIELDS });
    expect(isHostDirectoryEntry(entryOf({ ...FIELDS, id: "3" }))).toBe(false);
  });

  it.each([
    ["an array", []],
    ["an empty object", {}],
    ["no id", { ...FIELDS, id: undefined }],
    ["an id of 0", { ...FIELDS, id: 0 }],
    ["an id that is not whole", { ...FIELDS, id: 1.5 }],
    ["an unknown kind", { ...FIELDS, kind: "reseller" }],
    ["a slug that is not text", { ...FIELDS, slug: 7 }],
    ["a display name that is not text", { ...FIELDS, displayName: null }],
    ["a status that is not text", { ...FIELDS, status: undefined }],
    ["the text readable", "readable"],
    ["null", null],
  ])("refuses an organization that is %s", (_what, organization) => {
    expect(isHostDirectoryEntry(entryOf(organization))).toBe(false);
  });

  it.each([
    [
      "no hosts",
      { organization: "unreadable", isFallbackForUnmappedHosts: true },
    ],
    [
      "hosts that are text",
      {
        organization: "unreadable",
        hosts: "acme.example",
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
    ],
    [
      "a host that is not text",
      {
        organization: "unreadable",
        hosts: [7],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
    ],
    [
      "a flag that is text",
      {
        organization: "unreadable",
        hosts: [],
        isFallbackForUnmappedHosts: "true",
        canonical: { kind: "none" },
      },
    ],
    ["null", null],
    ["an array", []],
  ])("refuses an entry with %s", (_what, entry) => {
    expect(isHostDirectoryEntry(entry)).toBe(false);
  });
});

describe("isHostDirectoryEntry and the canonical host", () => {
  const ENTRY = entryOf("unreadable");

  it("accepts none, and a host that is one of the entry's own", () => {
    expect(
      isHostDirectoryEntry({ ...ENTRY, canonical: { kind: "none" } }),
    ).toBe(true);
    expect(
      isHostDirectoryEntry({
        ...ENTRY,
        canonical: { kind: "host", host: "acme.example" },
      }),
    ).toBe(true);
  });

  it("refuses an entry with no canonical member at all, so a slot written without it is asked again", () => {
    const withoutIt: Record<string, unknown> = { ...ENTRY };
    Reflect.deleteProperty(withoutIt, "canonical");

    expect(isHostDirectoryEntry(withoutIt)).toBe(false);
  });

  it.each([
    ["a host that is not among the entry's", { kind: "host", host: "c.x" }],
    ["a host that is not text", { kind: "host", host: 7 }],
    ["a host kind with no host", { kind: "host" }],
    ["a kind nobody defined", { kind: "any" }],
    ["no kind", { host: "acme.example" }],
    ["the text none", "none"],
    ["null", null],
    ["an array", []],
  ])("refuses a canonical member that is %s", (_what, canonical) => {
    expect(isHostDirectoryEntry({ ...ENTRY, canonical })).toBe(false);
  });
});
