import { randomBytes } from "node:crypto";

import fc from "fast-check";
import { expect } from "vitest";

import { PROVISIONING_STEPS } from "../../src/provisioning-batch.js";
import type {
  NewSignUp,
  PublicSignUpStore,
} from "../../src/provisioning-sign-up-store.js";
import type { ProvisioningStore } from "../../src/provisioning-store.js";

/**
 * One contract for the sign-up store (the public side) and the provisioning store, which any implementation is run
 * through: the in-memory fakes now, a Neon implementation when one exists. An implementation hands the suite a
 * `ProvisioningContractWorld`: the two stores over one database, and the few controls and owner's views a test needs
 * that the stores themselves must not offer (rows read back, a failure at one statement, a dropped reply).
 *
 * Every control and view is asynchronous, because a database can answer only with promises. A world may share its
 * database with other worlds and with rows it did not make: it speaks only of the organizations and sign-ups that it
 * planted or that its stores made, and it hands out the names a check uses (`freshName`), so two runs never collide.
 */

export type FailureKind = "guard-abort" | "unique-violation" | "network";

/** A sign-up row as its owner sees it: whether it still holds personal data, never the data itself. */
export interface SignUpOwnerView {
  readonly isConsumed: boolean;
  readonly organizationId: number | null;
  readonly holdsEmail: boolean;
  readonly holdsPasswordHash: boolean;
}

export type OrganizationRows = Readonly<
  Record<string, readonly Readonly<Record<string, unknown>>[]>
>;

export interface ProvisioningContractWorld {
  readonly signUps: PublicSignUpStore;
  readonly provisioning: ProvisioningStore;
  readonly tenantApex: string;
  /** How many statements one provisioning batch sends, the guard and the consume included. */
  readonly statementsPerBatch: number;
  /** A name no other check or run of this world has used, made from `base`: a valid slug. */
  freshName(base: string): string;
  /** Makes every sign-up row older by this long: the statements read the database's own clock, so a time is moved, not set. */
  advanceTimeMs(milliseconds: number): Promise<void>;
  /** Another organization with every table filled, and its id. `hostLabel` maps its canonical host under another label. */
  plantOrganization(
    slug: string,
    options?: { readonly hostLabel?: string },
  ): Promise<number>;
  /** The organizations this world planted or its provisioning store made. */
  organizationIds(): Promise<readonly number[]>;
  rowsOf(organizationId: number): Promise<OrganizationRows>;
  signUpOf(tokenHash: string): Promise<SignUpOwnerView | undefined>;
  /** How many sign-up rows hold this slug, whatever their state. */
  signUpRowsOfSlug(slug: string): Promise<number>;
  failAtStatement(statementIndex: number, kind: FailureKind): Promise<void>;
  dropNextReply(): Promise<void>;
  batchesSent(): Promise<number>;
}

export type MakeWorld = () => Promise<ProvisioningContractWorld>;

export interface ContractCheck {
  readonly name: string;
  readonly run: (makeWorld: MakeWorld) => Promise<void>;
}

const MS_PER_HOUR = 3_600_000;
const HOURS_A_ROW_LIVES = 24;
const DAYS_A_CONSUMED_ROW_IS_KEPT = 7;
const EMAIL = "owner@acme.example.test";
const PASSWORD_HASH = "$argon2id$sentinel-hash-never-to-be-returned";
const RUN_TAG = randomBytes(3).toString("hex");

let sequence = 0;

