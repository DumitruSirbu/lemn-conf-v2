import { fc, test as propertyTest } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { FakeOrganizationDirectory } from "../src/fake-organization-directory.js";
import type { FakeOrganization } from "../src/fake-organization-directory.js";
import {
  EVERY,
  InvalidOrganizationIdError,
  OrganizationDirectoryError,
  UNMAPPED_HOST,
  hostDirectoryEntryOf,
  isStoredHostShape,
  isUnmappedHost,
  parseOrganizationId,
} from "../src/organization-directory.js";
import type {
  HostResolution,
  OrganizationKind,
} from "../src/organization-directory.js";

/** Test organizations carry ids of 3 and above, never 2 (ADR 0151): a statement that forgets its organization lands in 2. */
const CONSUMER = anOrganization({ id: 1, slug: "platform", kind: "consumer" });
const FALLBACK = anOrganization({
  id: 2,
  slug: "lemnaria",
  kind: "manufacturer",
  isFallback: true,
});
const NORTH = anOrganization({ id: 3, slug: "north", kind: "manufacturer" });
const SOUTH = anOrganization({ id: 4, slug: "south", kind: "manufacturer" });

function anOrganization(fields: {
  readonly id: number;
  readonly slug: string;
  readonly kind: FakeOrganization["kind"];
  readonly isFallback?: boolean;
}): FakeOrganization {
  return {
    id: parseOrganizationId(fields.id),
    slug: fields.slug,
    kind: fields.kind,
    displayName: fields.slug,
    status: "active",
    isFallbackForUnmappedHosts: fields.isFallback ?? false,
  };
}

function publicFields(organization: FakeOrganization) {
  const { id, slug, kind, displayName, status } = organization;
  return { id, slug, kind, displayName, status };
}

function directoryOf(
  organizations: readonly FakeOrganization[],
  domains: readonly (readonly [string, FakeOrganization])[] = [],
): FakeOrganizationDirectory {
  return new FakeOrganizationDirectory({
    organizations,
    domains: domains.map(([host, organization]) => ({
      host,
      organizationId: organization.id,
    })),
  });
}

describe("parseOrganizationId", () => {
  it.each([
    ["the consumer platform's id", 1, 1],
    ["a whole number", 42, 42],
    [
      "the largest safe integer",
      Number.MAX_SAFE_INTEGER,
      Number.MAX_SAFE_INTEGER,
    ],
    ["the decimal text a bigint column comes back as", "3", 3],
    ["a long decimal text", "9007199254740991", Number.MAX_SAFE_INTEGER],
  ])("accepts %s", (_name, value, expected) => {
    expect(parseOrganizationId(value)).toBe(expected);
  });

  it.each([
    ["zero", 0],
    ["a negative number", -1],
    ["a fraction", 1.5],
    ["NaN", Number.NaN],
    ["infinity", Number.POSITIVE_INFINITY],
    ["an integer beyond the safe range", Number.MAX_SAFE_INTEGER + 1],
    ["the text zero", "0"],
    ["text with a leading zero", "01"],
    ["the empty text", ""],
    ["text with a leading space", " 1"],
    ["text with a trailing line feed", "1\n"],
    ["exponent text", "1e3"],
    ["signed text", "-1"],
    ["decimal text beyond the safe range", "9007199254740993"],
    ["negative zero", -0],
    ["a plus sign", "+1"],
    ["a full-width digit", "１"],
    ["an Arabic-Indic digit", "٣"],
    ["a Number object", new Number(3)],
    ["a String object", new String("3")],
    ["a symbol", Symbol("3")],
    ["a function", () => 3],
    ["digit separators", "1_000"],
    ["hexadecimal text", "0x10"],
    ["a decimal point", "1.0"],
    ["text with a trailing space", "1 "],
    ["text with a trailing NUL", "1\0"],
    ["the smallest positive double", Number.MIN_VALUE],
    ["just under one", 0.9999999999999999],
    ["four hundred digits", "9".repeat(400)],
    ["a one followed by four hundred zeros", `1${"0".repeat(400)}`],
    ["a Date", new Date(3)],
    ["null", null],
    ["undefined", undefined],
    ["an object", {}],
    ["an array", [1]],
    ["a boolean", true],
    ["a bigint", BigInt(1)],
  ])("throws a domain error for %s, never answering null", (_name, value) => {
    expect(() => parseOrganizationId(value)).toThrow(
      InvalidOrganizationIdError,
    );
  });

  propertyTest.prop([fc.anything()])(
    "answers a safe integer of at least 1 or throws the domain error, for any value",
    (value) => {
      const outcome = (() => {
        try {
          return parseOrganizationId(value);
        } catch (error) {
          return error;
        }
      })();

      if (outcome instanceof InvalidOrganizationIdError) return;
      expect(Number.isSafeInteger(outcome)).toBe(true);
      expect(outcome as number).toBeGreaterThanOrEqual(1);
    },
  );

  propertyTest.prop([fc.string()])(
    "accepts a string only as its own decimal text",
    (text) => {
      try {
        expect(String(parseOrganizationId(text))).toBe(text);
      } catch (error) {
        expect(error).toBeInstanceOf(InvalidOrganizationIdError);
      }
    },
  );
});

