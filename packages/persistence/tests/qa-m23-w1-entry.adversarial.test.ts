import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  hostDirectoryEntryOf,
  isHostDirectoryEntry,
  readableOrganizationOf,
} from "../src/organization-directory.js";

/**
 * M23 W1 QA round 2: `hostDirectoryEntryOf`, the one rule both directories build an entry by. The existing tests drive
 * it through the two directories; this drives it directly, with what neither of them hands it today.
 */
const READABLE = {
  id: 7,
  slug: "seven",
  kind: "manufacturer",
  displayName: "Seven",
  status: "active",
};

const NOT_GIVEN = Symbol("not given");

function entryOf(
  hosts: readonly unknown[],
  flag: unknown = NOT_GIVEN,
  organization: Record<string, unknown> = READABLE,
) {
  return hostDirectoryEntryOf({
    organization: organization as never,
    hosts,
    canonicalHosts: [],
    isFallbackForUnmappedHosts: flag === NOT_GIVEN ? false : flag,
  });
}

describe("the hosts of an entry", () => {
  it("are in UTF-16 code-unit order, the order the plan fixes, whatever the collation of a database would say", () => {
    const hosts = [
      "b",
      "a",
      "B",
      "é",
      "😀",
      "\uFFFF",
      "a-b",
      "a.b",
      "a_b",
      "A",
      "",
    ];

    expect(entryOf(hosts).hosts).toEqual([...hosts].sort());
  });

  it("are a copy: the caller's list is neither edited nor held", () => {
    const given = ["b.example", "a.example"];
    const entry = entryOf(given);

    given.push("evil.example");
    (entry.hosts as string[]).push("other.example");

    expect(given).toEqual(["b.example", "a.example", "evil.example"]);
    expect(entryOf(given).hosts).toEqual([
      "a.example",
      "b.example",
      "evil.example",
    ]);
  });

  it("are kept for an organization that cannot be read, so it fails its own hosts", () => {
    expect(
      entryOf(["z.example", "a.example"], true, {
        ...READABLE,
        kind: "tenant",
      }),
    ).toEqual({
      organization: "unreadable",
      hosts: ["a.example", "z.example"],
      isFallbackForUnmappedHosts: true,
      canonical: { kind: "none" },
    });
  });

  it.each([
    ["a number", 7],
    ["null", null],
    ["undefined", undefined],
    ["an object", { host: "x" }],
    ["a boxed text", Object("a.example")],
    ["a list", ["a.example"]],
  ])(
    "make the organization unreadable, and only the hosts that are text stay, when one is %s",
    (_name, bad) => {
      expect(entryOf(["b.example", bad, "a.example"])).toEqual({
        organization: "unreadable",
        hosts: ["a.example", "b.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      });
    },
  );
});

describe("the fallback flag of an entry", () => {
  it.each([
    ["the text t", "t"],
    ["the text true", "true"],
    ["the number 1", 1],
    ["null", null],
    ["an object", {}],
  ])(
    "makes the organization unreadable and is read as false when it is %s",
    (_name, flag) => {
      expect(entryOf(["a.example"], flag)).toEqual({
        organization: "unreadable",
        hosts: ["a.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      });
    },
  );

  it("is read as false and makes the organization unreadable when it is undefined, as a column the statement did not return", () => {
    expect(
      hostDirectoryEntryOf({
        organization: READABLE as never,
        hosts: ["a.example"],
        canonicalHosts: [],
        isFallbackForUnmappedHosts: undefined,
      }),
    ).toEqual({
      organization: "unreadable",
      hosts: ["a.example"],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "none" },
    });
  });

  it.each([true, false])(
    "is %s as given for a readable organization with no host",
    (flag) => {
      expect(entryOf([], flag)).toEqual({
        organization: READABLE,
        hosts: [],
        isFallbackForUnmappedHosts: flag,
        canonical: { kind: "none" },
      });
    },
  );

  it("stays true when the organization is unreadable for its own fields: the fallback that cannot be read fails the unmapped hosts", () => {
    expect(
      entryOf([], true, { ...READABLE, id: 0 }).isFallbackForUnmappedHosts,
    ).toBe(true);
  });
});

describe("an unreadable fallback", () => {
  it("stays the fallback when a host that is not text made it unreadable, so the unmapped hosts fail and are not answered as no fallback", () => {
    expect(entryOf(["a.example", 7], true)).toEqual({
      organization: "unreadable",
      hosts: ["a.example"],
      isFallbackForUnmappedHosts: true,
      canonical: { kind: "none" },
    });
  });
});

describe("the organization of an entry", () => {
  it("holds the five public fields and nothing the caller's object carried besides", () => {
    const entry = entryOf(["a.example"], false, {
      ...READABLE,
      isFallbackForUnmappedHosts: true,
      secret: "x",
    });

    expect(entry.organization).toEqual(READABLE);
    expect(Object.keys(entry.organization as object).sort()).toEqual([
      "displayName",
      "id",
      "kind",
      "slug",
      "status",
    ]);
  });

  it.each([
    ["id 0", { ...READABLE, id: 0 }],
    ["id -1", { ...READABLE, id: -1 }],
    ["id 1.5", { ...READABLE, id: 1.5 }],
    ["an id past the safe integers", { ...READABLE, id: 2 ** 53 }],
    ["an id as text with a leading zero", { ...READABLE, id: "07" }],
    ["an unknown kind", { ...READABLE, kind: "Manufacturer" }],
    ["a display name that is not text", { ...READABLE, displayName: 7 }],
    ["a status that is not text", { ...READABLE, status: null }],
  ])("is unreadable with %s", (_name, organization) => {
    expect(entryOf(["a.example"], false, organization).organization).toBe(
      "unreadable",
    );
  });

  it("reads an id sent as decimal text, as the database sends a bigint", () => {
    expect(entryOf([], false, { ...READABLE, id: "7" }).organization).toEqual(
      READABLE,
    );
  });
});

/**
 * Round 4: `readableOrganizationOf` was rewritten as "build the object, then ask the predicate", and the predicate
 * moved here from the web app. Swept against an independent model of the old rule (the id read by `parseOrganizationId`
 * and the four other fields judged one by one), over values of every type, so the rewrite cannot differ from the rule
 * it replaced on any input, and the predicate cannot refuse what `hostDirectoryEntryOf` makes.
 */
const KINDS = ["consumer", "manufacturer"];
const DECIMAL_WITHOUT_LEADING_ZERO = /^[1-9][0-9]*$/;

const anyValue = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.boolean(),
  fc.string(),
  fc.double({ noNaN: false }),
  fc.integer({ min: -3, max: 12 }),
  fc.constantFrom(
    "1",
    "7",
    "007",
    "0",
    "-1",
    "1.5",
    "1e3",
    " 7",
    "7 ",
    "7\n",
    "9007199254740991",
    "9007199254740992",
    "99999999999999999999",
    Number.MAX_SAFE_INTEGER,
    Number.MAX_SAFE_INTEGER + 1,
    0,
    -0,
    Infinity,
  ),
  fc.array(fc.integer(), { maxLength: 2 }),
  fc.constant({}),
);

const idValue = fc.oneof(
  anyValue,
  fc.integer({ min: 1, max: 1_000_000 }),
  fc.integer({ min: 1, max: 1_000_000 }).map(String),
);
const kindValue = fc.oneof(anyValue, fc.constantFrom(...KINDS, "Consumer", ""));

function idOfModel(value: unknown): number | undefined {
  const asNumber =
    typeof value === "number"
      ? value
      : typeof value === "string" && DECIMAL_WITHOUT_LEADING_ZERO.test(value)
        ? Number(value)
        : undefined;
  return asNumber !== undefined &&
    Number.isSafeInteger(asNumber) &&
    asNumber >= 1
    ? asNumber
    : undefined;
}

interface FieldsOfAnyType {
  readonly id: unknown;
  readonly slug: unknown;
  readonly kind: unknown;
  readonly displayName: unknown;
  readonly status: unknown;
}

function modelOf(fields: FieldsOfAnyType) {
  const id = idOfModel(fields.id);
  const isReadable =
    id !== undefined &&
    typeof fields.slug === "string" &&
    typeof fields.displayName === "string" &&
    typeof fields.status === "string" &&
    KINDS.includes(fields.kind as string);
  return isReadable
    ? {
        id,
        slug: fields.slug,
        kind: fields.kind,
        displayName: fields.displayName,
        status: fields.status,
      }
    : "unreadable";
}

const fieldsOf = fc.record({
  id: idValue,
  slug: anyValue,
  kind: kindValue,
  displayName: anyValue,
  status: anyValue,
});

describe("readableOrganizationOf and the entry predicate, swept", () => {
  it("answers what the rule it replaced answered, for values of every type", () => {
    fc.assert(
      fc.property(fieldsOf, (fields) => {
        expect(readableOrganizationOf(fields)).toEqual(modelOf(fields));
      }),
      { numRuns: 2_000 },
    );
  });

  it("makes an organization the predicate accepts, whatever it was given", () => {
    fc.assert(
      fc.property(fieldsOf, fc.array(fc.string()), (fields, hosts) => {
        const entry = hostDirectoryEntryOf({
          organization: fields,
          hosts,
          canonicalHosts: [],
          isFallbackForUnmappedHosts: false,
        });

        expect(isHostDirectoryEntry(entry)).toBe(true);
      }),
      { numRuns: 1_000 },
    );
  });

  it("makes an entry the predicate accepts even when the hosts or the flag are not what they should be", () => {
    fc.assert(
      fc.property(
        fieldsOf,
        fc.array(anyValue, { maxLength: 4 }),
        anyValue,
        (fields, hosts, flag) => {
          const entry = hostDirectoryEntryOf({
            organization: fields,
            hosts,
            canonicalHosts: [],
            isFallbackForUnmappedHosts: flag,
          });

          expect(isHostDirectoryEntry(entry)).toBe(true);
        },
      ),
      { numRuns: 1_000 },
    );
  });

  it("accepts an organization whose id is a number exactly when readableOrganizationOf reads its fields", () => {
    fc.assert(
      fc.property(
        fieldsOf.filter(({ id }) => typeof id === "number"),
        (fields) => {
          const asEntry = {
            organization: fields,
            hosts: [],
            isFallbackForUnmappedHosts: false,
            canonical: { kind: "none" },
          };

          expect(isHostDirectoryEntry(asEntry)).toBe(
            readableOrganizationOf(fields) !== "unreadable",
          );
        },
      ),
      { numRuns: 1_000 },
    );
  });

  it("refuses an organization whose id is text, which readableOrganizationOf alone reads", () => {
    fc.assert(
      fc.property(
        fieldsOf.filter(({ id }) => typeof id === "string"),
        (fields) => {
          const asEntry = {
            organization: fields,
            hosts: [],
            isFallbackForUnmappedHosts: false,
            canonical: { kind: "none" },
          };

          expect(isHostDirectoryEntry(asEntry)).toBe(false);
        },
      ),
      { numRuns: 500 },
    );
  });
});
