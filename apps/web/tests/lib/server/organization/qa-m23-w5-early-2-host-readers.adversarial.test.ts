import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  PLATFORM_SIGNUP_HOST_VARIABLE,
  TENANT_APEX_VARIABLE,
  readPlatformSignupHost,
  readTenantApex,
} from "@/lib/server/organization/platform-host-variables";

// eslint-disable-next-line no-restricted-imports -- persistence's host checks are not exported from its entry point; this test holds the environment reader to them.
import {
  LONGEST_TENANT_APEX,
  isPlainHost,
  requireProvisioningStoreHosts,
  requireTenantApexShape,
} from "../../../../../../packages/persistence/src/tenant-apex-shape";

/**
 * M23 W5 early, second pass, adversarial: the environment readers against persistence's own checks of the store's two
 * hosts. What the reader calls `configured` must be a host the store accepts when it is made, or the application starts
 * with a host it calls good and every sign-up throws. The reverse need not hold (the reader also refuses a name the URL
 * standard would read as an address), and the cases where it does not are listed so that a change shows.
 */
const APEX_LONGEST = LONGEST_TENANT_APEX;

const GENERATED_LABEL = fc.stringMatching(
  /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/,
);
const HOSTILE_LABEL = fc.constantFrom(
  "",
  "-",
  "-a",
  "a-",
  "a_b",
  "_a",
  "A",
  "aB",
  "xn--p1ai",
  "1",
  "0x1",
  "123",
  "a".repeat(62),
  "a".repeat(63),
  "a".repeat(64),
  "é",
  "a b",
  "a:80",
  "*",
);
const LABEL = fc.oneof(
  { weight: 8, arbitrary: GENERATED_LABEL },
  { weight: 3, arbitrary: HOSTILE_LABEL },
);
const SUFFIX = fc.constantFrom("", "", "", ".", " ", "\n", ":3000", "/", "\0");
const PREFIX = fc.constantFrom("", "", "", ".", " ", "https://", "\n", "-");

const hostsFromLabels = fc
  .tuple(PREFIX, fc.array(LABEL, { minLength: 1, maxLength: 6 }), SUFFIX)
  .map(([prefix, labels, suffix]) => `${prefix}${labels.join(".")}${suffix}`);

/** A host of exactly `length` characters (1 or more), made of letters in labels of at most 63 characters. */
function hostOfLength(length: number): string {
  const labels: string[] = [];
  let remaining = length;
  while (remaining > 0) {
    const isLast = remaining <= 63;
    const take = isLast ? remaining : remaining === 64 ? 62 : 63;
    labels.push("a".repeat(take));
    remaining -= isLast ? take : take + 1;
  }
  return labels.join(".");
}

// Plain hosts, most of them acceptable, so that the properties below run on configured readings and not on refusals.
const plainHosts = fc
  .array(GENERATED_LABEL, { minLength: 1, maxLength: 4 })
  .map((labels) => labels.join("."));
const anyHost = fc.oneof(
  { weight: 5, arbitrary: plainHosts },
  { weight: 4, arbitrary: hostsFromLabels },
  { weight: 1, arbitrary: fc.string({ unit: "binary", maxLength: 80 }) },
);

const apexInTheEnvironment = (host: string) => ({
  [TENANT_APEX_VARIABLE]: host,
});
const signUpHostInTheEnvironment = (host: string) => ({
  [PLATFORM_SIGNUP_HOST_VARIABLE]: host,
});

function isAcceptedAsApexByThePersistenceCheck(host: string): boolean {
  try {
    requireTenantApexShape(host);
    return true;
  } catch {
    return false;
  }
}

function isAcceptedAsSignUpHostByThePersistenceCheck(host: string): boolean {
  try {
    requireProvisioningStoreHosts({
      tenantApex: "tenants.example.test",
      platformSignUpHost: host,
    });
    return true;
  } catch {
    return false;
  }
}