describe("isStoredHostShape", () => {
  it.each([
    "localhost",
    "lemnaria.example",
    "shop.north.example.com",
    "xn--caf-dma.example",
    "a",
    "a".repeat(253),
    "under_score.example",
    "-",
    ".example",
    "a..b",
    "127.0.0.1",
  ])("admits %s", (host) => {
    expect(isStoredHostShape(host)).toBe(true);
  });

  it.each([
    ["the empty host", ""],
    ["upper case", "Lemnaria.example"],
    ["a port", "localhost:4320"],
    ["a trailing dot", "lemnaria.example."],
    ["254 characters", "a".repeat(254)],
    ["a NUL", "lemnaria\0.example"],
    ["a lone surrogate", "lemnaria\ud800.example"],
    ["a space", "lemnaria .example"],
    ["a path", "lemnaria.example/x"],
    ["user-info", "user@lemnaria.example"],
    ["an IPv6 literal", "[::1]"],
    ["a lone dot", "."],
    ["253 characters ending in a dot", `${"a".repeat(252)}.`],
    ["253 two-byte characters", "é".repeat(253)],
    ["a trailing line feed", "lemnaria.example\n"],
  ])("refuses %s", (_name, host) => {
    expect(isStoredHostShape(host)).toBe(false);
  });

  it.each([
    ["null", null],
    ["undefined", undefined],
    ["a number", 1],
    ["an array of one host", ["localhost"]],
    ["a String object", new String("localhost")],
  ])("refuses %s without throwing", (_name, value) => {
    expect(isStoredHostShape(value)).toBe(false);
  });

  propertyTest.prop([fc.string({ unit: "binary" })])(
    "admits nothing that the table's checks (lower case, no port, no trailing dot, 1 to 253 characters) would refuse",
    (host) => {
      if (!isStoredHostShape(host)) return;
      expect(host).toBe(host.toLowerCase());
      expect(host).not.toContain(":");
      expect(host.endsWith(".")).toBe(false);
      expect(Array.from(host).length).toBeGreaterThanOrEqual(1);
      expect(Array.from(host).length).toBeLessThanOrEqual(253);
    },
  );
});

describe("UNMAPPED_HOST", () => {
  it("is a frozen value that says so, and is told apart from an organization", () => {
    expect(Object.isFrozen(UNMAPPED_HOST)).toBe(true);
    expect(isUnmappedHost(UNMAPPED_HOST)).toBe(true);
    expect(isUnmappedHost(publicFields(NORTH))).toBe(false);
  });

  it("is told apart from a host directory entry, which has no kind of its own", () => {
    const entry = {
      organization: publicFields(NORTH),
      hosts: ["north.example"],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "none" },
    } as const;

    expect(isUnmappedHost(entry)).toBe(false);
    expect(isUnmappedHost({ kind: "unmapped-host" })).toBe(true);
  });
});

