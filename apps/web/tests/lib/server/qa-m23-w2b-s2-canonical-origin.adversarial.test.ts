import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  publicOriginOfCanonicalHost,
  readPublicOrigin,
} from "@/lib/server/public-origin";
import {
  buildAccountMail,
  type AccountMailRequest,
} from "@/lib/server/mail/account-mail-messages";
import roMessages from "@/messages/ro.json";

import { readSource, sourceFilesMatching } from "./server-source-support";

/**
 * M23 W2b S2, adversarial. `publicOriginOfCanonicalHost` makes a link's origin from a stored host, so what it accepts is
 * what a customer is sent to. Asked with every character that the URL standard drops, rewrites or reads as syntax, in
 * every position; with the address forms the standard turns into an IPv4 address; with the bounds of a DNS name; and
 * against a strict reading of what a plain public DNS name is, written here and not taken from the code.
 */
const SWEEP_SEED = 20_261_223;
const PLAN_MIGRATIONS = resolve(
  import.meta.dirname,
  "../../../../../packages/persistence/src/migrations",
);

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** A plain public DNS name as the plan means it (and the mini-review's ruling): lower-case ASCII labels of 1 to 63, 253
 *  characters at most, at least two labels, the last starting with a letter (or the standard reads a number), and
 *  never `localhost` or a name under it. */
function isPlainPublicName(host: string): boolean {
  const labels = host.split(".");
  return (
    host.length >= 1 &&
    host.length <= 253 &&
    labels.length >= 2 &&
    labels.every((label) => LABEL.test(label)) &&
    /^[a-z]/.test(labels[labels.length - 1] ?? "") &&
    labels[labels.length - 1] !== "localhost"
  );
}

const SYNTAX_AND_DROPPED = [
  "\u0000",
  " ",
  "\t",
  "\n",
  "\r",
  "\u000b",
  "\u001f",
  "\u007f",
  "\u00a0",
  "\u0085",
  "\u200b",
  "\u200d",
  "\u202e",
  "\u2028",
  "\ufeff",
  "/",
  "\\",
  "?",
  "#",
  "@",
  "%",
  ":",
  "[",
  "]",
  "<",
  ">",
  "'",
  '"',
  "`",
  "|",
  "^",
  "{",
  "}",
  "*",
  "!",
  "$",
  "&",
  "(",
  ")",
  "+",
  ",",
  ";",
  "=",
  "~",
  "_",
  "\u3002",
  "\uff0e",
  "\uff61",
  "\u00ad",
  "\u00df",
  "\u0130",
  "\uff53",
  "\u212a",
];

describe("every character the URL standard drops, rewrites or reads as syntax", () => {
  it.each(
    SYNTAX_AND_DROPPED.map((character) => [
      JSON.stringify(character),
      character,
    ]),
  )(
    "%s is refused at the start, in the middle, at the end of a host, and as the whole host",
    (_name, character) => {
      for (const host of [
        `${character}shop.example`,
        `shop${character}.example`,
        `shop.exam${character}ple`,
        `shop.example${character}`,
        character,
      ]) {
        expect(
          publicOriginOfCanonicalHost(host),
          JSON.stringify(host),
        ).toBeUndefined();
      }
    },
  );
});

describe("the address forms the URL standard turns into an IPv4 address", () => {
  it.each([
    ["decimal", "127.0.0.1"],
    ["one number", "2130706433"],
    ["octal", "0177.0.0.1"],
    ["octal, one number", "017700000001"],
    ["hex", "0x7f.0.0.1"],
    ["hex, one number", "0x7f000001"],
    ["short", "127.1"],
    ["short, two parts", "127.0.1"],
    ["leading zeros", "00127.0.0.1"],
    ["a public address", "203.0.113.7"],
    ["a public address, short", "203.7"],
    ["out of range", "256.1.1.1"],
    ["five parts", "1.2.3.4.5"],
    ["an address with a hex last part", "1.2.3.0x4"],
    ["any", "0"],
    ["a number", "1e3"],
    ["the unspecified address", "0.0.0.0"],
    ["the metadata address", "169.254.169.254"],
  ])("%s (%s) is no origin", (_name, host) => {
    expect(publicOriginOfCanonicalHost(host)).toBeUndefined();
  });

  it.each([
    ["an IPv6 literal", "[::1]"],
    ["an IPv6 address without brackets", "::1"],
    ["an IPv6 address with a port", "[::1]:8443"],
    ["an IPv4-mapped IPv6 address", "[::ffff:127.0.0.1]"],
  ])("%s is no origin", (_name, host) => {
    expect(publicOriginOfCanonicalHost(host)).toBeUndefined();
  });
});

describe("the bounds of a DNS name", () => {
  const label63 = "a".repeat(63);
  const label64 = "a".repeat(64);

  it.each([
    ["a label of 63", `${label63}.example`, true],
    ["a label of 64", `${label64}.example`, false],
    [
      "a name of exactly 253",
      [label63, label63, label63, "a".repeat(61)].join("."),
      true,
    ],
    [
      "a name of 254",
      [label63, label63, label63, "a".repeat(62)].join("."),
      false,
    ],
    ["an empty label in the middle", "a..example", false],
    ["an empty first label", ".example", false],
    ["a trailing dot", "shop.example.", false],
    ["only a dot", ".", false],
    ["the empty host", "", false],
    ["a label that begins with a hyphen", "-a.example", false],
    ["a label that ends with a hyphen", "a-.example", false],
    ["a hyphen pair, as in punycode", "xn--bcher-kva.example", true],
    ["a last label that begins with a digit", "shop.1com", false],
    ["a last label of letters and digits", "shop.c0m", true],
    ["one label (ruling: a single-label host is no origin)", "intranet", false],
    ["one label of letters", "shop", false],
    ["two labels, the shortest", "a.b", true],
    ["a name under localhost, one level", "a.localhost", false],
    ["a name under localhost, two levels", "a.b.localhost", false],
    ["a name that only contains localhost", "localhost.example", true],
    ["a name that ends in localhost without a dot", "xlocalhost", false],
    ["a name under a label that ends in localhost", "a.xlocalhost", true],
    [
      "a name under localhost, with localhost inside",
      "a.localhost.example",
      true,
    ],
  ] as const)("%s", (_name, host, isAccepted) => {
    const origin = publicOriginOfCanonicalHost(host);

    expect(origin !== undefined, host.slice(0, 40)).toBe(isAccepted);
    if (isAccepted) expect(origin).toBe(`https://${host}`);
  });

  it("loopback and its relatives: `localhost`, its upper case, its trailing dot and the loopback addresses are refused", () => {
    for (const host of [
      "localhost",
      "LOCALHOST",
      "localhost.",
      "127.0.0.1",
      "[::1]",
      "0.0.0.0",
      "127.1",
    ]) {
      expect(publicOriginOfCanonicalHost(host), host).toBeUndefined();
    }
  });
});

describe("what it accepts, against a strict reading of a plain public name", () => {
  const hostCharacter = fc.constantFrom(
    ..."abcxyz019-._:/@%#?\\ \t\n[]ABCÄß".split(""),
  );

  it("is `https://` and the host, exactly, for every host a strict reader accepts, and nothing for any other, over arbitrary strings", () => {
    fc.assert(
      fc.property(
        fc
          .array(hostCharacter, { maxLength: 30 })
          .map((chars) => chars.join("")),
        (host) => {
          const origin = publicOriginOfCanonicalHost(host);

          expect(origin !== undefined).toBe(isPlainPublicName(host));
          if (origin !== undefined) expect(origin).toBe(`https://${host}`);
        },
      ),
      { seed: SWEEP_SEED, numRuns: 20_000 },
    );
  });

  it("never lets an accepted origin be rewritten by the URL standard: it is its own `origin`, with the https scheme, no port and no credentials", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z0-9.-]{0,40}$/), (host) => {
        const origin = publicOriginOfCanonicalHost(host);
        if (origin === undefined) return;
        const url = new URL(origin);

        expect(url.origin).toBe(origin);
        expect(url.protocol).toBe("https:");
        expect(url.port).toBe("");
        expect(url.username + url.password).toBe("");
        expect(url.pathname).toBe("/");
        expect(url.search + url.hash).toBe("");
      }),
      { seed: SWEEP_SEED, numRuns: 5_000 },
    );
  });

  it("is not a non-string's origin: a value of any other type, an object with `toString`, an array of one host, is none", () => {
    for (const value of [
      undefined,
      null,
      7,
      true,
      ["shop.example"],
      { toString: () => "shop.example" },
      new String("shop.example"),
      Symbol("shop.example"),
    ]) {
      expect(publicOriginOfCanonicalHost(value)).toBeUndefined();
    }
  });
});

