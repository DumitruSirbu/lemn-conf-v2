import { randomBytes } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { runMigrations } from "../src/migrate.js";
import { NeonPublicSignUpStore } from "../src/neon-public-sign-up-store.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  STAND_IN_ORGANIZATION_MARKER,
  makeLivePublicSideWorld,
} from "./support/live-public-sign-up-world.js";
import {
  announceSkippedLiveSuite,
  isLiveTestDatabaseConfigured,
  liveTestDatabaseUrl,
} from "./support/live-test-database.js";
import {
  ContractCheckSkipped,
  PUBLIC_SIDE_CONTRACT,
} from "./support/provisioning-contract.js";
import { removeMarkedOrganizations } from "./support/test-organizations.js";
import { holdExclusiveTestSchemaLock } from "./support/test-schema-lock.js";

// Exclusive: `pruneExpired` deletes every expired row of a table that is not organization-scoped, so no other file that
// writes it runs beside this one.
holdExclusiveTestSchemaLock();

const SUITE_NAME = "NeonPublicSignUpStore (live test database)";
const CHECK_TIMEOUT_MS = 120_000;
const SECONDS_IN_A_DAY = 86_400;

if (!isLiveTestDatabaseConfigured) announceSkippedLiveSuite(SUITE_NAME);

/**
 * `NeonPublicSignUpStore` against the test database (M23 W4 early, unwired): the public side of the sign-up contract that
 * the fake passes, run on `organization_signups`, and the one fact only a database shows that the contract does not
 * (what a hold stores and when it expires). The store runs over the test database's **owner** credential; what the
 * application role may do is `neon-public-sign-up-store.application-role.test.ts`'s.
 *
 * The contract's world is `live-public-sign-up-world.ts`: it moves a row's time by shifting that row, counts and removes
 * only rows it sent, and consumes a row with a stand-in for the provisioning batch's last step (no Neon provisioning
 * store exists yet). The clock drifts between calls, so the check that rests on an exact instant is skipped by name and
 * never passed. Every contract row's id and token hash carry a tag drawn once per run, and the world removes its rows
 * by those after each check, a failing one included; the stand-in's organizations are removed by their marker after
 * the file.
 */
describe.skipIf(!isLiveTestDatabaseConfigured)(SUITE_NAME, () => {
  const ownerSql = () => neon(liveTestDatabaseUrl);

  beforeAll(async () => {
    await runMigrations(liveTestDatabaseUrl);
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      STAND_IN_ORGANIZATION_MARKER,
    );
  });

  afterAll(async () => {
    if (!isLiveTestDatabaseConfigured) return;
    await removeMarkedOrganizations(
      liveTestDatabaseUrl,
      STAND_IN_ORGANIZATION_MARKER,
    );
  });

  describe("the public side of the contract, on the real table", () => {
    for (const { name, run } of PUBLIC_SIDE_CONTRACT) {
      it(
        name,
        async ({ skip }) => {
          try {
            await run(() => makeLivePublicSideWorld(liveTestDatabaseUrl));
          } catch (failure) {
            if (failure instanceof ContractCheckSkipped) skip(failure.reason);
            throw failure;
          }
        },
        CHECK_TIMEOUT_MS,
      );
    }
  });

  describe("what a hold stores", () => {
    it("is the row as sent, living exactly a day from the transaction's own instant, with no organization and no consumption", async () => {
      const signUp = liveSignUp();
      try {
        const outcome = await new NeonPublicSignUpStore(
          liveTestDatabaseUrl,
        ).holdName(signUp);

        const [row] = (await ownerSql().query(
          `select slug, display_name, email, email_normal_form, locales, default_locale,
             extract(epoch from (expires_at - created_at))::int as lifetime_seconds,
             consumed_at is null as is_unconsumed, organization_id is null as has_no_organization
           from organization_signups where id = $1::text`,
          [signUp.id],
        )) as Record<string, unknown>[];
        expect(outcome).toBe("held");
        expect(row).toEqual({
          slug: signUp.slug,
          display_name: signUp.displayName,
          email: signUp.email,
          email_normal_form: signUp.emailNormalForm,
          locales: [...signUp.locales],
          default_locale: signUp.defaultLocale,
          lifetime_seconds: SECONDS_IN_A_DAY,
          is_unconsumed: true,
          has_no_organization: true,
        });
      } finally {
        await removeRowOf(signUp);
      }
    });
  });

  async function removeRowOf(signUp: NewSignUp): Promise<void> {
    await ownerSql().query(
      "delete from organization_signups where id = $1::text or token_hash = $2::text",
      [signUp.id, signUp.tokenHash],
    );
  }
});

function liveSignUp(): NewSignUp {
  const tag = randomBytes(8).toString("hex");
  const address = `live-${tag}@example.test`;
  return {
    id: `liveSu${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: randomBytes(32).toString("hex"),
    slug: `live${tag}`,
    displayName: `Live ${tag}`,
    email: address,
    emailNormalForm: address,
    locales: ["ro", "ru"],
    defaultLocale: "ru",
  };
}