describe("FakeOrganizationDirectory.resolveHost", () => {
  it("answers the organization a mapped host belongs to", async () => {
    const directory = directoryOf(
      [CONSUMER, FALLBACK, NORTH, SOUTH],
      [
        ["north.example", NORTH],
        ["south.example", SOUTH],
      ],
    );

    expect(await directory.resolveHost("north.example")).toEqual(
      publicFields(NORTH),
    );
    expect(await directory.resolveHost("south.example")).toEqual(
      publicFields(SOUTH),
    );
  });

  it("answers the fallback organization for a host that is not mapped", async () => {
    const directory = directoryOf(
      [CONSUMER, FALLBACK, NORTH],
      [["north.example", NORTH]],
    );

    expect(await directory.resolveHost("localhost")).toEqual(
      publicFields(FALLBACK),
    );
  });

  it("answers UNMAPPED_HOST, never null, when the host is not mapped and no organization is the fallback", async () => {
    const directory = directoryOf(
      [CONSUMER, NORTH],
      [["north.example", NORTH]],
    );

    expect(await directory.resolveHost("localhost")).toBe(UNMAPPED_HOST);
    expect(await directory.resolveHost("north.example")).toEqual(
      publicFields(NORTH),
    );
  });

  it("answers the mapped organization before the fallback when a host is both", async () => {
    const directory = directoryOf(
      [FALLBACK, NORTH],
      [["lemnaria.example", NORTH]],
    );

    expect(await directory.resolveHost("lemnaria.example")).toEqual(
      publicFields(NORTH),
    );
  });

  it("does not map a host that is not of the stored shape, even when its lower case is mapped", async () => {
    const directory = directoryOf(
      [FALLBACK, NORTH],
      [["north.example", NORTH]],
    );

    for (const host of [
      "North.Example",
      "north.example:443",
      "north.example.",
    ]) {
      expect(await directory.resolveHost(host), host).toEqual(
        publicFields(FALLBACK),
      );
    }
  });

  it.each([
    [
      "two fallback organizations",
      [
        FALLBACK,
        anOrganization({
          id: 5,
          slug: "other",
          kind: "manufacturer",
          isFallback: true,
        }),
      ],
      [],
      /at most one fallback for unmapped hosts is allowed/,
    ],
    [
      "two consumer organizations",
      [CONSUMER, anOrganization({ id: 5, slug: "other", kind: "consumer" })],
      [],
      /at most one consumer organization is allowed/,
    ],
    [
      "two organizations with one id",
      [NORTH, anOrganization({ id: 3, slug: "other", kind: "manufacturer" })],
      [],
      /organization id may appear only once/,
    ],
    [
      "two organizations with one slug",
      [NORTH, anOrganization({ id: 5, slug: "north", kind: "manufacturer" })],
      [],
      /organization slug may appear only once/,
    ],
    [
      "a host mapped twice",
      [NORTH, SOUTH],
      [
        ["north.example", NORTH],
        ["north.example", SOUTH],
      ],
      /host may appear only once/,
    ],
    [
      "a host mapped to an organization that does not exist",
      [NORTH],
      [["south.example", SOUTH]],
      /only be mapped to an organization that exists/,
    ],
  ] as const)(
    "refuses to be made with %s, as the tables would",
    (_name, organizations, domains, reason) => {
      expect(() => directoryOf(organizations, domains)).toThrow(reason);
    },
  );

  describe.each([
    ["with a fallback", [CONSUMER, FALLBACK, NORTH]],
    ["without a fallback", [CONSUMER, NORTH]],
  ] as const)("for any string, %s", (_name, organizations) => {
    const directory = directoryOf(organizations, [["north.example", NORTH]]);
    const answerable: readonly HostResolution[] = [
      ...organizations.map(publicFields),
      UNMAPPED_HOST,
    ];

    propertyTest.prop([fc.string({ unit: "binary", maxLength: 300 })])(
      "answers an organization or UNMAPPED_HOST, never null, and never throws",
      async (host) => {
        const answer = await directory.resolveHost(host);

        expect(answer).not.toBeNull();
        expect(answerable).toContainEqual(answer);
      },
    );

    propertyTest.prop([fc.string({ unit: "binary", maxLength: 300 })])(
      "answers a host that is not of the stored shape as it answers an unmapped one",
      async (host) => {
        fc.pre(!isStoredHostShape(host));

        expect(await directory.resolveHost(host)).toEqual(
          await directory.resolveHost("unmapped.invalid"),
        );
      },
    );
  });

  it("answers a malformed host rather than rejecting", async () => {
    const directory = directoryOf([FALLBACK]);

    await expect(directory.resolveHost("\0")).resolves.toEqual(
      publicFields(FALLBACK),
    );
  });
});

