import { describe, expect, it } from "vitest";

import { holdNameStatements } from "../src/provisioning-sign-up-store-statements.js";
import {
  CONSUMED_SIGN_UP_KEPT_HOURS,
  SIGN_UP_LIFETIME_HOURS,
} from "../src/provisioning-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  isNameHeldStatement,
  pruneExpiredSignUpsStatement,
} from "../src/provisioning-sign-up-store-statements.js";
import { insertAdministratorStatement } from "../src/provisioning-sign-up-statements.js";
import {
  seedPriceBookDraftStatement,
  seedPriceBookVersionOneStatement,
} from "../src/provisioning-seed-statements.js";
import {
  NEW_ORGANIZATION,
  VALID_INPUT,
  theBatchFor,
} from "./support/qa-m23-w4-early-support.js";
import {
  recordedStatement,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";

/**
 * Mutation holes of the W4 early sweep. Each case below is a planted fault that left the whole suite green: the batch's
 * statements were checked for their text and for the values they carry as a set, never for which value stands where. A
 * value in the wrong place is the dangerous kind of wrong: the text is still the granted one, and a type cast hides it.
 * Every id and text here differs from every other, so a swap shows.
 */

const DISTINCT_INPUT = {
  signUpId: "signUpId_AAAAAAAAAAAA",
  accountId: "accountId_BBBBBBBBBBB",
  passwordHash:
    "$argon2id$v=19$m=1,t=1,p=1$ZGlzdGluY3RzYWx0ZGlzdA$ZGlzdGluY3RoYXNoZGlzdGluY3Q",
  consentVersion: "2026.12-distinct",
  versionId: "versionId_CCCCCCCCCCC",
  tenantApex: "tenants.example.test",
} as const;

describe("the batch binds each value in the place its column is", () => {
  it("binds, statement by statement and in order, exactly the values the sign-up, the account, the version and the organization name", async () => {
    const batch = await theBatchFor(DISTINCT_INPUT);
    const values = batch.map((statement) => [...statement.values]);
    const { signUpId, accountId, passwordHash, consentVersion, tenantApex } =
      DISTINCT_INPUT;
    const organization = NEW_ORGANIZATION as unknown as number;

    expect(values[0]).toEqual([signUpId]);
    expect(values[1]).toEqual([organization, signUpId]);
    expect(values[2]).toEqual([tenantApex, organization, signUpId]);
    expect(values[3]).toEqual([
      organization,
      accountId,
      passwordHash,
      consentVersion,
      signUpId,
    ]);
    expect(values[4]).toEqual([organization, signUpId]);
    expect(values[5]).toEqual([organization]);
    expect(values[6]).toEqual([organization]);
    expect(values[7]).toEqual([organization]);
    expect(values[8]).toEqual([organization]);
    expect(values.at(-1)).toEqual([organization, signUpId]);
  });

  it("makes the administrator the publisher of the first price book version, and the version's own id the draft's base", async () => {
    const batch = await theBatchFor(DISTINCT_INPUT);
    const { accountId, versionId } = DISTINCT_INPUT;
    const organization = NEW_ORGANIZATION as unknown as number;
    const administrator = batch[3]?.values ?? [];
    const priceVersion = batch[9]?.values ?? [];
    const draft = batch[11]?.values ?? [];

    expect(administrator[1]).toBe(accountId);
    expect(priceVersion[0]).toBe(organization);
    expect(priceVersion[1]).toBe(versionId);
    expect(priceVersion.at(-1)).toBe(accountId);
    expect(priceVersion).toHaveLength(6);
    expect(draft).toEqual([organization, versionId]);
    expect(accountId).not.toBe(versionId);
  });

  it("stamps the book of version one with the version's id and no other", async () => {
    const batch = await theBatchFor(DISTINCT_INPUT);
    const bookJson = batch[9]?.values[4];

    expect(typeof bookJson).toBe("string");
    expect(JSON.parse(bookJson as string)).toMatchObject({
      version: DISTINCT_INPUT.versionId,
    });
  });
});

describe("the administrator's own statement refuses an account id that is not an account id", () => {
  it.each([
    "",
    "short",
    "x".repeat(22),
    "has space has space 1",
    "ünïcödé-ünïcödé-ünï",
  ])("refuses %j: nothing is built", async (badId) => {
    const build = statementsBuiltUnder(NEW_ORGANIZATION, (scope) => [
      insertAdministratorStatement(scope, {
        signUpId: VALID_INPUT.signUpId,
        accountId: badId,
        passwordHash: VALID_INPUT.passwordHash,
        consentVersion: VALID_INPUT.consentVersion,
      }),
    ]);

    await expect(build).rejects.toThrow();
  });
});

const SIGN_UP: NewSignUp = {
  id: "idForTheHold_AAAAAAAA",
  tokenHash: "a".repeat(64),
  slug: "acme-slug",
  displayName: "Acme Display Name",
  email: "owner@acme.example.test",
  emailNormalForm: "normal-form@acme.example.test",
  locales: ["ro", "ru"],
  defaultLocale: "ru",
};

describe("a hold binds each field of the row to its own column and its slug to every place that asks for it", () => {
  const [deleteExpired, insert] = holdNameStatements(
    recordedStatement,
    SIGN_UP,
  );

  it("deletes by the row's own slug only", () => {
    expect(deleteExpired.values).toEqual([SIGN_UP.slug]);
  });

  it("inserts the ten granted columns in the order its select lists them, and asks for the slug as the last value", () => {
    expect(insert.values).toEqual([
      SIGN_UP.id,
      SIGN_UP.tokenHash,
      SIGN_UP.slug,
      SIGN_UP.displayName,
      SIGN_UP.email,
      SIGN_UP.emailNormalForm,
      SIGN_UP.locales,
      SIGN_UP.defaultLocale,
      SIGN_UP_LIFETIME_HOURS,
      SIGN_UP.slug,
    ]);
  });

  it("lists the columns in the order of the values", () => {
    const columns = /insert into organization_signups \(([^)]*)\)/
      .exec(insert.text)?.[1]
      ?.split(",")
      .map((column) => column.trim());

    expect(columns).toEqual([
      "id",
      "token_hash",
      "slug",
      "display_name",
      "email",
      "email_normal_form",
      "locales",
      "default_locale",
      "expires_at",
    ]);
  });

  it("answers the number of rows it stored, as a count of what the insert returned", () => {
    expect(insert.text.replace(/\s+/g, " ")).toContain(
      "select count(*)::int as stored from stored",
    );
  });

  it("asks by the slug alone whether a name is held, and prunes by the two figures and nothing else", () => {
    expect(isNameHeldStatement(recordedStatement, "some-slug").values).toEqual([
      "some-slug",
    ]);
    expect(pruneExpiredSignUpsStatement(recordedStatement).values).toEqual([
      CONSUMED_SIGN_UP_KEPT_HOURS,
    ]);
  });
});

describe("the seeds of the price book refuse an id that is not an id", () => {
  it.each(["", "short", "x".repeat(22), "has space has space 1"])(
    "refuses a publisher of %j: nothing is built",
    async (badId) => {
      const build = statementsBuiltUnder(NEW_ORGANIZATION, (scope) => [
        seedPriceBookVersionOneStatement(scope, {
          versionId: VALID_INPUT.versionId,
          publishedByAccountId: badId,
        }),
      ]);

      await expect(build).rejects.toThrow();
    },
  );

  it.each(["", "short", "x".repeat(22), "has space has space 1"])(
    "refuses a draft based on %j: nothing is built",
    async (badId) => {
      const build = statementsBuiltUnder(NEW_ORGANIZATION, (scope) => [
        seedPriceBookDraftStatement(scope, { versionId: badId }),
      ]);

      await expect(build).rejects.toThrow();
    },
  );
});
