// Against a listed test database, as the application role, after `0063` and its column grant (M20 W4 plan, D2 and the S1
// criteria): which rows of `organization_settings` an update reaches, which columns it may name, and what the table
// refuses in the two new columns. The owner plants and removes two test organizations; every statement the application
// role sends is rolled back, so a policy that no longer held would still change no row.
import type { Client } from "@neondatabase/serverless";
import { neon } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { openDatabaseSession } from "../src/open-database.js";
import {
  INSUFFICIENT_PRIVILEGE,
  ROW_SECURITY_MESSAGE,
  refusalUnderContext,
} from "./support/application-role-transactions.js";
import type {
  FullRefusal,
  OrganizationContext,
} from "./support/application-role-transactions.js";
import {
  createTestOrganizations,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";
import type { TestOrganizationPair } from "./support/test-organizations.js";
import { requireTwoRoleConnections } from "./support/two-role-connections.js";
import type { TwoRoleConnections } from "./support/two-role-connections.js";

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
if (!hasLiveDatabase) {
  console.warn(
    "[live-suite skipped] updates of organization_settings as the application role (M20 W4 S1): DATABASE_URL, which " +
      "this file needs to be the application role's connection, is not set. Nothing here was asserted.",
  );
}

const LABEL = "organization-settings-update";
const SLUG_MARKER = "m20w4-settings-update-";
const SETUP_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 60_000;

const CHECK_VIOLATION = "23514";
/** What a statement the database accepts reports: `refusalUnderContext` ends every transaction with `select 1/0`. */
const DIVISION_BY_ZERO = "22012";
const PHONE_CHECK = "organization_settings_shop_phone_e164_shape";
const REVISION_CHECK = "organization_settings_revision_positive";

const GRANTED_COLUMNS = [
  "locales",
  "default_locale",
  "display_name",
  "notification_address",
  "shop_phone_e164",
  "revision",
];
const UNGRANTED_COLUMNS = [
  "organization_id",
  "uses_deployment_notification_address",
  "uses_deployment_shop_phone",
  "uses_deployment_origin",
];
const REFUSED_PHONES: readonly [string, string][] = [
  ["the placeholder of the deployment's constant", "+37300000000"],
  ["a country code that starts with zero", "+0123456"],
  ["an empty text", ""],
  ["17 digits", "+12345678901234567"],
  ["16 digits, one over the longest", "+1234567890123456"],
  ["6 digits, one under the shortest", "+123456"],
  ["a number with no plus", "37369123456"],
];
const ACCEPTED_PHONES: readonly [string, string][] = [
  ["a Moldovan number", "'+37369123456'"],
  ["7 digits, the shortest", "'+1234567'"],
  ["15 digits, the longest", "'+123456789012345'"],
  ["null, no phone", "null"],
];

/** The columns `app_provisioning` names when it inserts the settings of a new organization, and no other. */
const PROVISIONED_ROW_INSERT = `insert into organization_settings
  (organization_id, locales, default_locale, display_name, notification_address)
  values ($1::bigint, array['ro','ru'], 'ro', 'Settings update probe', 'office@example.test')`;

describe.skipIf(!hasLiveDatabase)(
  "updates of organization_settings as the application role (M20 W4 S1)",
  () => {
    let connections: TwoRoleConnections;
    let organizations: TestOrganizationPair;
    let session: Client | undefined;
    let ownerUrlToClean: string | undefined;

    beforeAll(async () => {
      connections = await requireTwoRoleConnections(LABEL);
      ownerUrlToClean = connections.ownerUrl;
      organizations = await createTestOrganizations(
        connections.ownerUrl,
        SLUG_MARKER,
      );
      const owner = neon(connections.ownerUrl);
      await owner.transaction((transaction) =>
        [organizations.a, organizations.b].map((organization) =>
          transaction.query(PROVISIONED_ROW_INSERT, [organization]),
        ),
      );
      session = openDatabaseSession(connections.applicationUrl);
      session.on("error", () => undefined);
      await session.connect();
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      await session?.end().catch(() => undefined);
      if (ownerUrlToClean !== undefined) {
        await removeMarkedOrganizations(ownerUrlToClean, SLUG_MARKER);
      }
    }, SETUP_TIMEOUT_MS);

    it(
      "a row inserted by app_provisioning's column list starts at revision 1 with no phone",
      async () => {
        const rows = await neon(connections.ownerUrl).query(
          `select revision::int as revision, shop_phone_e164 from organization_settings
           where organization_id in ($1::bigint, $2::bigint)`,
          [organizations.a, organizations.b],
        );

        expect(rows).toEqual([
          { revision: 1, shop_phone_e164: null },
          { revision: 1, shop_phone_e164: null },
        ]);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "an update with no where changes exactly the row of the context's organization, A's under A and B's under B",
      async () => {
        const statement =
          "update organization_settings set revision = revision";

        expect(await idsUpdatedUnder(contextOfA(), statement)).toEqual([
          contextOfA(),
        ]);
        expect(await idsUpdatedUnder(contextOfB(), statement)).toEqual([
          contextOfB(),
        ]);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "an update naming B's row changes no row under A's context",
      async () => {
        const statement = `update organization_settings set revision = revision where organization_id = ${contextOfB()}`;

        expect(await idsUpdatedUnder(contextOfA(), statement)).toEqual([]);
      },
      TEST_TIMEOUT_MS,
    );

    it.each<[string, OrganizationContext]>([
      ["no context", undefined],
      ["an empty context", ""],
    ])(
      "an update changes no row with %s",
      async (_name, context) => {
        const statement =
          "update organization_settings set revision = revision";

        expect(await idsUpdatedUnder(context, statement)).toEqual([]);
      },
      TEST_TIMEOUT_MS,
    );

    it.each(GRANTED_COLUMNS)(
      "may update %s of its own row",
      async (column) => {
        const statement = `update organization_settings set ${column} = ${column}`;

        expect(await idsUpdatedUnder(contextOfA(), statement)).toEqual([
          contextOfA(),
        ]);
      },
      TEST_TIMEOUT_MS,
    );

    it.each(UNGRANTED_COLUMNS)(
      "is refused an update of %s for want of the privilege, on its own row",
      async (column) => {
        const refusal = await refusalUnderA(column, column);

        expect(refusal.code).toBe(INSUFFICIENT_PRIVILEGE);
        expect(refusal.message).toMatch(/permission denied/);
        expect(refusal.message).not.toMatch(ROW_SECURITY_MESSAGE);
      },
      TEST_TIMEOUT_MS,
    );

    it.each(REFUSED_PHONES)(
      "the table refuses a phone that is %s",
      async (_name, phone) => {
        const refusal = await refusalUnderA("shop_phone_e164", `'${phone}'`);

        expect(refusal.code).toBe(CHECK_VIOLATION);
        expect(refusal.constraint).toBe(PHONE_CHECK);
      },
      TEST_TIMEOUT_MS,
    );

    it.each(ACCEPTED_PHONES)(
      "the table accepts %s",
      async (_name, literal) => {
        const refusal = await refusalUnderA("shop_phone_e164", literal);

        expect(refusal.code).toBe(DIVISION_BY_ZERO);
      },
      TEST_TIMEOUT_MS,
    );

    it(
      "the table refuses revision 0",
      async () => {
        const refusal = await refusalUnderA("revision", "0");

        expect(refusal.code).toBe(CHECK_VIOLATION);
        expect(refusal.constraint).toBe(REVISION_CHECK);
      },
      TEST_TIMEOUT_MS,
    );

    function contextOfA(): string {
      return String(organizations.a);
    }

    function contextOfB(): string {
      return String(organizations.b);
    }

    function refusalUnderA(
      column: string,
      expression: string,
    ): Promise<FullRefusal> {
      return refusalUnderContext(
        connections.applicationUrl,
        contextOfA(),
        `update organization_settings set ${column} = ${expression} where organization_id = ${contextOfA()}`,
      );
    }

    /** The organizations whose rows `statement` updated, in a transaction that is always rolled back. */
    async function idsUpdatedUnder(
      context: OrganizationContext,
      statement: string,
    ): Promise<string[]> {
      if (session === undefined) throw new Error("the session was not opened");
      await session.query("begin");
      try {
        if (context !== undefined) {
          await session.query("select set_config('app.org_id', $1, true)", [
            context,
          ]);
        }
        const { rows } = await session.query<{ id: string }>(
          `${statement} returning organization_id::text as id`,
        );
        return rows.map((row) => row.id);
      } finally {
        await session.query("rollback");
      }
    }
  },
);