describe("FakeOrganizationDirectory.listOrganizations", () => {
  const SUSPENDED = { ...SOUTH, status: "suspended" };
  const everything = [CONSUMER, FALLBACK, NORTH, SUSPENDED];

  it("lists every organization, whatever its kind or status, in id order, when both dimensions are EVERY", async () => {
    const directory = directoryOf([...everything].reverse());

    const listed = await directory.listOrganizations({
      kinds: EVERY,
      statuses: EVERY,
    });

    expect(listed).toEqual(everything.map(publicFields));
  });

  it("names kinds: manufacturers exclude the consumer platform", async () => {
    const listed = await directoryOf(everything).listOrganizations({
      kinds: ["manufacturer"],
      statuses: EVERY,
    });

    expect(listed.map(({ id }) => id)).toEqual([2, 3, 4]);
  });

  it("names statuses: a suspended organization is listed only when its status is named", async () => {
    const directory = directoryOf(everything);

    const active = await directory.listOrganizations({
      kinds: EVERY,
      statuses: ["active"],
    });
    const suspended = await directory.listOrganizations({
      kinds: EVERY,
      statuses: ["suspended"],
    });

    expect(active.map(({ id }) => id)).toEqual([1, 2, 3]);
    expect(suspended.map(({ id }) => id)).toEqual([4]);
  });

  it("treats an empty list as admitting nothing, never everything", async () => {
    const directory = directoryOf(everything);

    expect(
      await directory.listOrganizations({ kinds: [], statuses: EVERY }),
    ).toEqual([]);
    expect(
      await directory.listOrganizations({ kinds: EVERY, statuses: [] }),
    ).toEqual([]);
  });

  it("answers public fields only, never the fallback flag", async () => {
    const [first] = await directoryOf([FALLBACK]).listOrganizations({
      kinds: EVERY,
      statuses: EVERY,
    });

    expect(first).toEqual(publicFields(FALLBACK));
    expect(first).not.toHaveProperty("isFallbackForUnmappedHosts");
  });
});

/** A field the table would refuse, put where the type forbids it, as a driver's row would hold it. */
function unreadable(organization: FakeOrganization): FakeOrganization {
  return { ...organization, kind: "tenant" as unknown as OrganizationKind };
}

