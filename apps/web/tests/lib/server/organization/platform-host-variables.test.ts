import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  PLATFORM_SIGNUP_HOST_VARIABLE,
  readPlatformSignupHost,
  readTenantApex,
  TENANT_APEX_VARIABLE,
  type PlatformHostEnvironment,
} from "@/lib/server/organization/platform-host-variables";

// eslint-disable-next-line no-restricted-imports -- the batch's apex rule is persistence's and not exported from its entry point; this test holds the reader to it.
import {
  LONGEST_TENANT_APEX,
  requireTenantApexShape,
} from "../../../../../../packages/persistence/src/tenant-apex-shape";
import { readSource, sourceFilesMatching } from "../server-source-support";

// The two owner variables of the sign-up wave (parent plan 5.1): `TENANT_APEX`, absent meaning provisioning refuses, and
// `PLATFORM_SIGNUP_HOST`, absent meaning sign-up is off. Pure readers over an environment handed in.

const READERS = [
  ["TENANT_APEX", TENANT_APEX_VARIABLE, readTenantApex],
  [
    "PLATFORM_SIGNUP_HOST",
    PLATFORM_SIGNUP_HOST_VARIABLE,
    readPlatformSignupHost,
  ],
] as const;

describe.each(READERS)("the reader of %s", (name, variable, read) => {
  function reading(value: unknown) {
    return read({ [variable]: value } as PlatformHostEnvironment);
  }

  it("is named by the variable the owner sets", () => {
    expect(variable).toBe(name);
  });

  it("answers absent for an environment that has no such member, and for one that holds it as undefined", () => {
    expect(read({})).toEqual({ kind: "absent", variable });
    expect(reading(undefined)).toEqual({ kind: "absent", variable });
  });

  it("answers absent for no member even when the other variable is set, and when the name is only inherited", () => {
    const other =
      variable === TENANT_APEX_VARIABLE
        ? PLATFORM_SIGNUP_HOST_VARIABLE
        : TENANT_APEX_VARIABLE;
    const inherited = Object.create({ [variable]: "sirbu.xyz" }) as object;

    expect(read({ [other]: "sirbu.xyz" })).toEqual({
      kind: "absent",
      variable,
    });
    expect(read(inherited as PlatformHostEnvironment)).toEqual({
      kind: "absent",
      variable,
    });
  });

  it.each([
    "sirbu.xyz",
    "signup.sirbu.xyz",
    "xn--bcher-kva.example",
    "a-b.c-d.example",
    "a1.example",
    `${"a".repeat(63)}.example`,
  ])("answers the host %j as it is written", (host) => {
    expect(reading(host)).toEqual({ kind: "configured", host });
  });

  it.each([
    ["the empty string", ""],
    ["a space", " "],
    ["a host with a space around it", " sirbu.xyz"],
    ["a host with a trailing newline", "sirbu.xyz\n"],
    ["a host in upper case", "Sirbu.xyz"],
    ["a host with a trailing dot", "sirbu.xyz."],
    ["a host with a port", "sirbu.xyz:8443"],
    ["a URL", "https://sirbu.xyz"],
    ["a wildcard", "*.sirbu.xyz"],
    ["a host with a path", "sirbu.xyz/x"],
    ["a host with userinfo", "me@sirbu.xyz"],
    ["a host with an empty label", "a..xyz"],
    ["a leading dot", ".sirbu.xyz"],
    ["a label that starts with a hyphen", "-a.xyz"],
    ["a label that ends with a hyphen", "a-.xyz"],
    ["an underscore", "a_b.xyz"],
    ["a Unicode host", "bücher.example"],
    ["an IPv4 address", "10.0.0.1"],
    ["a name that ends in a number", "sirbu.123"],
    ["an IPv6 literal", "[::1]"],
    ["a label of 64 characters", `${"a".repeat(64)}.example`],
    [
      "a host of 254 characters",
      `${"a".repeat(60)}.`.repeat(4) + "example.xyz",
    ],
  ])("answers malformed, and not absent, for %s", (_name, value) => {
    expect(reading(value)).toEqual({ kind: "malformed", variable });
  });

  it.each([
    ["a number", 7],
    ["null", null],
    ["a boolean", true],
    ["an array", ["sirbu.xyz"]],
    ["an object", { host: "sirbu.xyz" }],
  ])("answers malformed for %s in the member", (_name, value) => {
    expect(reading(value)).toEqual({ kind: "malformed", variable });
  });

  it("answers malformed, and never throws, when reading the member throws", () => {
    const hostile = new Proxy(
      {},
      {
        has: () => true,
        getOwnPropertyDescriptor: () => {
          throw new Error("a hostile environment");
        },
        get: () => {
          throw new Error("a hostile environment");
        },
      },
    );

    expect(read(hostile as PlatformHostEnvironment)).toEqual({
      kind: "malformed",
      variable,
    });
  });

  it("never answers a host it was not given, and never changes one, over any text", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (value) => {
        const answer = reading(value);

        if (answer.kind === "configured") {
          expect(answer.host).toBe(value);
          expect(value).toMatch(/^[a-z0-9.-]+$/);
        }
      }),
      { seed: 23_052_101, numRuns: 2_000 },
    );
  });

  it("answers configured exactly for generated names of lower-case labels", () => {
    const label = fc.stringMatching(/^[a-z0-9](?:[a-z0-9-]{0,10}[a-z0-9])?$/);
    fc.assert(
      fc.property(
        fc.array(label, { minLength: 1, maxLength: 4 }),
        fc.stringMatching(/^[a-z]{2,6}$/),
        (labels, topLevel) => {
          const host = [...labels, topLevel].join(".");

          expect(reading(host)).toEqual({ kind: "configured", host });
        },
      ),
      { seed: 23_052_102, numRuns: 1_000 },
    );
  });
});

