// Adversarial QA of the Neon provisioning store as the provisioning role, on the test database (M23 W4, unwired). What the
// offline file cannot show because Postgres decides it: the id the sequence draws, the ids the store mints, a link that
// ages out between the store's read and its batch, a name taken in that gap (a slug, a host, a suspended organization's
// slug), five submits of one link at once, a lost reply followed by a read of the link, and a store handed the
// application role's connection string instead of the provisioning role's. Three credentials, as the implementer's file:
// the owner plants and reads back and removes (MIGRATION_DATABASE_URL), the application role holds names and reads the
// directory (DATABASE_URL), the provisioning role is the store under test (PROVISIONING_DATABASE_URL). This file commits
// rows, every one under a slug that starts with `m23qa-` and a tag of the run, and removes them (sign-up rows, tenant
// rows, domains, organizations) before and after, counting what is left. It calls no migration runner, creates no role,
// changes no grant and runs no prune, so it holds with or without the guard of migration 0060.
import { randomBytes } from "node:crypto";

import { neonConfig } from "@neondatabase/serverless";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { drawOrganizationId } from "./support/draw-organization-id.js";
import { generateAccountId } from "../src/generate-account-id.js";
import { NeonLiveNameDirectory } from "../src/neon-live-name-directory.js";
import { NeonProvisioningStore } from "../src/neon-provisioning-store.js";
import { NeonPublicSignUpStore } from "../src/neon-public-sign-up-store.js";
import { openDatabase } from "../src/open-database.js";
import { ProvisioningStoreError } from "../src/provisioning-store-error.js";
import type { NewSignUp } from "../src/provisioning-sign-up-store.js";
import {
  CONSENT_VERSION,
  PASSWORD_HASH,
  provisioningRequestOf,
} from "./support/provisioning-contract.js";
import { installProvisioningFaults } from "./support/provisioning-fetch-faults.js";
import type { ProvisioningFaults } from "./support/provisioning-fetch-faults.js";
import { requireProvisioningConnections } from "./support/provisioning-role-connections.js";
import type { ProvisioningConnections } from "./support/provisioning-role-connections.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  insertOrganization,
  removeMarkedOrganizations,
} from "./support/test-organizations.js";

const MARKER = "m23qa-";
const RUN_MARKER = `${MARKER}${randomBytes(2).toString("hex")}`;
const TENANT_APEX = "m23qa.invalid";
const PLATFORM_SIGN_UP_HOST = `${RUN_MARKER}-join.${TENANT_APEX}`;
const ACCOUNT_ID_SHAPE = /^[A-Za-z0-9_-]{21}$/;
const FIRST_TEST_ORGANIZATION_ID = 3;
const HOURS_PAST_EXPIRY = 25;
const LABEL = "provisioning-store-adversarial";
const SETUP_TIMEOUT_MS = 180_000;
const CHECK_TIMEOUT_MS = 180_000;

const hasLiveDatabase = Boolean(process.env["DATABASE_URL"]);
const isConfigured =
  hasLiveDatabase &&
  Boolean(process.env["PROVISIONING_DATABASE_URL"]) &&
  Boolean(process.env["MIGRATION_DATABASE_URL"]);
if (!isConfigured) {
  console.warn(
    "[live-suite skipped] adversarial QA of the Neon provisioning store as the provisioning role (M23 W4): it needs " +
      "DATABASE_URL (the application role), MIGRATION_DATABASE_URL (the owner) and PROVISIONING_DATABASE_URL " +
      "(app_provisioning), all three, for one test database. Nothing here was asserted.",
  );
}

type OwnerQuery = (
  statement: string,
  values?: unknown[],
) => Promise<Record<string, unknown>[]>;

let namesMade = 0;

function freshName(base: string): string {
  namesMade += 1;
  return `${RUN_MARKER}-${base}${String(namesMade)}`;
}