describe("FakeOrganizationDirectory.readHostDirectory", () => {
  it("answers every organization in id order, of any status, with its hosts in code-unit order and its fallback flag", async () => {
    const suspendedFallback = {
      ...FALLBACK,
      status: "suspended",
    };
    const directory = directoryOf(
      [SOUTH, suspendedFallback, CONSUMER, NORTH],
      [
        ["www.north.example", NORTH],
        ["a-north.example", NORTH],
        ["north.example", NORTH],
        ["south.example", SOUTH],
      ],
    );

    expect(await directory.readHostDirectory()).toEqual([
      {
        organization: publicFields(CONSUMER),
        hosts: [],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
      {
        organization: publicFields(suspendedFallback),
        hosts: [],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
      {
        organization: publicFields(NORTH),
        hosts: ["a-north.example", "north.example", "www.north.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
      {
        organization: publicFields(SOUTH),
        hosts: ["south.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ]);
  });

  it("answers an empty list for a directory with no organization, and no fallback flag when none is the fallback", async () => {
    expect(await directoryOf([]).readHostDirectory()).toEqual([]);
    const entries = await directoryOf([NORTH, SOUTH]).readHostDirectory();
    expect(
      entries.map(
        ({ isFallbackForUnmappedHosts }) => isFallbackForUnmappedHosts,
      ),
    ).toEqual([false, false]);
  });

  it("answers an organization the table would refuse as unreadable, with its hosts and flag kept, and leaves its neighbours readable", async () => {
    const directory = directoryOf(
      [unreadable(FALLBACK), NORTH],
      [
        ["lemnaria.example", FALLBACK],
        ["north.example", NORTH],
      ],
    );

    expect(await directory.readHostDirectory()).toEqual([
      {
        organization: "unreadable",
        hosts: ["lemnaria.example"],
        isFallbackForUnmappedHosts: true,
        canonical: { kind: "none" },
      },
      {
        organization: publicFields(NORTH),
        hosts: ["north.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ]);
  });

  it("answers an organization of an id the directory refuses as unreadable", async () => {
    const zero = { ...NORTH, id: 0 as FakeOrganization["id"] };

    const [entry] = await directoryOf([zero]).readHostDirectory();

    expect(entry?.organization).toBe("unreadable");
  });

  it("gives the unreadable organization's hosts and the fallback the same failure Neon gives, and lists it nowhere", async () => {
    const directory = directoryOf(
      [unreadable(FALLBACK), NORTH],
      [
        ["lemnaria.example", FALLBACK],
        ["north.example", NORTH],
      ],
    );

    await expect(directory.resolveHost("lemnaria.example")).rejects.toThrow(
      OrganizationDirectoryError,
    );
    await expect(directory.resolveHost("unmapped.example")).rejects.toThrow(
      OrganizationDirectoryError,
    );
    await expect(
      directory.listOrganizations({ kinds: EVERY, statuses: EVERY }),
    ).rejects.toThrow(OrganizationDirectoryError);
    expect(await directory.resolveHost("north.example")).toEqual(
      publicFields(NORTH),
    );
  });

  it("answers fresh data each time: a caller that edits an answer changes no later one", async () => {
    const directory = directoryOf([NORTH], [["north.example", NORTH]]);

    const [first] = await directory.readHostDirectory();
    (first?.hosts as string[]).push("evil.example");

    const [second] = await directory.readHostDirectory();
    expect(second?.hosts).toEqual(["north.example"]);
    expect(second).not.toBe(first);
  });
});

describe("hostDirectoryEntryOf, the one rule both directories build an entry by", () => {
  const FIELDS = {
    id: 3,
    slug: "north",
    kind: "manufacturer",
    displayName: "North",
    status: "active",
  };

  it("keeps the text hosts in code-unit order and leaves the caller's list as it was", () => {
    const hosts = ["b.example", "a_b.example", "a-b.example", "a.example"];

    const entry = hostDirectoryEntryOf({
      organization: FIELDS,
      hosts,
      canonicalHosts: [],
      isFallbackForUnmappedHosts: true,
    });

    expect(entry).toEqual({
      organization: { ...FIELDS, id: 3 },
      hosts: ["a-b.example", "a.example", "a_b.example", "b.example"],
      isFallbackForUnmappedHosts: true,
      canonical: { kind: "none" },
    });
    expect(hosts[0]).toBe("b.example");
  });

  it.each([
    ["a text", "t"],
    ["a number", 1],
    ["null", null],
    ["undefined", undefined],
  ])(
    "makes the organization unreadable and not the fallback for a fallback flag that is %s, keeping its hosts",
    (_name, flag) => {
      expect(
        hostDirectoryEntryOf({
          organization: FIELDS,
          hosts: ["n.example"],
          canonicalHosts: [],
          isFallbackForUnmappedHosts: flag,
        }),
      ).toEqual({
        organization: "unreadable",
        hosts: ["n.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      });
    },
  );

  it("makes the organization unreadable for a host that is not text, and keeps the hosts that are", () => {
    expect(
      hostDirectoryEntryOf({
        organization: FIELDS,
        hosts: ["n.example", 7, null],
        canonicalHosts: [],
        isFallbackForUnmappedHosts: false,
      }),
    ).toEqual({
      organization: "unreadable",
      hosts: ["n.example"],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "none" },
    });
  });
});

describe("FakeOrganizationDirectory.readHostDirectory, judged as the Neon directory judges", () => {
  it("answers a fallback flag that is not a boolean as unreadable and not the fallback", async () => {
    const planted = {
      ...NORTH,
      isFallbackForUnmappedHosts: "t" as unknown as boolean,
    };

    expect(
      await directoryOf(
        [planted],
        [["n.example", planted]],
      ).readHostDirectory(),
    ).toEqual([
      {
        organization: "unreadable",
        hosts: ["n.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ]);
  });

  it("answers an organization with a host that is not text as unreadable, keeping its other hosts", async () => {
    const directory = new FakeOrganizationDirectory({
      organizations: [NORTH],
      domains: [
        { host: "n.example", organizationId: NORTH.id },
        { host: 7 as unknown as string, organizationId: NORTH.id },
      ],
    });

    expect(await directory.readHostDirectory()).toEqual([
      {
        organization: "unreadable",
        hosts: ["n.example"],
        isFallbackForUnmappedHosts: false,
        canonical: { kind: "none" },
      },
    ]);
  });
});

describe("the canonical host of an entry (M23 W2b D1)", () => {
  const BASE = {
    organization: publicFields(NORTH),
    hosts: ["a.example", "b.example"],
    isFallbackForUnmappedHosts: false,
  };

  it.each([
    ["no canonical row", [], { kind: "none" }],
    ["one canonical row", ["b.example"], { kind: "host", host: "b.example" }],
    ["two canonical rows", ["a.example", "b.example"], { kind: "none" }],
    ["one row twice", ["a.example", "a.example"], { kind: "none" }],
    [
      "a canonical host that is not one of the hosts",
      ["c.example"],
      { kind: "none" },
    ],
    ["a canonical host that is not text", [7], { kind: "none" }],
    ["a canonical host that is null", [null], { kind: "none" }],
  ])("is read from %s", (_name, canonicalHosts, expected) => {
    const entry = hostDirectoryEntryOf({ ...BASE, canonicalHosts });

    expect(entry.canonical).toEqual(expected);
    expect(entry.organization).toEqual(publicFields(NORTH));
  });

  it("never makes an organization unreadable, whatever the canonical rows say", () => {
    for (const canonicalHosts of [
      [],
      ["a.example"],
      ["a.example", "b.example"],
      [1, {}],
    ]) {
      expect(
        hostDirectoryEntryOf({ ...BASE, canonicalHosts }).organization,
      ).not.toBe("unreadable");
    }
  });
});

describe("FakeOrganizationDirectory and the canonical host", () => {
  const FIRST = { host: "a.example", organizationId: NORTH.id };
  const SECOND = { host: "b.example", organizationId: NORTH.id };
  const TWO_HOSTS = [FIRST, SECOND];

  it("answers none by default, and the one host a domain names canonical", async () => {
    const none = new FakeOrganizationDirectory({
      organizations: [NORTH, SOUTH],
      domains: TWO_HOSTS,
    });
    const one = new FakeOrganizationDirectory({
      organizations: [NORTH, SOUTH],
      domains: [FIRST, { ...SECOND, isCanonical: true }],
    });

    expect(
      (await none.readHostDirectory()).map(({ canonical }) => canonical),
    ).toEqual([{ kind: "none" }, { kind: "none" }]);
    expect(
      (await one.readHostDirectory()).map(({ canonical }) => canonical),
    ).toEqual([{ kind: "host", host: "b.example" }, { kind: "none" }]);
  });

  it("refuses to be made with two canonical hosts for one organization, as 0056 will", () => {
    expect(
      () =>
        new FakeOrganizationDirectory({
          organizations: [NORTH],
          domains: TWO_HOSTS.map((domain) => ({
            ...domain,
            isCanonical: true,
          })),
        }),
    ).toThrow(/canonical host for one organization may appear only once/);
  });

  it("allows one canonical host for each of two organizations", () => {
    expect(
      () =>
        new FakeOrganizationDirectory({
          organizations: [NORTH, SOUTH],
          domains: [
            { host: "n.example", organizationId: NORTH.id, isCanonical: true },
            { host: "s.example", organizationId: SOUTH.id, isCanonical: true },
          ],
        }),
    ).not.toThrow();
  });
});

describe("FakeOrganizationDirectory.readHostEntry", () => {
  const CANONICAL_NORTH_HOSTS = [
    { host: "www.north.example", organizationId: NORTH.id },
    { host: "north.example", organizationId: NORTH.id, isCanonical: true },
  ];

  it("answers the whole entry of the organization that maps the host, all its hosts and its canonical one, whichever host is asked", async () => {
    const directory = new FakeOrganizationDirectory({
      organizations: [FALLBACK, NORTH],
      domains: CANONICAL_NORTH_HOSTS,
    });

    expect(await directory.readHostEntry("www.north.example")).toEqual({
      organization: publicFields(NORTH),
      hosts: ["north.example", "www.north.example"],
      isFallbackForUnmappedHosts: false,
      canonical: { kind: "host", host: "north.example" },
    });
  });

  it("answers UNMAPPED_HOST for an unmapped host even when a fallback organization exists, never the fallback", async () => {
    const directory = directoryOf(
      [FALLBACK, NORTH],
      [["north.example", NORTH]],
    );

    expect(await directory.readHostEntry("new.example")).toBe(UNMAPPED_HOST);
    expect(await directory.resolveHost("new.example")).toMatchObject({
      slug: "lemnaria",
    });
  });

  it("matches the whole host, never the slug or a first label", async () => {
    const directory = directoryOf([NORTH], [["north.example", NORTH]]);

    expect(await directory.readHostEntry("north")).toBe(UNMAPPED_HOST);
    expect(await directory.readHostEntry("north.other.example")).toBe(
      UNMAPPED_HOST,
    );
  });

  it.each(["North.Example", "north.example:443", "north.example.", ""])(
    "answers UNMAPPED_HOST for %j, which is not of the stored shape",
    async (host) => {
      const directory = directoryOf([NORTH], [["north.example", NORTH]]);

      expect(await directory.readHostEntry(host)).toBe(UNMAPPED_HOST);
    },
  );

  it("answers a suspended organization with its status untouched", async () => {
    const suspended = { ...NORTH, status: "suspended" };
    const directory = directoryOf([suspended], [["north.example", suspended]]);

    expect(await directory.readHostEntry("north.example")).toMatchObject({
      organization: { status: "suspended" },
    });
  });

  it("refuses, as unexpected-answer, an organization the table would not allow, as resolveHost does", async () => {
    const unreadable = { ...NORTH, kind: "tenant" as never };
    const directory = directoryOf(
      [unreadable],
      [["north.example", unreadable]],
    );

    await expect(
      directory.readHostEntry("north.example"),
    ).rejects.toMatchObject({ failure: "unexpected-answer" });
  });

  it("answers a copy: changing the answer changes nothing the directory holds", async () => {
    const directory = directoryOf([NORTH], [["north.example", NORTH]]);
    const first = await directory.readHostEntry("north.example");
    if (isUnmappedHost(first)) throw new Error("the host should be mapped");
    (first.hosts as string[]).push("tampered.example");

    expect(await directory.readHostEntry("north.example")).toMatchObject({
      hosts: ["north.example"],
    });
  });
});
