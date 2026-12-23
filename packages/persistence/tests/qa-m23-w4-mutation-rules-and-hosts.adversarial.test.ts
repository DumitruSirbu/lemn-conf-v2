import { describe, expect, it } from "vitest";

import {
  LONGEST_TENANT_APEX,
  isPlainHost,
  requireProvisioningStoreHosts,
} from "../src/tenant-apex-shape.js";
import {
  processRulesBrokenBy,
  rulesBrokenBy,
  tableRulesBrokenBy,
  TOKEN_HASH_SOURCE,
} from "../src/sign-up-row-rules.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";

/**
 * Mutation holes of the W4 early sweep, in the rules a sign-up row is held to and in the hosts a store is made with.
 * A planted fault in each of these left every test green: the length of an address counted in UTF-16 units, the order
 * the broken rules are reported in, the second rule that states the address's length for the settings table, and a
 * platform sign-up host that is the right alphabet but longer than a host column holds.
 */

const VALID: NewSignUp = {
  id: "signUpIdForTheTest000",
  tokenHash: "0123456789abcdef".repeat(4),
  slug: "acme",
  displayName: "Acme",
  email: "owner@acme.example.test",
  emailNormalForm: "owner@acme.example.test",
  passwordHash:
    "$argon2id$v=19$m=1,t=1,p=1$cWEyc2VudGluZWxzYWx0MDAwMQ$cWEyc2VudGluZWxoYXNoMDAwMDE",
  locales: ["ro", "ru"],
  defaultLocale: "ro",
  consentVersion: "1.0",
};

const EMOJI = "\u{1F600}";

describe("the length of an address is counted in characters, as the table's char_length counts them", () => {
  it("accepts 254 characters that are 508 UTF-16 units, in the address and in its normal form", () => {
    const longest = EMOJI.repeat(254);

    expect(
      tableRulesBrokenBy({
        ...VALID,
        email: longest,
        emailNormalForm: longest,
      }),
    ).toEqual([]);
  });

  it("refuses 255 such characters and names every rule that states the bound", () => {
    const tooLong = EMOJI.repeat(255);

    expect(tableRulesBrokenBy({ ...VALID, email: tooLong })).toEqual([
      "accounts_email_length",
      "organization_settings_notification_address_length",
    ]);
    expect(tableRulesBrokenBy({ ...VALID, emailNormalForm: tooLong })).toEqual([
      "accounts_email_normal_form_length",
    ]);
  });

  it("refuses two characters that are four UTF-16 units, since the least is three characters", () => {
    expect(tableRulesBrokenBy({ ...VALID, email: EMOJI.repeat(2) })).toEqual([
      "accounts_email_length",
      "organization_settings_notification_address_length",
    ]);
    expect(tableRulesBrokenBy({ ...VALID, email: EMOJI.repeat(3) })).toEqual(
      [],
    );
  });

  it("names the settings table's rule for an address of the wrong length even when the account's rule is not what is asked", () => {
    expect(tableRulesBrokenBy({ ...VALID, email: "ab" })).toContain(
      "organization_settings_notification_address_length",
    );
    expect(tableRulesBrokenBy({ ...VALID, email: "a".repeat(255) })).toContain(
      "organization_settings_notification_address_length",
    );
  });
});

describe("a row that breaks a rule of the process and a check of a table is told in that order", () => {
  it("lists the process's rules first, then the tables'", () => {
    const row = { ...VALID, tokenHash: "not a hash", displayName: "" };

    expect(processRulesBrokenBy(row)).toEqual([TOKEN_HASH_SOURCE]);
    expect(tableRulesBrokenBy(row)).toEqual([
      "organizations_display_name_length",
      "organization_settings_display_name_length",
    ]);
    expect(rulesBrokenBy(row)).toEqual([
      TOKEN_HASH_SOURCE,
      "organizations_display_name_length",
      "organization_settings_display_name_length",
    ]);
  });
});

describe("the platform's sign-up host is a host a column can hold", () => {
  const labels = (lengths: readonly number[]) =>
    lengths.map((length) => "a".repeat(length)).join(".");
  const APEX = "tenants.example.test";

  it("accepts 253 characters, the column's own length, and refuses 254", () => {
    const longestKept = labels([63, 63, 63, 61]);
    const oneTooLong = labels([63, 63, 63, 62]);

    expect(longestKept).toHaveLength(253);
    expect(oneTooLong).toHaveLength(254);
    expect(isPlainHost(longestKept)).toBe(true);
    expect(isPlainHost(oneTooLong)).toBe(false);
    expect(() => {
      requireProvisioningStoreHosts({
        tenantApex: APEX,
        platformSignUpHost: longestKept,
      });
    }).not.toThrow();
    expect(() => {
      requireProvisioningStoreHosts({
        tenantApex: APEX,
        platformSignUpHost: oneTooLong,
      });
    }).toThrow(RangeError);
  });

  it("keeps the longest apex at what leaves room for the longest slug and a dot", () => {
    expect(LONGEST_TENANT_APEX).toBe(253 - 63 - 1);
  });
});
