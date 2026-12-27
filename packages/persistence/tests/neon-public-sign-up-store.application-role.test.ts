// Against the application database, as the application role, after migration 0059 and the owner's grant on organization_signups (M23 W4 early): the sign-up store's three calls, sent through DATABASE_URL, work with what the role may do and nothing else. A hold is an insert that names no consumed_at, organization_id or created_at, a delete that reads slug, consumed_at and expires_at, and a returning slug; the name check reads the same three columns; the prune deletes by them. A missing grant is refused 42501 and surfaces here as the store's typed error, which is the failure this file exists to show before the page is wired. The owner (MIGRATION_DATABASE_URL) plants nothing but the aging of this file's own rows and removes them by id after it; the file calls no migration runner. The prune deletes every expired row of the table whoever made it, so this file is run alone.
import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { NeonPublicSignUpStore } from "../src/neon-public-sign-up-store.js";
import { openDatabase } from "../src/open-database.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";
import type { TwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] the sign-up store as the application role (M23 W4 early): DATABASE_URL, which this file needs " +
      "to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "sign-up-store-application-role";
const SETUP_TIMEOUT_MS = 120_000;
const TWO_DAYS_MS = 2 * 86_400_000;
const SECONDS_IN_A_DAY = 86_400;

describe.skipIf(!hasLiveDatabase)(
  "the sign-up store as the application role (application database)",
  () => {
    let connections: TwoRoleConnections;
    const rowsMade: NewSignUp[] = [];

    const store = () => new NeonPublicSignUpStore(connections.applicationUrl);
    const owner = () =>
      openDatabase(connections.ownerUrl, "MIGRATION_DATABASE_URL");

    beforeAll(async () => {
      connections = await requireTwoRoleConnections(LABEL);
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      if (!hasLiveDatabase || rowsMade.length === 0) return;
      await owner().query(
        "delete from organization_signups where id = any($1::text[]) or token_hash = any($2::text[])",
        [
          rowsMade.map(({ id }) => id),
          rowsMade.map(({ tokenHash }) => tokenHash),
        ],
      );
    });

    function newSignUp(): NewSignUp {
      const tag = randomBytes(8).toString("hex");
      const address = `role-${tag}@example.test`;
      const signUp: NewSignUp = {
        id: `roleSu${tag}`.padEnd(21, "0").slice(0, 21),
        tokenHash: randomBytes(32).toString("hex"),
        slug: `role${tag}`,
        displayName: `Role ${tag}`,
        email: address,
        emailNormalForm: address,
        locales: ["ro"],
        defaultLocale: "ro",
      };
      rowsMade.push(signUp);
      return signUp;
    }

    async function rowsOfSlug(
      slug: string,
    ): Promise<Record<string, unknown>[]> {
      return (await owner().query(
        `select id, extract(epoch from (expires_at - created_at))::int as lifetime_seconds
         from organization_signups where slug = $1::text`,
        [slug],
      )) as Record<string, unknown>[];
    }

    async function ageTwoDays(signUp: NewSignUp): Promise<void> {
      await owner().query(
        `update organization_signups
         set created_at = created_at - ($2::double precision * interval '1 millisecond'),
             expires_at = expires_at - ($2::double precision * interval '1 millisecond')
         where id = $1::text`,
        [signUp.id, TWO_DAYS_MS],
      );
    }

    it("holds a name: the insert, and the delete before it, are inside the role's grants, and the row lives a day", async () => {
      const signUp = newSignUp();

      const outcome = await store().holdName(signUp);

      expect(outcome).toBe("held");
      expect(await rowsOfSlug(signUp.slug)).toEqual([
        { id: signUp.id, lifetime_seconds: SECONDS_IN_A_DAY },
      ]);
    });

    it("tells a live name from one nobody holds, and answers 'already held' to a second hold of the live one", async () => {
      const signUp = newSignUp();
      await store().holdName(signUp);

      expect(await store().isNameHeld(signUp.slug)).toBe(true);
      expect(await store().isNameHeld(newSignUp().slug)).toBe(false);
      expect(
        await store().holdName({ ...newSignUp(), slug: signUp.slug }),
      ).toBe("already-held");
      expect(await rowsOfSlug(signUp.slug)).toHaveLength(1);
    });

    it("takes over the name of an expired row: its delete is allowed, and the one row left is the new one", async () => {
      const old = newSignUp();
      await store().holdName(old);
      await ageTwoDays(old);
      const taker: NewSignUp = { ...newSignUp(), slug: old.slug };

      expect(await store().isNameHeld(old.slug)).toBe(false);
      expect(await store().holdName(taker)).toBe("held");

      expect(await rowsOfSlug(old.slug)).toEqual([
        { id: taker.id, lifetime_seconds: SECONDS_IN_A_DAY },
      ]);
    });

    it("prunes an expired row and leaves a live one of this file, and answers a count", async () => {
      const expired = newSignUp();
      const live = newSignUp();
      await store().holdName(expired);
      await store().holdName(live);
      await ageTwoDays(expired);

      const removed = await store().pruneExpired();

      expect(Number.isInteger(removed) && removed >= 1).toBe(true);
      expect(await rowsOfSlug(expired.slug)).toEqual([]);
      expect(await rowsOfSlug(live.slug)).toHaveLength(1);
    });
  },
);
