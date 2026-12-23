import { describe, expect, it } from "vitest";

import { settleLink } from "../src/provisioning-store.js";
import type {
  ProvisioningOutcome,
  SettlementReads,
  SignUpRowState,
} from "../src/provisioning-store.js";

/**
 * A settlement reads the directory before the sign-up row (`SettlementReads`, `settleLink`): a store cannot ask in
 * another order, and a lost reply never reads "taken" for the visitor's own new organization.
 */
const APEX = "tenants.example.test";

interface Recorded {
  readonly reads: SettlementReads;
  readonly calls: readonly string[];
}

function recordedReads(
  slug: string | undefined,
  directoryHolds: boolean,
  row: SignUpRowState,
): Recorded {
  const calls: string[] = [];
  return {
    calls,
    reads: {
      slugOfLink: () => {
        calls.push("slug");
        return Promise.resolve(slug);
      },
      directoryHolds: () => {
        calls.push("directory");
        return Promise.resolve(directoryHolds);
      },
      signUpRow: () => {
        calls.push("row");
        return Promise.resolve(row);
      },
    },
  };
}

describe("the order of a settlement's reads", () => {
  it.each<readonly [string, SignUpRowState]>([
    [
      "a live row",
      {
        kind: "live",
        slug: "acme",
        email: "owner@acme.example.test",
        displayName: "Acme",
      },
    ],
    ["a consumed row", { kind: "consumed", slug: "acme", defaultLocale: "ro" }],
    ["an expired row", { kind: "expired" }],
  ])(
    "reads the slug, then the directory, then the row last, for %s",
    async (_label, row) => {
      const { reads, calls } = recordedReads("acme", false, row);

      await settleLink(reads, APEX);

      expect(calls).toEqual(["slug", "directory", "row"]);
    },
  );

  it("reads nothing else for a link that names no row", async () => {
    const { reads, calls } = recordedReads(undefined, true, { kind: "absent" });

    expect(await settleLink(reads, APEX)).toEqual({ kind: "link-expired" });
    expect(calls).toEqual(["slug"]);
  });
});

describe("what a settlement concludes from the reads, in that order", () => {
  const CASES: readonly (readonly [
    string,
    boolean,
    SignUpRowState,
    ProvisioningOutcome,
  ])[] = [
    [
      "the visitor's own commit: the directory held the name and the row is consumed",
      true,
      { kind: "consumed", slug: "acme", defaultLocale: "ru" },
      { kind: "go-to-login", host: `acme.${APEX}`, locale: "ru" },
    ],
    [
      "a commit after the directory was read: the directory did not hold the name, the row is consumed",
      false,
      { kind: "consumed", slug: "acme", defaultLocale: "ro" },
      { kind: "go-to-login", host: `acme.${APEX}`, locale: "ro" },
    ],
    [
      "someone else's name: the directory holds it and the row is live",
      true,
      {
        kind: "live",
        slug: "acme",
        email: "owner@acme.example.test",
        displayName: "Acme",
      },
      { kind: "address-taken" },
    ],
    [
      "nothing yet: the directory does not hold the name and the row is live",
      false,
      {
        kind: "live",
        slug: "acme",
        email: "owner@acme.example.test",
        displayName: "Acme",
      },
      { kind: "try-again" },
    ],
    [
      "a name taken for a row that has since expired",
      true,
      { kind: "expired" },
      { kind: "link-expired" },
    ],
  ];

  it.each(CASES)("%s", async (_label, directoryHolds, row, expected) => {
    const { reads } = recordedReads("acme", directoryHolds, row);

    expect(await settleLink(reads, APEX)).toEqual(expected);
  });
});
