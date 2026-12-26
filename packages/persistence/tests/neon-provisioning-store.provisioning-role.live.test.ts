// As the provisioning role, on the test database (M23 W4, unwired): the Neon provisioning store runs the provisioning half of the sign-up contract that the fakes pass, and probes P6 (the real batch, its rollback at every statement, two submits of one link) and P8 (a lost reply, a batch that never landed, a taken name, an expired and an unknown link). Three credentials: the owner (MIGRATION_DATABASE_URL) plants other organizations by running the real batch, reads rows back, makes sign-up rows older and removes what the file made; the application role (DATABASE_URL) holds the names and reads the directory; the provisioning role (PROVISIONING_DATABASE_URL) is the store under test. This file commits rows. Every slug starts with `m23pv-` and a tag of the run, and the clean-up removes, in order, the sign-up rows, the tenant rows, the domains and the organizations, after the file and after each check, a failing one included. It calls no migration runner, creates no role and applies no migration, so it holds with or without the guard of migration 0060. The prune of the public side's contract deletes every expired row of the sign-up table, so it is run alone.
import { randomBytes } from "node:crypto";

import { parsePriceBook } from "@lemnaria/configurator-domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { generateAccountId } from "../src/generate-account-id.js";
import { NeonLiveNameDirectory } from "../src/neon-live-name-directory.js";
import { NeonPriceBookStore } from "../src/neon-price-book-store.js";
import { NeonProvisioningStore } from "../src/neon-provisioning-store.js";
import { openProvisioningDatabase } from "../src/open-provisioning-database.js";
import {
  PROVISIONING_STEPS,
  provisioningStatements,
} from "../src/provisioning-batch.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import type { ProvisioningInput } from "../src/provisioning-batch.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import { PROVISIONING_SEND_OPTIONS } from "../src/provisioning-store.js";
import {
  ScopedExecutorError,
  openScopedExecutor,
  scopedExecutorOver,
} from "../src/scoped-executor.js";
import { drawOrganizationId } from "./support/draw-organization-id.js";
import {
  PLATFORM_SIGN_UP_HOST,
  TENANT_APEX,
  makeLiveProvisioningWorld,
  removeEverythingOfTheRun,
  removeLeftoversOfEarlierRuns,
} from "./support/live-provisioning-world.js";
import type { LiveProvisioningWorld } from "./support/live-provisioning-world.js";
import {
  CONSENT_VERSION,
  ContractCheckSkipped,
  OTHER_PASSWORD_HASH,
  PASSWORD_HASH,
  PROVISIONING_CONTRACT,
  provisioningRequestOf,
} from "./support/provisioning-contract.js";
import { installProvisioningFaults } from "./support/provisioning-fetch-faults.js";
import type { ProvisioningFaults } from "./support/provisioning-fetch-faults.js";
import { requireProvisioningConnections } from "./support/provisioning-role-connections.js";
import type { OrganizationRows } from "./support/provisioning-contract.js";
import type { ProvisioningConnections } from "./support/provisioning-role-connections.js";
import { rejectionOf } from "./support/rejection-of.js";

const BATCH_TABLES: readonly string[] = PROVISIONING_STEPS.flatMap(
  ({ table }) => (table === undefined ? [] : [table]),
);
const BATCH_LENGTH = PROVISIONING_STEPS.length + 1;
const GUARD_ABORT = "2201F";
const FIRST_TEST_ORGANIZATION_ID = 3;

function newSignUp(slug: string): NewSignUp {
  const address = `p-${randomBytes(6).toString("hex")}@example.test`;
  return {
    id: generateAccountId(),
    tokenHash: randomBytes(32).toString("hex"),
    slug,
    displayName: `Display ${slug}`,
    email: address,
    emailNormalForm: address,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
  };
}

/** How many rows each table holds of one organization, tables with none left out. */
function countsOf(rows: OrganizationRows): Record<string, number> {
  return Object.fromEntries(
    Object.entries(rows)
      .filter(([, held]) => held.length > 0)
      .map(([table, held]) => [table, held.length]),
  );
}

