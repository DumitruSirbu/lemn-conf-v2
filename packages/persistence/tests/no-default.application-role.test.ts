// Against the application database, as the application role, after migration 0054 (M18 W9-2, D1 arm (c), D2): an insert into designs that does not name organization_id, sent under the context of organization 2, is refused 42501 by row-level security. Only context 2 can tell the two schemas apart. Under any other context, or none, the policy's with check refuses the row in both: before 0055 the omitted column takes the default 2, which is not the context, and after it the column is null, which equals nothing. Under context 2 the default's row passes the policy (2 = 2), so before 0055 the insert is accepted and the transaction's forced division by zero ends it with 22012, and after 0055 the null fails the policy and the answer is 42501 with the row-security message. The 42501 comes before the not-null check (measured on lemn_conf_m18_w8a, 2026-12-16), which is why the application role never sees 23502 here; the owner's 23502 is no-default.live.test.ts. This is the one write into organization 2 that this wave allows (D2), under a fresh id, in a transaction that cannot commit: the owner then finds no designs row with that id. Run at ledger 54 the first test is red by design (22012), which is the falsification W9-2.4 asks for. The file calls no migration runner.
import { nanoid } from "nanoid";
import { beforeAll, describe, expect, it } from "vitest";

import { openDatabase } from "../src/open-database.js";
import {
  INSUFFICIENT_PRIVILEGE,
  ROW_SECURITY_MESSAGE,
  refusalUnderContext,
} from "./support/application-role-transactions.js";
import { LEMNARIA_ORGANIZATION } from "./support/lemnaria-organization.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";
import type { TwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] no default as the application role (M18 W9-2): DATABASE_URL, which this file needs to be " +
      "the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "no-default-application-role";
const SETUP_TIMEOUT_MS = 120_000;
const ID_PREFIX = "w9-nodefault-";
const ID_RANDOM_LENGTH = 8;
const DESIGN_ID_SHAPE = /^[A-Za-z0-9_-]{21}$/;
const LEMNARIA_CONTEXT = String(LEMNARIA_ORGANIZATION);

/** A fresh id of the shape a later check admits, so that no check can refuse the row before the default is reached. */
const FRESH_DESIGN_ID = `${ID_PREFIX}${nanoid(ID_RANDOM_LENGTH)}`;
const INSERT_NOT_NAMING_THE_ORGANIZATION = `insert into designs (id, schema_version, document) values ('${FRESH_DESIGN_ID}', 1, '{}')`;

describe.skipIf(!hasLiveDatabase)(
  "an insert that does not name its organization, as the application role (application database)",
  () => {
    let connections: TwoRoleConnections;

    beforeAll(async () => {
      connections = await requireTwoRoleConnections(LABEL);
      const [ledger] = await openDatabase(
        connections.ownerUrl,
        "MIGRATION_DATABASE_URL",
      ).query("select max(version)::int as latest from schema_migrations");
      console.info(
        `[${LABEL}] ledger ends at ${String((ledger as { latest: unknown } | undefined)?.latest)}`,
      );
    }, SETUP_TIMEOUT_MS);

    it("uses an id of the shape designs.id will be held to, with this file's prefix", () => {
      expect(FRESH_DESIGN_ID).toMatch(DESIGN_ID_SHAPE);
      expect(FRESH_DESIGN_ID.startsWith(ID_PREFIX)).toBe(true);
    });

    it("designs, under the context of organization 2: the omitted organization is refused 42501 by row-level security, not accepted into Lemnaria", async () => {
      const refusal = await refusalUnderContext(
        connections.applicationUrl,
        LEMNARIA_CONTEXT,
        INSERT_NOT_NAMING_THE_ORGANIZATION,
      );

      expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
      expect(refusal.message).toMatch(ROW_SECURITY_MESSAGE);
    });

    it("the owner finds no designs row with the id the refused insert named", async () => {
      const rows = await openDatabase(
        connections.ownerUrl,
        "MIGRATION_DATABASE_URL",
      ).query("select id from designs where id = $1", [FRESH_DESIGN_ID]);

      expect(rows).toEqual([]);
    });
  },
);