function signUpOf(slug: string, overrides: Partial<NewSignUp> = {}): NewSignUp {
  sequence += 1;
  const tag = String(sequence).padStart(7, "0");
  return {
    id: `signUp${RUN_TAG}${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: `token-hash-sentinel-${RUN_TAG}-${tag}`,
    slug,
    displayName: `Display ${slug}`,
    email: EMAIL,
    emailNormalForm: EMAIL,
    passwordHash: PASSWORD_HASH,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    consentVersion: "1.0",
    ...overrides,
  };
}

async function held(
  world: ProvisioningContractWorld,
  slug: string,
): Promise<NewSignUp> {
  const signUp = signUpOf(slug);
  expect(await world.signUps.holdName(signUp)).toBe("held");
  return signUp;
}

const TABLES_OF_THE_BATCH: readonly string[] = PROVISIONING_STEPS.flatMap(
  ({ table }) => (table === undefined ? [] : [table]),
);

async function rowsOfEach(
  world: ProvisioningContractWorld,
  organizationIds: readonly number[],
): Promise<string> {
  const rows = await Promise.all(organizationIds.map((id) => world.rowsOf(id)));
  return JSON.stringify(organizationIds.map((id, index) => [id, rows[index]]));
}

async function ownerViewsOf(
  world: ProvisioningContractWorld,
  signUps: readonly NewSignUp[],
): Promise<string> {
  const views = await Promise.all(
    signUps.map(({ tokenHash }) => world.signUpOf(tokenHash)),
  );
  return JSON.stringify(views);
}

function only<Item>(items: readonly Item[]): Item {
  expect(items).toHaveLength(1);
  return items[0] as Item;
}

/** The values the migrations seeded for the first shop, and the batch writes again for each organization. */
const SEEDED_LITERALS: readonly (readonly [string, Record<string, unknown>])[] =
  [
    ["csp_report_cursor", { singleton: true, last_number: 0 }],
    ["catalogue_availability_head", { singleton: true, revision: 0 }],
    ["kitchen_defaults", { singleton: true, revision: 0, defaults: {} }],
    [
      "translation_versions",
      {
        id: "translationVersion001",
        sequence_number: 1,
        texts: {},
        reviews: {},
        change_count: 0,
        published_by_account_id: null,
      },
    ],
    ["translation_draft", { singleton: true, revision: 0, changes: {} }],
    ["price_book_draft", { singleton: true, revision: 0, changes: [] }],
  ];

const publicSide: readonly ContractCheck[] = [
  {
    name: "a live name is held once: the second hold is refused, another name is held",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      await held(world, slug);

      expect(await world.signUps.isNameHeld(slug)).toBe(true);
      expect(await world.signUps.holdName(signUpOf(slug))).toBe("already-held");
      expect(await world.signUpRowsOfSlug(slug)).toBe(1);
      expect(
        await world.signUps.holdName(signUpOf(world.freshName("other"))),
      ).toBe("held");
      expect(await world.signUps.isNameHeld(world.freshName("unknown"))).toBe(
        false,
      );
    },
  },
  {
    name: "an expired row holds no name, and holding it again deletes that row in the same call",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      await held(world, slug);
      await world.advanceTimeMs(HOURS_A_ROW_LIVES * MS_PER_HOUR + 1);

      expect(await world.signUps.isNameHeld(slug)).toBe(false);
      expect(await world.signUpRowsOfSlug(slug)).toBe(1);
      expect(await world.signUps.holdName(signUpOf(slug))).toBe("held");
      expect(await world.signUpRowsOfSlug(slug)).toBe(1);
    },
  },
  {
    name: "a row is live until the last moment of its day and no longer",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      await held(world, slug);
      await world.advanceTimeMs(HOURS_A_ROW_LIVES * MS_PER_HOUR - 1);

      expect(await world.signUps.isNameHeld(slug)).toBe(true);
      await world.advanceTimeMs(1);
      expect(await world.signUps.isNameHeld(slug)).toBe(false);
    },
  },
  {
    name: "the prune deletes expired rows and consumed rows past their days, and no live or recent one",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const [consumedSlug, youngSlug, freshSlug] = [
        "consumed",
        "young",
        "fresh",
      ].map((base) => world.freshName(base)) as [string, string, string];
      const consumed = await held(world, consumedSlug);
      await world.provisioning.provisionOrganization(consumed.tokenHash);
      await world.advanceTimeMs(1);
      await held(world, youngSlug);
      await world.signUps.pruneExpired();
      expect(await world.signUpRowsOfSlug(youngSlug)).toBe(1);
      expect(await world.signUpRowsOfSlug(consumedSlug)).toBe(1);

      await world.advanceTimeMs(HOURS_A_ROW_LIVES * MS_PER_HOUR);
      await held(world, freshSlug);

      expect(await world.signUps.pruneExpired()).toBeGreaterThanOrEqual(1);
      expect(await world.signUpRowsOfSlug(youngSlug)).toBe(0);
      expect(await world.signUpRowsOfSlug(freshSlug)).toBe(1);
      expect(await world.signUpRowsOfSlug(consumedSlug)).toBe(1);

      await world.advanceTimeMs(DAYS_A_CONSUMED_ROW_IS_KEPT * 24 * MS_PER_HOUR);
      expect(await world.signUps.pruneExpired()).toBeGreaterThanOrEqual(1);
      expect(await world.signUpRowsOfSlug(consumedSlug)).toBe(0);
    },
  },
  {
    name: "a consumed row's name is not held: the directory answers for it",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const signUp = await held(world, slug);
      await world.provisioning.provisionOrganization(signUp.tokenHash);

      expect(await world.signUps.isNameHeld(slug)).toBe(false);
    },
  },
  {
    name: "nothing either store answers holds the e-mail, the password hash or the token hash",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const signUp = await held(world, slug);
      const answers = [
        await world.signUps.holdName(signUpOf(slug)),
        await world.signUps.isNameHeld(slug),
        await world.provisioning.provisionOrganization(signUp.tokenHash),
        await world.provisioning.provisionOrganization(signUp.tokenHash),
        await world.signUps.pruneExpired(),
      ];

      const text = JSON.stringify(answers);
      for (const secret of [EMAIL, PASSWORD_HASH, signUp.tokenHash]) {
        expect(text).not.toContain(secret);
      }
    },
  },
];

const provisioningSide: readonly ContractCheck[] = [
  {
    name: "makes the organization: every table holds its one row under the new id, with the batch's literals",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const signUp = await held(world, slug);

      const outcome = await world.provisioning.provisionOrganization(
        signUp.tokenHash,
      );

      const id = only(await world.organizationIds());
      const rows = await world.rowsOf(id);
      expect(outcome).toEqual({
        kind: "go-to-login",
        host: `${slug}.${world.tenantApex}`,
        locale: "ro",
      });
      for (const table of TABLES_OF_THE_BATCH) {
        expect(rows[table], table).toHaveLength(1);
      }
      const row = (table: string) => only(rows[table] ?? []);
      expect(row("organizations")).toMatchObject({
        id,
        slug,
        kind: "manufacturer",
        status: "active",
        is_fallback_for_unmapped_hosts: false,
      });
      for (const table of TABLES_OF_THE_BATCH.filter(
        (t) => t !== "organizations",
      )) {
        expect(row(table)["organization_id"], table).toBe(id);
      }
      expect(row("organization_domains")).toMatchObject({
        host: `${slug}.${world.tenantApex}`,
        kind: "subdomain",
        is_canonical: true,
      });
      expect(row("organization_domains")["verified_at"]).not.toBeNull();
      expect(row("accounts")).toMatchObject({
        role: "administrator",
        email: EMAIL,
        password_hash: PASSWORD_HASH,
        locale: "ro",
        privacy_notice_version: "1.0",
      });
      expect(row("accounts")["email_verified_at"]).not.toBeNull();
      expect(row("organization_settings")).toMatchObject({
        locales: ["ro", "ru"],
        default_locale: "ro",
        notification_address: EMAIL,
        uses_deployment_notification_address: false,
        uses_deployment_shop_phone: false,
        uses_deployment_origin: false,
      });
      for (const [table, literals] of SEEDED_LITERALS) {
        expect(row(table), table).toMatchObject(literals);
      }
      const version = row("price_book_versions");
      expect(version).toMatchObject({
        sequence_number: 1,
        label: "Versiunea 1",
        note: "",
        change_summary: [],
        change_count: 0,
        published_by_account_id: row("accounts")["id"],
      });
      expect((version["book"] as { version: unknown }).version).toBe(
        version["id"],
      );
      expect(row("price_book_draft")["base_version_id"]).toBe(version["id"]);
    },
  },
  {
    name: "consumes the row and erases what is personal in it",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const signUp = await held(world, world.freshName("acme"));
      expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
        holdsEmail: true,
        holdsPasswordHash: true,
      });

      await world.provisioning.provisionOrganization(signUp.tokenHash);

      expect(await world.signUpOf(signUp.tokenHash)).toEqual({
        isConsumed: true,
        organizationId: only(await world.organizationIds()),
        holdsEmail: false,
        holdsPasswordHash: false,
      });
    },
  },
  {
    name: "the same link twice, one after the other or together, makes one organization and answers the redirect both times",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const signUp = await held(world, world.freshName("acme"));
      const second = await held(world, world.freshName("beta"));

      const [first, again] = await Promise.all([
        world.provisioning.provisionOrganization(signUp.tokenHash),
        world.provisioning.provisionOrganization(signUp.tokenHash),
      ]);
      const replay = await world.provisioning.provisionOrganization(
        signUp.tokenHash,
      );

      expect(await world.organizationIds()).toHaveLength(1);
      expect(first.kind).toBe("go-to-login");
      expect(again).toEqual(first);
      expect(replay).toEqual(first);
      expect(
        await world.provisioning.provisionOrganization(second.tokenHash),
      ).toMatchObject({
        kind: "go-to-login",
      });
      expect(await world.organizationIds()).toHaveLength(2);
    },
  },
  {
    name: "a live link whose slug already exists is told 'taken', consumes nothing and makes nothing",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const planted = await world.plantOrganization(slug);
      const signUp = await held(world, slug);
      const before = await rowsOfEach(world, [planted]);

      const outcome = await world.provisioning.provisionOrganization(
        signUp.tokenHash,
      );

      expect(outcome).toEqual({ kind: "address-taken" });
      expect(await world.organizationIds()).toEqual([planted]);
      expect(await rowsOfEach(world, [planted])).toBe(before);
      expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
        isConsumed: false,
        holdsEmail: true,
        holdsPasswordHash: true,
      });
    },
  },
  {
    name: "a live link whose host is mapped to another organization is told 'taken' too",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const planted = await world.plantOrganization(world.freshName("other"), {
        hostLabel: slug,
      });
      const signUp = await held(world, slug);

      const outcome = await world.provisioning.provisionOrganization(
        signUp.tokenHash,
      );

      expect(outcome).toEqual({ kind: "address-taken" });
      expect(await world.organizationIds()).toEqual([planted]);
      expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
        isConsumed: false,
      });
    },
  },
  {
    name: "an expired link and an unknown one are told the link has expired, and nothing is made",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const signUp = await held(world, world.freshName("acme"));
      await world.advanceTimeMs(HOURS_A_ROW_LIVES * MS_PER_HOUR);

      expect(
        await world.provisioning.provisionOrganization(signUp.tokenHash),
      ).toEqual({
        kind: "link-expired",
      });
      expect(
        await world.provisioning.provisionOrganization(
          `no-such-token-${RUN_TAG}`,
        ),
      ).toEqual({
        kind: "link-expired",
      });
      expect(await world.organizationIds()).toEqual([]);
    },
  },
  {
    name: "a failure at any statement, of any kind, makes nothing, consumes nothing and is told 'try again', never 'taken'",
    run: async (makeWorld) => {
      const kinds: readonly FailureKind[] = [
        "guard-abort",
        "unique-violation",
        "network",
      ];
      const statements = (await makeWorld()).statementsPerBatch;
      for (const kind of kinds) {
        for (let index = 0; index < statements; index += 1) {
          const world = await makeWorld();
          const signUp = await held(world, world.freshName("acme"));
          const planted = await world.plantOrganization(
            world.freshName("other"),
          );
          const before = await rowsOfEach(world, [planted]);
          await world.failAtStatement(index, kind);

          const outcome = await world.provisioning.provisionOrganization(
            signUp.tokenHash,
          );

          const where = `${kind} at statement ${String(index)}`;
          expect(outcome, where).toEqual({ kind: "try-again" });
          expect(await world.organizationIds(), where).toEqual([planted]);
          expect(await rowsOfEach(world, [planted]), where).toBe(before);
          expect(await world.signUpOf(signUp.tokenHash), where).toMatchObject({
            isConsumed: false,
            holdsEmail: true,
            holdsPasswordHash: true,
          });
          expect(
            await world.provisioning.provisionOrganization(signUp.tokenHash),
            where,
          ).toMatchObject({ kind: "go-to-login" });
        }
      }
    },
  },
  {
    name: "a commit whose reply is lost is told success, never 'taken'",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const signUp = await held(world, slug);
      await world.dropNextReply();

      const outcome = await world.provisioning.provisionOrganization(
        signUp.tokenHash,
      );

      expect(outcome).toEqual({
        kind: "go-to-login",
        host: `${slug}.${world.tenantApex}`,
        locale: "ro",
      });
      expect(await world.organizationIds()).toHaveLength(1);
    },
  },
  {
    name: "the batch is sent at most once for each call, whatever went wrong",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const signUp = await held(world, world.freshName("acme"));
      await world.failAtStatement(3, "network");
      await world.dropNextReply();

      const countBefore = await world.batchesSent();
      await world.provisioning.provisionOrganization(signUp.tokenHash);
      expect((await world.batchesSent()) - countBefore).toBe(1);
      await world.provisioning.provisionOrganization(signUp.tokenHash);
      expect((await world.batchesSent()) - countBefore).toBe(2);
    },
  },
  {
    name: "provisioning one organization leaves every other organization's rows and every other sign-up equal, for generated organizations and sign-ups",
    run: async (makeWorld) => {
      const statements = (await makeWorld()).statementsPerBatch;
      const slug = fc.stringMatching(/^[a-z][a-z0-9]{3,10}$/);
      const scenario = fc.record({
        slugs: fc.uniqueArray(slug, { minLength: 2, maxLength: 7 }),
        locales: fc.subarray(["ro", "ru", "en"], { minLength: 1 }),
        failure: fc.option(
          fc.record({
            index: fc.nat({ max: statements - 1 }),
            kind: fc.constantFrom<FailureKind>(
              "guard-abort",
              "unique-violation",
              "network",
            ),
          }),
          { nil: undefined },
        ),
      });

      await fc.assert(
        fc.asyncProperty(scenario, async ({ slugs, locales, failure }) => {
          const world = await makeWorld();
          const [first = "", ...rest] = slugs.map((generated) =>
            world.freshName(generated),
          );
          const plantedCount = Math.ceil(rest.length / 2);
          const others = await Promise.all(
            rest
              .slice(0, plantedCount)
              .map((other) => world.plantOrganization(other)),
          );
          const pending: NewSignUp[] = [];
          for (const other of rest.slice(plantedCount))
            pending.push(await held(world, other));
          const signUp = signUpOf(first, {
            locales,
            defaultLocale: locales[0] ?? "ro",
          });
          await world.signUps.holdName(signUp);
          const rowsBefore = await rowsOfEach(world, others);
          const pendingBefore = await ownerViewsOf(world, pending);
          if (failure !== undefined)
            await world.failAtStatement(failure.index, failure.kind);

          await world.provisioning.provisionOrganization(signUp.tokenHash);

          expect(await rowsOfEach(world, others)).toBe(rowsBefore);
          expect(await ownerViewsOf(world, pending)).toBe(pendingBefore);
          const made = (await world.organizationIds()).filter(
            (id) => !others.includes(id),
          );
          const view = await world.signUpOf(signUp.tokenHash);
          if (failure === undefined) {
            expect(made).toHaveLength(1);
            expect(view).toMatchObject({
              isConsumed: true,
              organizationId: made[0],
            });
          } else {
            expect(made).toHaveLength(0);
            expect(view).toMatchObject({ isConsumed: false });
          }
        }),
        { numRuns: 40, seed: 20_261_223 },
      );
    },
  },
];

/** Every check of the contract, public side first. */
export const PROVISIONING_CONTRACT: readonly ContractCheck[] = [
  ...publicSide,
  ...provisioningSide,
];