/** `statements` with `failing` before the statement at `position`; a position past the last appends it. */
function withAFailureBefore<Statement>(
  position: number,
  statements: readonly Statement[],
  failing: Statement,
): readonly Statement[] {
  return [
    ...statements.slice(0, position),
    failing,
    ...statements.slice(position),
  ];
}

/** The count and a digest of the rows of the organizations below the test ones: Lemnaria's and the platform's. */
async function digestOfTheFirstOrganizations(
  world: LiveProvisioningWorld,
): Promise<Record<string, unknown>> {
  const digests: Record<string, unknown> = {};
  for (const table of BATCH_TABLES) {
    const column = table === "organizations" ? "id" : "organization_id";
    const [row] = await world.ownerQuery(
      `select count(*)::int as rows,
         md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by to_jsonb(t)::text), '')) as digest
       from ${table} t where ${column} < ${String(FIRST_TEST_ORGANIZATION_ID)}`,
    );
    digests[table] = row;
  }
  return digests;
}

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
const isConfigured =
  hasLiveDatabase &&
  Boolean(process.env["PROVISIONING_DATABASE_URL"]) &&
  Boolean(process.env["MIGRATION_DATABASE_URL"]);
if (!isConfigured) {
  console.warn(
    "[live-suite skipped] the Neon provisioning store as the provisioning role (M23 W4): it needs DATABASE_URL (the " +
      "application role), MIGRATION_DATABASE_URL (the owner) and PROVISIONING_DATABASE_URL (app_provisioning), all three, " +
      "for one test database. Nothing here was asserted.",
  );
}

const LABEL = "provisioning-store-role";
const SETUP_TIMEOUT_MS = 180_000;
const CHECK_TIMEOUT_MS = 180_000;
const LONG_CHECK_TIMEOUT_MS = 900_000;
const LONG_CHECKS = /a failure at any statement|generated organizations/;
const MS_PER_HOUR = 3_600_000;

