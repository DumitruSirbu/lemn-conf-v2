import { describe, expect, it } from "vitest";

import { FakeProvisioningDatabase } from "../src/fake-provisioning-database.js";
import { FakeProvisioningStore } from "../src/fake-provisioning-store.js";
import { requireProvisioningStoreHosts } from "../src/tenant-apex-shape.js";
import type { ProvisioningStoreHosts } from "../src/tenant-apex-shape.js";

/**
 * A provisioning store checks its two hosts when it is made (`requireProvisioningStoreHosts`, which a Neon store calls
 * too): a malformed host would protect nothing, silently.
 */
const GOOD: ProvisioningStoreHosts = {
  tenantApex: "tenants.example.test",
  platformSignUpHost: "join.tenants.example.test",
};

const MALFORMED_SIGN_UP_HOSTS: readonly (readonly [string, string])[] = [
  ["upper case", "JOIN.tenants.example.test"],
  ["a trailing dot", "join.tenants.example.test."],
  ["a port", "join.tenants.example.test:3000"],
  ["a scheme", "https://join.tenants.example.test"],
  ["a leading space", " join.tenants.example.test"],
  ["an inner space", "join .tenants.example.test"],
  ["a path", "join.tenants.example.test/x"],
  ["an empty label", "join..test"],
  ["a leading hyphen", "-join.tenants.example.test"],
  ["an underscore", "join_x.tenants.example.test"],
  ["empty", ""],
];

const MALFORMED_APEXES: readonly (readonly [string, string])[] = [
  ["upper case", "Tenants.example.test"],
  ["a port", "tenants.example.test:8080"],
  ["one label", "test"],
  ["190 characters", `${"a".repeat(63)}.${"a".repeat(63)}.${"a".repeat(62)}`],
];

function catching(action: () => void): unknown {
  try {
    action();
  } catch (failure) {
    return failure;
  }
  return undefined;
}

describe("requireProvisioningStoreHosts", () => {
  it("accepts a plain apex and a plain sign-up host", () => {
    expect(
      catching(() => {
        requireProvisioningStoreHosts(GOOD);
      }),
    ).toBeUndefined();
  });

  it.each(MALFORMED_SIGN_UP_HOSTS)(
    "refuses a sign-up host with %s, with a RangeError that carries no value",
    (_label, host) => {
      const failure = catching(() => {
        requireProvisioningStoreHosts({ ...GOOD, platformSignUpHost: host });
      });

      expect(failure).toBeInstanceOf(RangeError);
      const message = (failure as RangeError).message;
      if (host.length > 4) expect(message).not.toContain(host);
    },
  );

  it.each(MALFORMED_APEXES)(
    "refuses an apex with %s, with a RangeError that carries no value",
    (_label, apex) => {
      const failure = catching(() => {
        requireProvisioningStoreHosts({ ...GOOD, tenantApex: apex });
      });

      expect(failure).toBeInstanceOf(RangeError);
      expect((failure as RangeError).message).not.toContain(apex);
    },
  );
});

describe("the fake provisioning store", () => {
  const database = () =>
    new FakeProvisioningDatabase(() => Date.UTC(2026, 11, 23));
  const mintId = () => "mintedId0000000000001";

  it("is not made on a malformed sign-up host or apex", () => {
    for (const [, platformSignUpHost] of MALFORMED_SIGN_UP_HOSTS) {
      expect(
        () =>
          new FakeProvisioningStore(database(), {
            ...GOOD,
            platformSignUpHost,
            mintId,
          }),
      ).toThrow(RangeError);
    }
    for (const [, tenantApex] of MALFORMED_APEXES) {
      expect(
        () =>
          new FakeProvisioningStore(database(), {
            ...GOOD,
            tenantApex,
            mintId,
          }),
      ).toThrow(RangeError);
    }
  });

  it("is made on plain hosts", () => {
    expect(
      () => new FakeProvisioningStore(database(), { ...GOOD, mintId }),
    ).not.toThrow();
  });
});