describe("what a host the table can hold becomes", () => {
  const MIGRATIONS = readdirSqlOf();
  const tableAccepts = (host: string): boolean =>
    host.length >= 1 &&
    host.length <= 253 &&
    host === host.toLowerCase() &&
    !host.includes(":") &&
    !host.endsWith(".") &&
    /^[a-z0-9_.-]+$/.test(host);

  function readdirSqlOf(): string {
    return [
      readFileSync(
        resolve(PLAN_MIGRATIONS, "0036_create_organizations.sql"),
        "utf8",
      ),
      readFileSync(
        resolve(PLAN_MIGRATIONS, "0056_organization_host_and_id_checks.sql"),
        "utf8",
      ),
    ].join("\n");
  }

  it("is held to the checks the migrations write: length, lower case, no port, no trailing dot, the alphabet", () => {
    expect(MIGRATIONS).toContain("char_length(host) between 1 and 253");
    expect(MIGRATIONS).toContain("host = lower(host)");
    expect(MIGRATIONS).toContain("host !~ ':'");
    expect(MIGRATIONS).toContain("[.]$");
    expect(MIGRATIONS).toContain("host ~ '^[a-z0-9_.-]+$'");
  });

  it.each([
    ["a name under a reserved top-level label", "shop.local"],
    ["a name under `.internal`", "shop.internal"],
    ["a name under `.invalid`", "shop.invalid"],
    ["a name under `.test`", "shop.test"],
    ["a name under `.example`", "shop.example"],
    ["a name that looks like an address but ends in a letter", "1.2.3.a"],
  ])(
    "%s (%s) is a host the table holds and an origin the maker gives, with no check that it is reachable from outside",
    (_what, host) => {
      expect(tableAccepts(host)).toBe(true);
      expect(publicOriginOfCanonicalHost(host)).toBe(`https://${host}`);
    },
  );

  it.each([
    ["an underscore", "a_b.example"],
    ["a leading dot", ".example"],
    ["an empty label", "a..example"],
    ["a leading hyphen", "-a.example"],
    ["an address", "203.0.113.7"],
    ["a label of 64", `${"a".repeat(64)}.example`],
    ["the loopback name", "localhost"],
    [
      "a subdomain of `localhost`, which a browser sends to the visitor's own machine",
      "a.localhost",
    ],
    ["a name with no dot, which only a search domain resolves", "intranet"],
  ])(
    "%s (%s) is a host the table can hold and the maker refuses, so that organization has no origin and no mail",
    (_what, host) => {
      expect(tableAccepts(host)).toBe(true);
      expect(publicOriginOfCanonicalHost(host)).toBeUndefined();
    },
  );

  it("makes no link for `a.localhost`; a name that stays accepted makes one a customer's browser can open at the shop", () => {
    expect(publicOriginOfCanonicalHost("a.localhost")).toBeUndefined();
    const origin = publicOriginOfCanonicalHost("shop.acme.example");
    if (origin === undefined) throw new Error("shop.acme.example was refused");
    const request: AccountMailRequest = {
      kind: "confirm-email",
      locale: "ro",
      link: { origin, token: "Zx9_-".repeat(8) + "abc" },
    };

    const mail = buildAccountMail(request, roMessages);

    expect(mail.text).toContain(
      "https://shop.acme.example/ro/account/verify-email#t=",
    );
  });

  it("leaves `readPublicOrigin` as it was: the deployment's own variable still accepts a name under localhost (the refusal is the canonical host's alone)", () => {
    expect(
      readPublicOrigin({ LEMNARIA_PUBLIC_ORIGIN: "https://a.localhost" })
        .status,
    ).toBe("configured");
    expect(
      readPublicOrigin({ LEMNARIA_PUBLIC_ORIGIN: "https://intranet" }).status,
    ).toBe("configured");
  });
});

describe("who can make an origin", () => {
  it("is called by the identity module and by no other production source", () => {
    const callers = sourceFilesMatching(/publicOriginOfCanonicalHost\(/)
      .filter((file) => !file.endsWith("public-origin.ts"))
      .sort();

    expect(callers).toEqual([
      "lib/server/organization/organization-mail-identity.ts",
    ]);
  });

  it("is one of two places that cast to the brand, and both read the same `originKindOf`", () => {
    const source = readSource("lib/server/public-origin.ts");

    expect(source.match(/as PublicOrigin/g)).toHaveLength(2);
    expect(source.match(/originKindOf\(/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