describe("the tenant apex is the host the provisioning batch accepts", () => {
  const readApex = (value: string) =>
    readTenantApex({ [TENANT_APEX_VARIABLE]: value }).kind;

  it("is refused as one label, which `<slug>.<apex>` would make a host of the wrong depth", () => {
    expect(readApex("localhost")).toBe("malformed");
    expect(readApex("lemnaria.localhost")).toBe("configured");
  });

  it("is a host of at most as many characters as the batch allows, and of at least two labels", () => {
    const longest = hostOfLength(LONGEST_TENANT_APEX);

    expect(longest.length).toBe(LONGEST_TENANT_APEX);
    expect(readApex(longest)).toBe("configured");
    expect(readApex(hostOfLength(LONGEST_TENANT_APEX + 1))).toBe("malformed");
  });

  it("is accepted by the reader exactly when the batch accepts it, over names near both bounds", () => {
    const candidates = [
      "localhost",
      "a.b",
      "sirbu.xyz",
      hostOfLength(LONGEST_TENANT_APEX - 1),
      hostOfLength(LONGEST_TENANT_APEX),
      hostOfLength(LONGEST_TENANT_APEX + 1),
    ];

    for (const candidate of candidates) {
      const isAcceptedByBatch = doesNotThrow(() => {
        requireTenantApexShape(candidate);
      });

      expect(readApex(candidate) === "configured", candidate).toBe(
        isAcceptedByBatch,
      );
    }
  });

  it("leaves the sign-up host's reader as it was: one label is a host there, and so is a name of 253 characters", () => {
    const read = (value: string) =>
      readPlatformSignupHost({ [PLATFORM_SIGNUP_HOST_VARIABLE]: value }).kind;

    expect(read("localhost")).toBe("configured");
    expect(read(hostOfLength(253))).toBe("configured");
  });
});

/** Labels of 60 letters, then a short last one, so the whole name is exactly `length` characters. */
function hostOfLength(length: number): string {
  const labels: string[] = [];
  let remaining = length;
  while (remaining > 61) {
    labels.push("a".repeat(60));
    remaining -= 61;
  }
  labels.push("a".repeat(Math.max(1, remaining)));
  return labels.join(".");
}

function doesNotThrow(attempt: () => void): boolean {
  try {
    attempt();
    return true;
  } catch {
    return false;
  }
}

describe("the two readers together", () => {
  it("read their own variable alone: one set and the other not, or both set to different hosts", () => {
    const environment = {
      [TENANT_APEX_VARIABLE]: "sirbu.xyz",
      [PLATFORM_SIGNUP_HOST_VARIABLE]: "signup.sirbu.xyz",
    };

    expect(readTenantApex(environment)).toEqual({
      kind: "configured",
      host: "sirbu.xyz",
    });
    expect(readPlatformSignupHost(environment)).toEqual({
      kind: "configured",
      host: "signup.sirbu.xyz",
    });
    expect(
      readPlatformSignupHost({ [TENANT_APEX_VARIABLE]: "sirbu.xyz" }).kind,
    ).toBe("absent");
  });

  it("keep a malformed value apart from an absent one, so an operator can tell a typo from an unset variable", () => {
    const outcomes = [
      readTenantApex({}),
      readTenantApex({ [TENANT_APEX_VARIABLE]: "" }),
      readTenantApex({ [TENANT_APEX_VARIABLE]: "Sirbu.xyz" }),
    ].map(({ kind }) => kind);

    expect(outcomes).toEqual(["absent", "malformed", "malformed"]);
  });
});

describe("platform-host-variables.ts", () => {
  const source = readSource(
    "lib/server/organization/platform-host-variables.ts",
  )
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

  it("reads source: takes its environment as an argument and reaches neither process.env nor a server-only module, so the proxy may import it", () => {
    expect(source).not.toMatch(/process\.env|server-only|from "@\//);
    expect(source).not.toContain("@lemnaria/persistence");
  });

  it("reads source: is imported by the miss path's gate, the sign-up surface judge (M23 W5-S2) and the sign-up wiring module (W5-S3), and by nothing else", () => {
    expect(
      sourceFilesMatching(
        /from "@\/lib\/server\/organization\/platform-host-variables"/,
      ),
    ).toEqual([
      "lib/server/organization/host-miss-allowance.ts",
      "lib/server/signup/signup-services.ts",
      "lib/server/signup/signup-surface.ts",
    ]);
  });
});