describe("the apex reader against `requireTenantApexShape`", () => {
  it("never calls configured an apex the store refuses, for generated hosts (and some are configured, so the property is not empty)", () => {
    let configured = 0;
    fc.assert(
      fc.property(anyHost, (host) => {
        const reading = readTenantApex(apexInTheEnvironment(host));
        if (reading.kind !== "configured") return;
        configured += 1;

        expect(reading.host).toBe(host);
        expect(isAcceptedAsApexByThePersistenceCheck(host), host).toBe(true);
      }),
      { numRuns: 5_000 },
    );
    expect(configured).toBeGreaterThan(100);
  });

  it("agrees with the store at every length from 1 to 260 characters: configured exactly when the store accepts, 189 included, 190 refused by both", () => {
    const disagreements: string[] = [];

    for (let length = 1; length <= 260; length += 1) {
      const host = hostOfLength(length);
      const reading = readTenantApex(apexInTheEnvironment(host)).kind;
      const isAccepted = isAcceptedAsApexByThePersistenceCheck(host);
      if ((reading === "configured") !== isAccepted) {
        disagreements.push(
          `${String(host.length)}: ${reading} ${String(isAccepted)}`,
        );
      }
    }

    expect(disagreements).toEqual([]);
  });

  it("holds at the exact edge: an apex of 189 characters is configured and accepted, one of 190 is malformed and refused", () => {
    const edge = hostOfLength(APEX_LONGEST);
    const over = hostOfLength(APEX_LONGEST + 1);

    expect(edge).toHaveLength(APEX_LONGEST);
    expect(over).toHaveLength(APEX_LONGEST + 1);
    expect(readTenantApex(apexInTheEnvironment(edge)).kind).toBe("configured");
    expect(isAcceptedAsApexByThePersistenceCheck(edge)).toBe(true);
    expect(readTenantApex(apexInTheEnvironment(over)).kind).toBe("malformed");
    expect(isAcceptedAsApexByThePersistenceCheck(over)).toBe(false);
  });

  it("keeps room for the longest slug: `<63 characters>.<apex>` fits the 253 characters of the host column for every configured apex at the edge", () => {
    const apex = hostOfLength(APEX_LONGEST);

    expect(`${"s".repeat(63)}.${apex}`.length).toBeLessThanOrEqual(253);
    expect(
      `${"s".repeat(63)}.${hostOfLength(APEX_LONGEST + 1)}`.length,
    ).toBeGreaterThan(253);
  });

  it("never lets a single label through as an apex, as the store does not", () => {
    for (const single of ["localhost", "a", "tenants", "a".repeat(63)]) {
      expect(readTenantApex(apexInTheEnvironment(single)).kind, single).toBe(
        "malformed",
      );
      expect(isAcceptedAsApexByThePersistenceCheck(single), single).toBe(false);
    }
  });

  it("is stricter than the store only for a last label that starts with a digit, which the URL standard reads as an address", () => {
    const stricterThanTheStore: string[] = [];

    fc.assert(
      fc.property(hostsFromLabels, (host) => {
        const reading = readTenantApex(apexInTheEnvironment(host)).kind;
        if (
          reading !== "configured" &&
          isAcceptedAsApexByThePersistenceCheck(host)
        ) {
          stricterThanTheStore.push(host);
          const lastLabel = host.split(".").at(-1) ?? "";
          expect(lastLabel, host).toMatch(/^[0-9]/);
        }
      }),
      { numRuns: 5_000 },
    );
    expect(stricterThanTheStore.length).toBeGreaterThan(0);
  });

  it("never reads a value that is not an own string of the environment as configured (an inherited, an array or a boxed text)", () => {
    const notOwnStrings: readonly unknown[] = [
      Object("tenants.example.test"),
      ["tenants.example.test"],
      { toString: () => "tenants.example.test" },
      42,
      null,
    ];
    for (const value of notOwnStrings) {
      const environment = {
        [TENANT_APEX_VARIABLE]: value,
      } as unknown as Record<string, string>;

      expect(readTenantApex(environment).kind, String(value)).not.toBe(
        "configured",
      );
    }
  });
});

describe("the sign-up host's reader against `requireProvisioningStoreHosts`", () => {
  it("never calls configured a sign-up host the store throws on when it is made, for generated hosts", () => {
    let configured = 0;
    fc.assert(
      fc.property(anyHost, (host) => {
        const reading = readPlatformSignupHost(
          signUpHostInTheEnvironment(host),
        );
        if (reading.kind !== "configured") return;
        configured += 1;

        expect(isAcceptedAsSignUpHostByThePersistenceCheck(host), host).toBe(
          true,
        );
        expect(isPlainHost(host), host).toBe(true);
      }),
      { numRuns: 5_000 },
    );
    expect(configured).toBeGreaterThan(100);
  });

  it("agrees with the store at every length from 1 to 260 characters, 253 included", () => {
    const disagreements: string[] = [];

    for (let length = 1; length <= 260; length += 1) {
      const host = hostOfLength(length);
      const reading = readPlatformSignupHost(
        signUpHostInTheEnvironment(host),
      ).kind;
      const isAccepted = isAcceptedAsSignUpHostByThePersistenceCheck(host);
      if ((reading === "configured") !== isAccepted) {
        disagreements.push(
          `${String(host.length)}: ${reading} ${String(isAccepted)}`,
        );
      }
    }

    expect(disagreements).toEqual([]);
  });

  it("makes a store, with a configured apex and a configured sign-up host read from one environment, whichever pair is generated", () => {
    fc.assert(
      fc.property(anyHost, anyHost, (apex, signUpHost) => {
        const environment = {
          [TENANT_APEX_VARIABLE]: apex,
          [PLATFORM_SIGNUP_HOST_VARIABLE]: signUpHost,
        };
        const tenantApex = readTenantApex(environment);
        const platformSignUpHost = readPlatformSignupHost(environment);
        if (
          tenantApex.kind !== "configured" ||
          platformSignUpHost.kind !== "configured"
        ) {
          return;
        }

        expect(() => {
          requireProvisioningStoreHosts({
            tenantApex: tenantApex.host,
            platformSignUpHost: platformSignUpHost.host,
          });
        }).not.toThrow();
      }),
      { numRuns: 5_000 },
    );
  });

  it("keeps the single-label sign-up host the apex may not be: `localhost` is a sign-up host for both", () => {
    expect(
      readPlatformSignupHost(signUpHostInTheEnvironment("localhost")).kind,
    ).toBe("configured");
    expect(isAcceptedAsSignUpHostByThePersistenceCheck("localhost")).toBe(true);
  });
});