describe.skipIf(!isConfigured)(
  "the Neon provisioning store as the provisioning role (test database)",
  () => {
    let connections: ProvisioningConnections;
    let faults: ProvisioningFaults;
    let ownerUrlOfRun: string | undefined;
    let restoreNetwork: (() => void) | undefined;

    const makeWorld = () => makeLiveProvisioningWorld({ connections, faults });

    beforeAll(async () => {
      connections = await requireProvisioningConnections(LABEL);
      ownerUrlOfRun = connections.ownerUrl;
      faults = installProvisioningFaults(connections.provisioningUrl);
      restoreNetwork = () => {
        faults.restore();
      };
      await removeLeftoversOfEarlierRuns(connections.ownerUrl);
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      // A setup that failed has installed nothing and made nothing, and leaves these as they began.
      restoreNetwork?.();
      if (ownerUrlOfRun !== undefined) {
        await removeEverythingOfTheRun(ownerUrlOfRun);
      }
    }, SETUP_TIMEOUT_MS);

    describe("the contract, with the real store, as the role", () => {
      for (const { name, run } of PROVISIONING_CONTRACT) {
        it(
          name,
          async ({ skip }) => {
            try {
              await run(makeWorld);
            } catch (failure) {
              if (failure instanceof ContractCheckSkipped) skip(failure.reason);
              throw failure;
            }
          },
          LONG_CHECKS.test(name) ? LONG_CHECK_TIMEOUT_MS : CHECK_TIMEOUT_MS,
        );
      }
    });

    async function heldSignUp(
      world: LiveProvisioningWorld,
      base: string,
    ): Promise<NewSignUp> {
      const signUp = newSignUp(world.freshName(base));
      expect(await world.signUps.holdName(signUp)).toBe("held");
      return signUp;
    }

    /** The real batch for a sign-up, as the role, under an id drawn for it. */
    function roleExecutor(organizationId: OrganizationId) {
      return scopedExecutorOver(
        organizationId,
        openProvisioningDatabase(connections.provisioningUrl),
      );
    }

    function inputOf(signUpId: string): ProvisioningInput {
      return {
        signUpId,
        accountId: generateAccountId(),
        passwordHash: PASSWORD_HASH,
        consentVersion: CONSENT_VERSION,
        versionId: generateAccountId(),
        tenantApex: TENANT_APEX,
      };
    }

    describe("the role of the connection", () => {
      it("is app_provisioning, as the store's own draw reads it", async () => {
        const id = await drawOrganizationId(connections.provisioningUrl);

        expect(id).toBeGreaterThanOrEqual(FIRST_TEST_ORGANIZATION_ID);
      });

      it("creates nothing over the owner's connection, which could insert every row, and reports the wrong role", async () => {
        const world = await makeWorld();
        const signUp = await heldSignUp(world, "owner");
        const facts: unknown[] = [];
        const store = new NeonProvisioningStore({
          tenantApex: TENANT_APEX,
          platformSignUpHost: PLATFORM_SIGN_UP_HOST,
          directory: new NeonLiveNameDirectory(connections.applicationUrl),
          connectionUrl: connections.ownerUrl,
          onAttemptFailure: (fact) => {
            facts.push(fact);
          },
        });

        const outcome = await store.provisionOrganization(
          provisioningRequestOf(signUp.tokenHash),
        );

        expect(outcome).toEqual({ kind: "try-again" });
        expect(facts).toEqual([
          {
            stage: "draw",
            errorType: "ProvisioningRoleError",
            sqlState: undefined,
          },
        ]);
        expect(await world.organizationIds()).toEqual([]);
        expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
          isConsumed: false,
        });
      });
    });

    describe("probe P6: the real batch, as the role", () => {
      it("makes exactly the rows of W4-1, each under the one id it drew, and consumes the link", async () => {
        const world = await makeWorld();
        const signUp = await heldSignUp(world, "p6a");
        const id = await drawOrganizationId(connections.provisioningUrl);

        await roleExecutor(id).queryAll(
          (scope) => provisioningStatements(scope, inputOf(signUp.id)),
          PROVISIONING_SEND_OPTIONS,
        );

        const rows = await world.rowsOf(id);
        expect(countsOf(rows)).toEqual({
          ...Object.fromEntries(BATCH_TABLES.map((table) => [table, 1])),
          organization_signups: 1,
        });
        expect(rows["organizations"]?.[0]).toMatchObject({
          id,
          slug: signUp.slug,
          kind: "manufacturer",
          status: "active",
          is_fallback_for_unmapped_hosts: false,
        });
        for (const table of BATCH_TABLES.filter((t) => t !== "organizations")) {
          expect(rows[table]?.[0]?.["organization_id"], table).toBe(id);
        }
        expect(rows["organization_domains"]?.[0]).toMatchObject({
          host: `${signUp.slug}.${TENANT_APEX}`,
          is_canonical: true,
        });
        expect(rows["accounts"]?.[0]).toMatchObject({
          role: "administrator",
          email: signUp.email,
          password_hash: PASSWORD_HASH,
          privacy_notice_version: CONSENT_VERSION,
        });
        expect(rows["accounts"]?.[0]?.["email_verified_at"]).not.toBeNull();
        expect(rows["translation_versions"]?.[0]?.["id"]).toBe(
          "translationVersion001",
        );
        const [version] = rows["price_book_versions"] ?? [];
        expect(version).toMatchObject({
          sequence_number: 1,
          published_by_account_id: rows["accounts"]?.[0]?.["id"],
        });
        expect(rows["price_book_draft"]?.[0]?.["base_version_id"]).toBe(
          version?.["id"],
        );
        expect(await world.signUpOf(signUp.tokenHash)).toEqual({
          isConsumed: true,
          organizationId: id,
          holdsEmail: false,
        });
      });

      it.each(
        Array.from({ length: BATCH_LENGTH + 1 }, (_, position) => position),
      )(
        "a failure forced before position %i, the one after the consume included, leaves no row of the organization in any table and the link unconsumed",
        async (position) => {
          const world = await makeWorld();
          const signUp = await heldSignUp(world, "p6b");
          const id = await drawOrganizationId(connections.provisioningUrl);

          const failure = await rejectionOf(
            roleExecutor(id).queryAll(
              (scope) =>
                withAFailureBefore(
                  position,
                  provisioningStatements(scope, inputOf(signUp.id)),
                  scope.sql`select power(0, -1)`,
                ),
              PROVISIONING_SEND_OPTIONS,
            ),
          );

          expect(failure).toBeInstanceOf(ScopedExecutorError);
          expect((failure as Error).cause).toEqual({
            name: "NeonDbError",
            code: GUARD_ABORT,
          });
          expect(countsOf(await world.rowsOf(id))).toEqual({});
          expect(await world.signUpOf(signUp.tokenHash)).toEqual({
            isConsumed: false,
            organizationId: null,
            holdsEmail: true,
          });
          await roleExecutor(
            await drawOrganizationId(connections.provisioningUrl),
          ).queryAll(
            (scope) => provisioningStatements(scope, inputOf(signUp.id)),
            PROVISIONING_SEND_OPTIONS,
          );
          expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
            isConsumed: true,
            holdsEmail: false,
          });
        },
        CHECK_TIMEOUT_MS,
      );

      it(
        "makes one organization of two submits of one link at the same time with two passwords, answers both with the login, stores one of the two hashes and leaves every other organization as it was",
        async () => {
          const world = await makeWorld();
          const planted = await world.plantOrganization(
            world.freshName("other"),
          );
          const signUp = await heldSignUp(world, "race");
          const plantedBefore = JSON.stringify(await world.rowsOf(planted));
          const platformBefore = await digestOfTheFirstOrganizations(world);
          const batchesBefore = faults.sentBatches.length;
          faults.holdBatchesUntil(2);

          const outcomes = await Promise.all([
            world
              .newProvisioningStore()
              .provisionOrganization(
                provisioningRequestOf(signUp.tokenHash, PASSWORD_HASH),
              ),
            world
              .newProvisioningStore()
              .provisionOrganization(
                provisioningRequestOf(signUp.tokenHash, OTHER_PASSWORD_HASH),
              ),
          ]);

          const expected = {
            kind: "go-to-login",
            host: `${signUp.slug}.${TENANT_APEX}`,
            locale: "ro",
          };
          expect(outcomes).toEqual([expected, expected]);
          expect(faults.sentBatches.length - batchesBefore).toBe(2);
          const made = (await world.organizationIds()).filter(
            (id) => id !== planted,
          );
          expect(made).toHaveLength(1);
          const accounts = (await world.rowsOf(made[0] ?? 0))["accounts"] ?? [];
          expect(accounts).toHaveLength(1);
          expect([PASSWORD_HASH, OTHER_PASSWORD_HASH]).toContain(
            accounts[0]?.["password_hash"],
          );
          expect(JSON.stringify(await world.rowsOf(planted))).toBe(
            plantedBefore,
          );
          expect(await digestOfTheFirstOrganizations(world)).toEqual(
            platformBefore,
          );
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("probe P8: what a visitor is told after each way a batch can end", () => {
      it.each(["empty-reply", "cold-start-refusal"] as const)(
        "a request that commits and whose reply is lost as %s is answered with the login, and the batch was sent once",
        async (lostReply) => {
          const world = await makeWorld();
          const signUp = await heldSignUp(world, "p8lost");
          const batchesBefore = faults.sentBatches.length;
          const droppedBefore = faults.droppedReplies();
          faults.dropNextReply(lostReply);

          const outcome = await world.provisioning.provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          expect(outcome).toEqual({
            kind: "go-to-login",
            host: `${signUp.slug}.${TENANT_APEX}`,
            locale: "ro",
          });
          expect(faults.droppedReplies() - droppedBefore).toBe(1);
          expect(faults.sentBatches.length - batchesBefore).toBe(1);
          expect(await world.organizationIds()).toHaveLength(1);
          expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
            isConsumed: true,
          });
        },
        CHECK_TIMEOUT_MS,
      );

      it.each([
        ["a request that never reached the database", "network", 0],
        [
          "a unique violation that no existing name caused",
          "unique-violation",
          5,
        ],
        ["a guard abort", "guard-abort", 0],
      ] as const)(
        "%s is answered try-again, never taken, and nothing is made or consumed",
        async (_name, kind, index) => {
          const world = await makeWorld();
          const signUp = await heldSignUp(world, "p8never");
          const batchesBefore = faults.sentBatches.length;
          await world.failAtStatement(index, kind);

          const outcome = await world.provisioning.provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          expect(outcome).toEqual({ kind: "try-again" });
          expect(faults.sentBatches.length - batchesBefore).toBe(1);
          expect(await world.organizationIds()).toEqual([]);
          expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
            isConsumed: false,
            holdsEmail: true,
          });
        },
        CHECK_TIMEOUT_MS,
      );

      it(
        "answers address-taken for a slug an organization holds, and for a host another organization holds, and consumes nothing",
        async () => {
          const world = await makeWorld();
          const takenSlug = world.freshName("p8slug");
          const planted = await world.plantOrganization(takenSlug);
          const bySlug = newSignUp(takenSlug);
          expect(await world.signUps.holdName(bySlug)).toBe("held");
          const hostSlug = world.freshName("p8host");
          const owner = await world.plantOrganization(
            world.freshName("p8owner"),
            {
              hostLabel: hostSlug,
            },
          );
          const byHost = newSignUp(hostSlug);
          expect(await world.signUps.holdName(byHost)).toBe("held");

          for (const signUp of [bySlug, byHost]) {
            expect(
              await world.provisioning.provisionOrganization(
                provisioningRequestOf(signUp.tokenHash),
              ),
            ).toEqual({ kind: "address-taken" });
            expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
              isConsumed: false,
              holdsEmail: true,
            });
          }
          expect(await world.organizationIds()).toEqual([planted, owner]);
        },
        CHECK_TIMEOUT_MS,
      );

      it(
        "answers link-expired for a link past its day and for a link no row has, and sends no batch for either",
        async () => {
          const world = await makeWorld();
          const signUp = await heldSignUp(world, "p8old");
          await world.advanceTimeMs(25 * MS_PER_HOUR);
          const batchesBefore = faults.sentBatches.length;

          const expired = await world.provisioning.provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );
          const unknown = await world.provisioning.provisionOrganization(
            provisioningRequestOf(randomBytes(32).toString("hex")),
          );

          expect([expired, unknown]).toEqual([
            { kind: "link-expired" },
            { kind: "link-expired" },
          ]);
          expect(faults.sentBatches.length).toBe(batchesBefore);
          expect(await world.organizationIds()).toEqual([]);
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("W4-5, the database half: the organization the store made has a price book", () => {
      it(
        "answers an active version, number 1, to the application role under the new organization's context",
        async () => {
          const world = await makeWorld();
          const signUp = await heldSignUp(world, "w45book");
          expect(
            await world.provisioning.provisionOrganization(
              provisioningRequestOf(signUp.tokenHash),
            ),
          ).toMatchObject({ kind: "go-to-login" });
          const [organizationId] = await world.organizationIds();

          const reading = await new NeonPriceBookStore(
            openScopedExecutor(
              parseOrganizationId(organizationId),
              connections.applicationUrl,
            ),
          ).readActive();

          if (reading.kind !== "found") {
            throw new Error("the new organization has no active price book");
          }
          const { version } = reading;
          expect(version.sequenceNumber).toBe(1);
          // `readActivePriceBook` refuses a stored book whose own `version` is not its version's id.
          expect(version.book).toMatchObject({ version: version.versionId });
          expect(parsePriceBook(version.book).ok).toBe(true);
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("the live directory read, over the application role", () => {
      it(
        "holds a slug and a host of any status, and holds nothing for a name no organization has, the fallback organization notwithstanding",
        async () => {
          const world = await makeWorld();
          const slug = world.freshName("dir");
          const hostLabel = world.freshName("dirhost");
          const planted = await world.plantOrganization(slug, { hostLabel });
          await world.ownerQuery(
            "update organizations set status = 'suspended' where id = $1::bigint",
            [planted],
          );
          const directory = new NeonLiveNameDirectory(
            connections.applicationUrl,
          );
          const unused = world.freshName("unused");

          const answers = await Promise.all([
            directory.holdsSlugOrHost({
              slug,
              host: `${unused}.${TENANT_APEX}`,
            }),
            directory.holdsSlugOrHost({
              slug: unused,
              host: `${hostLabel}.${TENANT_APEX}`,
            }),
            directory.holdsSlugOrHost({
              slug: unused,
              host: `${unused}.${TENANT_APEX}`,
            }),
          ]);

          expect(answers).toEqual([true, true, false]);
        },
        CHECK_TIMEOUT_MS,
      );
    });
  },
);
