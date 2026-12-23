import { describe, expect, it } from "vitest";

import { SignUpStoreError } from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  numbersIn,
  shippedMigrationText,
} from "./support/provisioning-migration-text.js";
import {
  PHC_PASSWORD_HASH,
  tokenHashOf,
  worldWith,
} from "./support/qa-m23-w4-early2-support.js";

/**
 * M23 W4 early stores, adversarial: where the fakes allow what the table the statements write to would refuse. A fake
 * that is more lenient than the table lets a contract run on it pass for a store whose migration is missing a check, and
 * lets a row be held that can never become an organization (the link then answers "try again" until it expires).
 *
 * The values below are each shown to break a check the migrations state for the table the batch copies the value into.
 * Migration 0059 must be at least as strict as those checks (the report lists them); the fake must refuse the same rows.
 */
const migrations = shippedMigrationText();
let sequence = 0;

function signUp(slug: string, overrides: Partial<NewSignUp> = {}): NewSignUp {
  sequence += 1;
  const tag = String(sequence).padStart(6, "0");
  return {
    id: `qa2Fake${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: tokenHashOf(`qa2-fake-token-${tag}`),
    slug,
    displayName: `Display ${slug}`,
    email: "owner@qa2.example.test",
    emailNormalForm: "owner@qa2.example.test",
    passwordHash: PHC_PASSWORD_HASH,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    consentVersion: "1.0",
    ...overrides,
  };
}

function patternIn(constraint: string): RegExp {
  const expression = migrations.checkExpression(constraint);
  const found = /~\s*'([^']*)'/.exec(expression ?? "");
  if (found?.[1] === undefined)
    throw new Error(`${constraint} holds no pattern`);
  return new RegExp(found[1]);
}

function betweenIn(constraint: string): readonly [number, number] {
  const [least, most] = numbersIn(migrations.checkExpression(constraint) ?? "");
  return [least ?? 0, most ?? 0];
}

const SLUG = patternIn("organizations_slug_is_a_dns_label");
const LOCALE = patternIn("accounts_locale_shape");
const CONSENT = patternIn("accounts_privacy_notice_version_shape");
const [DISPLAY_LEAST, DISPLAY_MOST] = betweenIn(
  "organizations_display_name_length",
);
const [EMAIL_LEAST, EMAIL_MOST] = betweenIn("accounts_email_length");

interface Refusal {
  readonly name: string;
  readonly row: (slug: string) => NewSignUp;
  /** The check, read from the migrations, that the value breaks. */
  readonly breaks: () => boolean;
}

const REFUSALS: readonly Refusal[] = [
  {
    name: "a slug in capitals (organizations_slug_is_a_dns_label)",
    row: () => signUp("Acme"),
    breaks: () => !SLUG.test("Acme"),
  },
  {
    name: "a slug of 64 characters (organizations_slug_is_a_dns_label)",
    row: () => signUp("a".repeat(64)),
    breaks: () => !SLUG.test("a".repeat(64)),
  },
  {
    name: "an empty display name (organizations_display_name_length)",
    row: (slug) => signUp(slug, { displayName: "" }),
    breaks: () => DISPLAY_LEAST > 0,
  },
  {
    name: "a display name of 121 characters (organizations_display_name_length)",
    row: (slug) => signUp(slug, { displayName: "x".repeat(DISPLAY_MOST + 1) }),
    breaks: () => DISPLAY_MOST === 120,
  },
  {
    name: "an address of two characters (accounts_email_length)",
    row: (slug) => signUp(slug, { email: "a@", emailNormalForm: "a@" }),
    breaks: () => EMAIL_LEAST === 3,
  },
  {
    name: "an address of 255 characters (accounts_email_length)",
    row: (slug) =>
      signUp(slug, {
        email: `${"a".repeat(EMAIL_MOST - 12)}@example.test`,
        emailNormalForm: `${"a".repeat(EMAIL_MOST - 12)}@example.test`,
      }),
    breaks: () => EMAIL_MOST === 254,
  },
  {
    name: "a default language in capitals (accounts_locale_shape)",
    row: (slug) => signUp(slug, { defaultLocale: "RO", locales: ["RO"] }),
    breaks: () => !LOCALE.test("RO"),
  },
  {
    name: "a consent version with a space (accounts_privacy_notice_version_shape)",
    row: (slug) => signUp(slug, { consentVersion: "version 1" }),
    breaks: () => !CONSENT.test("version 1"),
  },
  {
    name: "a default language that the organization does not offer (organization_settings_default_is_offered)",
    row: (slug) => signUp(slug, { locales: ["ru"], defaultLocale: "ro" }),
    breaks: () =>
      (
        migrations.checkExpression(
          "organization_settings_default_is_offered",
        ) ?? ""
      ).includes("default_locale = any (locales)"),
  },
  {
    name: "no language at all (organization_settings_locales_shape)",
    row: (slug) => signUp(slug, { locales: [] }),
    breaks: () =>
      (
        migrations.checkExpression("organization_settings_locales_shape") ?? ""
      ).includes("cardinality(locales) between 1 and 8"),
  },
  {
    name: "nine languages (organization_settings_locales_shape)",
    row: (slug) =>
      signUp(slug, {
        locales: ["aa", "ab", "ac", "ad", "ae", "af", "ag", "ah", "ai"],
        defaultLocale: "aa",
      }),
    breaks: () =>
      (
        migrations.checkExpression("organization_settings_locales_shape") ?? ""
      ).includes("cardinality(locales) between 1 and 8"),
  },
];

describe("a value the table the batch copies it into would refuse", () => {
  it.each(REFUSALS)(
    "$name is shown to break a check the migrations state",
    ({ breaks }) => {
      expect(breaks()).toBe(true);
    },
  );

  it("is refused by the fake hold, for each of the eleven, as the table would refuse it", async () => {
    const accepted: string[] = [];

    for (const { name, row } of REFUSALS) {
      const world = await worldWith();
      const held = row(world.freshName("lenient").toLowerCase());
      try {
        await world.signUps.holdName(held);
        accepted.push(name);
      } catch (failure) {
        expect(failure).toBeInstanceOf(SignUpStoreError);
      }
    }

    expect(accepted).toEqual([]);
  });
});

describe("what the table's keys would refuse and the fake hold allows", () => {
  it("a second row with the same token hash: the link would then name two rows, and the first would answer for both", async () => {
    const world = await worldWith();
    const first = signUp(world.freshName("hash"));
    const second = signUp(world.freshName("hashed"), {
      tokenHash: first.tokenHash,
    });
    await world.signUps.holdName(first);

    await expect(world.signUps.holdName(second)).rejects.toThrow(
      SignUpStoreError,
    );
    expect(await world.signUpRowsOfSlug(second.slug)).toBe(0);
  });

  it("a hold that fails leaves the expired row it had deleted: the two statements are one batch, so the delete is undone with the insert", async () => {
    const world = await worldWith();
    const slug = world.freshName("atomic");
    const old = signUp(slug);
    const other = signUp(world.freshName("elsewhere"));
    await world.signUps.holdName(old);
    await world.signUps.holdName(other);
    await world.advanceTimeMs(24 * 3_600_000);
    const clash = signUp(slug, { id: other.id });

    await expect(world.signUps.holdName(clash)).rejects.toThrow(
      SignUpStoreError,
    );

    expect(await world.signUpRowsOfSlug(slug)).toBe(1);
  });
});