function newSignUp(slug: string): NewSignUp {
  const address = `qa-${randomBytes(6).toString("hex")}@example.test`;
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

/** A hash of the argon2id shape that differs from every other by its index. */
function passwordHashNumber(index: number): string {
  return `$argon2id$v=19$m=1,t=1,p=1$Salt${String(index)}${"x".repeat(18)}$Hash${String(index)}${"y".repeat(18)}`;
}

describe.skipIf(!isConfigured)(
  "adversarial: the Neon provisioning store as the provisioning role (test database)",
  () => {
    let connections: ProvisioningConnections;
    let faults: ProvisioningFaults;
    let ownerQuery: OwnerQuery;
    let signUps: NeonPublicSignUpStore;
    let afterNextDraw: (() => Promise<void>) | undefined;
    let removeDrawHook: (() => void) | undefined;

    function newStore(
      overrides: { connectionUrl?: string; mintId?: () => string } = {},
    ): NeonProvisioningStore {
      return new NeonProvisioningStore({
        tenantApex: TENANT_APEX,
        platformSignUpHost: PLATFORM_SIGN_UP_HOST,
        directory: new NeonLiveNameDirectory(connections.applicationUrl),
        connectionUrl: connections.provisioningUrl,
        ...overrides,
      });
    }

    async function heldSignUp(base: string): Promise<NewSignUp> {
      const signUp = newSignUp(freshName(base));
      expect(await signUps.holdName(signUp)).toBe("held");
      return signUp;
    }

    async function countsOfTheMarker(): Promise<Record<string, number>> {
      const like = `${MARKER}%`;
      const [row] = await ownerQuery(
        `select
           (select count(*) from organizations where slug like $1)::int as organizations,
           (select count(*) from organization_domains where host like $1)::int as domains,
           (select count(*) from accounts where organization_id in (select id from organizations where slug like $1))::int as accounts,
           (select count(*) from organization_signups where slug like $1)::int as signups`,
        [like],
      );
      return Object.fromEntries(
        Object.entries(row ?? {}).map(([key, value]) => [key, Number(value)]),
      );
    }

    async function organizationOf(slug: string): Promise<number | undefined> {
      const [row] = await ownerQuery(
        "select id::int as id from organizations where slug = $1",
        [slug],
      );
      return row === undefined ? undefined : Number(row["id"]);
    }

    async function signUpView(tokenHash: string) {
      const [row] = await ownerQuery(
        `select consumed_at is not null as is_consumed, organization_id::int as organization_id,
           (email is not null) as holds_email
         from organization_signups where token_hash = $1`,
        [tokenHash],
      );
      return row;
    }

    async function ageOut(tokenHash: string): Promise<void> {
      await ownerQuery(
        `update organization_signups
         set created_at = created_at - interval '${String(HOURS_PAST_EXPIRY)} hours',
             expires_at = expires_at - interval '${String(HOURS_PAST_EXPIRY)} hours'
         where token_hash = $1`,
        [tokenHash],
      );
    }

    async function removeEverythingOfThisFile(): Promise<void> {
      await ownerQuery("delete from organization_signups where slug like $1", [
        `${MARKER}%`,
      ]);
      await removeMarkedOrganizations(connections.ownerUrl, MARKER);
    }

    /** Runs `action` once, right after the next draw of an organization id by the provisioning role has been answered. */
    function afterTheDraw(action: () => Promise<void>): void {
      afterNextDraw = action;
    }

    function installDrawHook(provisioningUrl: string): () => void {
      const original = neonConfig.fetchFunction as typeof fetch;
      neonConfig.fetchFunction = async (url: string, init: RequestInit) => {
        const response = await original(url, init);
        const headers = init.headers as Record<string, string> | undefined;
        const body = JSON.parse(init.body as string) as { query?: string };
        const isDraw =
          headers?.["Neon-Connection-String"] === provisioningUrl &&
          body.query?.includes("nextval") === true;
        const action = isDraw ? afterNextDraw : undefined;
        if (action !== undefined) {
          afterNextDraw = undefined;
          await action();
        }
        return response;
      };
      return () => {
        neonConfig.fetchFunction = original;
      };
    }

    beforeAll(async () => {
      connections = await requireProvisioningConnections(LABEL);
      const owner = openDatabase(
        connections.ownerUrl,
        "MIGRATION_DATABASE_URL",
      );
      ownerQuery = async (statement, values = []) =>
        (await owner.query(statement, values)) as Record<string, unknown>[];
      signUps = new NeonPublicSignUpStore(connections.applicationUrl);
      faults = installProvisioningFaults(connections.provisioningUrl);
      removeDrawHook = installDrawHook(connections.provisioningUrl);
      await removeEverythingOfThisFile();
    }, SETUP_TIMEOUT_MS);

    afterAll(async () => {
      removeDrawHook?.();
      faults.restore();
      await removeEverythingOfThisFile();
      expect(await countsOfTheMarker()).toEqual({
        organizations: 0,
        domains: 0,
        accounts: 0,
        signups: 0,
      });
    }, SETUP_TIMEOUT_MS);

    describe("the id the sequence draws", () => {
      it(
        "gives every one of twelve draws made at once a different safe integer of at least 3, and a later draw a larger one",
        async () => {
          const drawn = await Promise.all(
            Array.from({ length: 12 }, () =>
              drawOrganizationId(connections.provisioningUrl),
            ),
          );
          const later = await drawOrganizationId(connections.provisioningUrl);

          expect(new Set(drawn).size).toBe(12);
          for (const id of drawn) {
            expect(Number.isSafeInteger(id)).toBe(true);
            expect(id).toBeGreaterThanOrEqual(FIRST_TEST_ORGANIZATION_ID);
          }
          expect(later).toBeGreaterThan(Math.max(...drawn));
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("the ids the store mints", () => {
      it(
        "gives each organization an administrator and a first price book version of 21 URL-safe characters that differ, aligned where the batch uses them, and organizations that rise",
        async () => {
          const made: number[] = [];
          for (let round = 0; round < 3; round += 1) {
            const signUp = await heldSignUp("ids");

            const outcome = await newStore().provisionOrganization(
              provisioningRequestOf(signUp.tokenHash),
            );

            expect(outcome.kind).toBe("go-to-login");
            const id = await organizationOf(signUp.slug);
            expect(id).toBeGreaterThanOrEqual(FIRST_TEST_ORGANIZATION_ID);
            made.push(id ?? 0);
            const [account] = await ownerQuery(
              "select id, role, email_verified_at is not null as is_verified, privacy_notice_version from accounts where organization_id = $1",
              [id],
            );
            const [version] = await ownerQuery(
              "select id, published_by_account_id from price_book_versions where organization_id = $1",
              [id],
            );
            const [draft] = await ownerQuery(
              "select base_version_id from price_book_draft where organization_id = $1",
              [id],
            );
            expect(String(account?.["id"])).toMatch(ACCOUNT_ID_SHAPE);
            expect(String(version?.["id"])).toMatch(ACCOUNT_ID_SHAPE);
            expect(version?.["id"]).not.toBe(account?.["id"]);
            expect(version?.["published_by_account_id"]).toBe(account?.["id"]);
            expect(draft?.["base_version_id"]).toBe(version?.["id"]);
            expect(account).toMatchObject({
              role: "administrator",
              is_verified: true,
              privacy_notice_version: CONSENT_VERSION,
            });
          }
          expect(made).toEqual([...made].sort((a, b) => a - b));
          expect(new Set(made).size).toBe(3);
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("what is true between the store's read and its batch", () => {
      it(
        "answers link-expired, makes nothing and leaves the row unconsumed when the link ages out after the store has read it live and drawn its id",
        async () => {
          const signUp = await heldSignUp("age");
          const batchesBefore = faults.sentBatches.length;
          afterTheDraw(() => ageOut(signUp.tokenHash));

          const outcome = await newStore().provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          expect(outcome).toEqual({ kind: "link-expired" });
          expect(faults.sentBatches.length - batchesBefore).toBe(1);
          expect(await organizationOf(signUp.slug)).toBeUndefined();
          expect(await signUpView(signUp.tokenHash)).toMatchObject({
            is_consumed: false,
            holds_email: true,
          });
        },
        CHECK_TIMEOUT_MS,
      );

      it(
        "answers address-taken, makes nothing and leaves the row unconsumed when another organization takes the slug after the store has drawn its id",
        async () => {
          const signUp = await heldSignUp("slugrace");
          const batchesBefore = faults.sentBatches.length;
          afterTheDraw(async () => {
            await insertOrganization(connections.ownerUrl, signUp.slug);
          });

          const outcome = await newStore().provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          expect(outcome).toEqual({ kind: "address-taken" });
          expect(faults.sentBatches.length - batchesBefore).toBe(1);
          expect(await signUpView(signUp.tokenHash)).toMatchObject({
            is_consumed: false,
            organization_id: null,
            holds_email: true,
          });
          const [held] = await ownerQuery(
            "select count(*)::int as organizations from organizations where slug = $1",
            [signUp.slug],
          );
          expect(held).toEqual({ organizations: 1 });
        },
        CHECK_TIMEOUT_MS,
      );

      it(
        "answers address-taken when another organization is mapped to the new host after the store has drawn its id, with the slug itself free",
        async () => {
          const signUp = await heldSignUp("hostrace");
          const owner = await insertOrganization(
            connections.ownerUrl,
            freshName("hostowner"),
          );
          afterTheDraw(async () => {
            await ownerQuery(
              `insert into organization_domains (host, organization_id, kind, verified_at, is_canonical)
               values ($1, $2, 'subdomain', now(), true)`,
              [`${signUp.slug}.${TENANT_APEX}`, owner],
            );
          });

          const outcome = await newStore().provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          expect(outcome).toEqual({ kind: "address-taken" });
          expect(await organizationOf(signUp.slug)).toBeUndefined();
          expect(await signUpView(signUp.tokenHash)).toMatchObject({
            is_consumed: false,
          });
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("a name an organization of any status holds", () => {
      it(
        "is told address-taken, by a read and by provisioning, for the slug of a suspended organization, and the link stays live",
        async () => {
          const slug = freshName("susp");
          const suspended = await insertOrganization(
            connections.ownerUrl,
            slug,
          );
          await ownerQuery(
            "update organizations set status = 'suspended' where id = $1::bigint",
            [suspended],
          );
          const signUp = newSignUp(slug);
          expect(await signUps.holdName(signUp)).toBe("held");
          const store = newStore();

          const read = await store.readLink(signUp.tokenHash);
          const outcome = await store.provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          expect(read).toEqual({ kind: "address-taken" });
          expect(outcome).toEqual({ kind: "address-taken" });
          expect(await signUpView(signUp.tokenHash)).toMatchObject({
            is_consumed: false,
            holds_email: true,
          });
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("the platform's own sign-up host", () => {
      it(
        "is told address-taken for a slug whose host is it, with no id drawn, no batch sent and the link left live",
        async () => {
          const signUp = newSignUp(`${RUN_MARKER}-join`);
          expect(await signUps.holdName(signUp)).toBe("held");
          const batchesBefore = faults.sentBatches.length;

          const outcome = await newStore().provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          expect(outcome).toEqual({ kind: "address-taken" });
          expect(faults.sentBatches.length).toBe(batchesBefore);
          expect(await organizationOf(signUp.slug)).toBeUndefined();
          expect(await signUpView(signUp.tokenHash)).toMatchObject({
            is_consumed: false,
            holds_email: true,
          });
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("after the organization is made", () => {
      it(
        "reads and provisions the same link as the login, never as taken though the directory now holds its own slug and host, and sends no second batch",
        async () => {
          const signUp = await heldSignUp("own");
          const store = newStore();
          const first = await store.provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );
          const batchesAfterFirst = faults.sentBatches.length;
          const directoryHolds = await new NeonLiveNameDirectory(
            connections.applicationUrl,
          ).holdsSlugOrHost({
            slug: signUp.slug,
            host: `${signUp.slug}.${TENANT_APEX}`,
          });

          const read = await store.readLink(signUp.tokenHash);
          const again = await store.provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          const login = {
            kind: "go-to-login",
            host: `${signUp.slug}.${TENANT_APEX}`,
            locale: "ro",
          };
          expect(directoryHolds).toBe(true);
          expect([first, read, again]).toEqual([login, login, login]);
          expect(faults.sentBatches.length).toBe(batchesAfterFirst);
        },
        CHECK_TIMEOUT_MS,
      );

      it(
        "still answers the login, by a read and by provisioning, for a consumed link that is older than its day, and sends no batch (ADR 0201 decision 6 keeps a consumed row for seven days)",
        async () => {
          const signUp = await heldSignUp("aged");
          const store = newStore();
          await store.provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );
          await ownerQuery(
            `update organization_signups
             set created_at = created_at - interval '${String(HOURS_PAST_EXPIRY)} hours',
                 expires_at = expires_at - interval '${String(HOURS_PAST_EXPIRY)} hours',
                 consumed_at = consumed_at - interval '${String(HOURS_PAST_EXPIRY)} hours'
             where token_hash = $1`,
            [signUp.tokenHash],
          );
          const batchesBefore = faults.sentBatches.length;

          const read = await store.readLink(signUp.tokenHash);
          const again = await store.provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          const login = {
            kind: "go-to-login",
            host: `${signUp.slug}.${TENANT_APEX}`,
            locale: "ro",
          };
          expect([read, again]).toEqual([login, login]);
          expect(faults.sentBatches.length).toBe(batchesBefore);
        },
        CHECK_TIMEOUT_MS,
      );

      it(
        "tells a commit whose reply was lost the login and not taken, though the organization's own slug is in the directory when the settlement asks",
        async () => {
          const signUp = await heldSignUp("lost");
          const batchesBefore = faults.sentBatches.length;
          const droppedBefore = faults.droppedReplies();
          faults.dropNextReply("empty-reply");

          const outcome = await newStore().provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

          expect(faults.droppedReplies() - droppedBefore).toBe(1);
          expect(faults.sentBatches.length - batchesBefore).toBe(1);

          expect(outcome).toEqual({
            kind: "go-to-login",
            host: `${signUp.slug}.${TENANT_APEX}`,
            locale: "ro",
          });
          expect(await signUpView(signUp.tokenHash)).toMatchObject({
            is_consumed: true,
            holds_email: false,
          });
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("five submits of one link at once", () => {
      it(
        "make one organization, answer all five with the login, and keep exactly one of the five passwords",
        async () => {
          const signUp = await heldSignUp("five");
          const hashes = Array.from({ length: 5 }, (_, at) =>
            passwordHashNumber(at),
          );
          const batchesBefore = faults.sentBatches.length;
          faults.holdBatchesUntil(5);

          const outcomes = await Promise.all(
            hashes.map((hash) =>
              newStore().provisionOrganization(
                provisioningRequestOf(signUp.tokenHash, hash),
              ),
            ),
          );

          expect(new Set(outcomes.map(({ kind }) => kind))).toEqual(
            new Set(["go-to-login"]),
          );
          expect(faults.sentBatches.length - batchesBefore).toBe(5);
          const id = await organizationOf(signUp.slug);
          const accounts = await ownerQuery(
            "select password_hash from accounts where organization_id = $1",
            [id],
          );
          expect(accounts).toHaveLength(1);
          expect(hashes).toContain(accounts[0]?.["password_hash"]);
          expect(PASSWORD_HASH).not.toBe(accounts[0]?.["password_hash"]);
        },
        CHECK_TIMEOUT_MS,
      );
    });

    describe("a store handed the application role's connection string", () => {
      it(
        "cannot read the link, rejects without a value in the error, and creates nothing",
        async () => {
          const signUp = await heldSignUp("wrongrole");
          const store = newStore({ connectionUrl: connections.applicationUrl });

          const failure = await rejectionOf(
            store.provisionOrganization(
              provisioningRequestOf(signUp.tokenHash),
            ),
          );

          expect(failure).toBeInstanceOf(ProvisioningStoreError);
          expect((failure as Error).cause).toEqual({
            name: "NeonDbError",
            code: "42501",
          });
          expect(JSON.stringify(failure)).not.toContain(signUp.tokenHash);
          expect(await organizationOf(signUp.slug)).toBeUndefined();
          expect(await signUpView(signUp.tokenHash)).toMatchObject({
            is_consumed: false,
          });
        },
        CHECK_TIMEOUT_MS,
      );
    });
  },
);
