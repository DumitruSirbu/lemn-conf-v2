import { createHash, randomBytes } from "node:crypto";
import { inspect } from "node:util";

import fc from "fast-check";
import { expect } from "vitest";

import { PROVISIONING_STEPS } from "../../src/provisioning-batch.js";
import { SignUpStoreError } from "../../src/provisioning-sign-up-store.js";
import type {
  NewSignUp,
  PublicSignUpStore,
} from "../../src/provisioning-sign-up-store.js";
import type {
  ProvisioningRequest,
  ProvisioningStore,
} from "../../src/provisioning-store.js";

/**
 * One contract for the sign-up store (the public side) and the provisioning store, which any implementation is run
 * through: the in-memory fakes now, a Neon implementation when one exists. An implementation hands the suite a
 * `ProvisioningContractWorld`: the two stores over one database, and the few controls and owner's views a test needs
 * that the stores themselves must not offer (rows read back, a failure at one statement, a dropped reply).
 *
 * Every control and view is asynchronous, because a database can answer only with promises. A world may share its
 * database with other worlds and with rows it did not make: it speaks only of the organizations and sign-ups that it
 * planted or that its stores made, and it hands out the names a check uses (`freshName`), so two runs never collide.
 *
 * What a world on a SHARED real database must do, and what the checks therefore never rest on:
 * - Every name, id and token hash a check uses carries a tag of the run (`freshName` from the world; the contract's own
 *   ids and token hashes carry one), so two runs, and a run that was cut short, do not meet.
 * - A world speaks only of its own rows: `organizationIds`, `signUpRowsOfSlug`, `batchesSent` and `advanceTimeMs` are
 *   counted and moved over what the world made, never over the table. No check asserts a count that another run's rows
 *   could change; `pruneExpired` is global by design, so its answer is only required to be a count, and what it did is
 *   read from the world's own rows.
 * - No check rests on an exact instant: a real `now()` moves between a hold and the next read, by tens of milliseconds.
 *   The checks that need one (a row at the very moment its day ends) say so and are skipped, not passed, for a world
 *   that declares `clockDrifts` (`ContractCheckSkipped`); the rest keep a margin of a minute or more.
 * - A world has a clean-up of its own rows (`cleanUp`), run after every check even when the check fails.
 *
 * What only a real database can show is said where it arises (the submits "together"), and is not pretended here.
 */

export type FailureKind = "guard-abort" | "unique-violation" | "network";

/** A sign-up row as its owner sees it: whether it still holds an address, never the address itself. */
export interface SignUpOwnerView {
  readonly isConsumed: boolean;
  readonly organizationId: number | null;
  readonly holdsEmail: boolean;
}

export type OrganizationRows = Readonly<
  Record<string, readonly Readonly<Record<string, unknown>>[]>
>;

export interface ProvisioningContractWorld {
  readonly signUps: PublicSignUpStore;
  readonly provisioning: ProvisioningStore;
  readonly tenantApex: string;
  /** The platform's own sign-up host, which the provisioning store was told: `<a slug no rule reserves>.<tenantApex>`. */
  readonly platformSignUpHost: string;
  /** How many statements one provisioning batch sends, the guard and the consume included. */
  readonly statementsPerBatch: number;
  /** A name no other check or run has used, made from `base` and a tag of the run: a valid slug. */
  freshName(base: string): string;
  /**
   * Makes every sign-up row this world made older by this long: the statements read the database's own clock, so a
   * time is moved, not set.
   */
  advanceTimeMs(milliseconds: number): Promise<void>;
  /** Declared by a world whose database clock keeps running between calls: checks that rest on an exact instant are skipped. */
  readonly clockDrifts?: true;
  /** Removes the rows this world made or planted, in this table and every other. Run after each check. */
  cleanUp?(): Promise<void>;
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
  /**
   * Arranges that, once, between the directory read and the sign-up row read of the next settlement, another call
   * provisions the link. Declared only by a world that can put a commit between a store's two reads; the check that
   * needs it is skipped on any other.
   */
  commitBetweenSettlementReads?(tokenHash: string): Promise<void>;
  batchesSent(): Promise<number>;
}

/**
 * What the public side's checks use of a world: the sign-up store, the consumption of a row (the provisioning store's
 * one call they make), the clock, the names and the owner's counts. A world on a real database that has no provisioning
 * store of its own offers this much and no more.
 */
export type PublicSideWorld = Pick<
  ProvisioningContractWorld,
  | "signUps"
  | "freshName"
  | "advanceTimeMs"
  | "clockDrifts"
  | "cleanUp"
  | "signUpOf"
  | "signUpRowsOfSlug"
> & {
  readonly provisioning: Pick<ProvisioningStore, "provisionOrganization">;
};

export type MakeWorld<World = ProvisioningContractWorld> = () => Promise<World>;

export interface ContractCheck<World = ProvisioningContractWorld> {
  readonly name: string;
  readonly run: (makeWorld: MakeWorld<World>) => Promise<void>;
}

const MS_PER_HOUR = 3_600_000;
const MS_PER_MINUTE = 60_000;
const HOURS_A_ROW_LIVES = 24;
/** Names raced at once: enough that a store that serialises only by luck is likely to be caught. */
const RACING_NAME_COUNT = 5;
const DAYS_A_CONSUMED_ROW_IS_KEPT = 7;
const EMAIL = "owner@acme.example.test";
/** In the form `accounts_password_hash_is_phc` accepts: a salt and a hash of at least 16 characters each. */
export const PASSWORD_HASH =
  "$argon2id$v=19$m=1,t=1,p=1$c2VudGluZWxzYWx0bmV2ZXJyZXR1cm5lZA$c2VudGluZWxoYXNobmV2ZXJyZXR1cm5lZA";
/** A second, different hash: what a second submit of one link carries. */
export const OTHER_PASSWORD_HASH =
  "$argon2id$v=19$m=1,t=1,p=1$b3RoZXJzYWx0b3RoZXJzYWx0$b3RoZXJoYXNob3RoZXJoYXNob3RoZXI";

/** The version of the terms the contract's accounts are expected to carry: in the form `accounts` accepts. */
export const CONSENT_VERSION = "2026.1";
/** A second, different version: what a second submit of one link carries. */
export const OTHER_CONSENT_VERSION = "2026.2";

/** What one confirmation hands to provisioning. The hash and version are the ones the contract's accounts get. */
export function provisioningRequestOf(
  tokenHash: string,
  passwordHash: string = PASSWORD_HASH,
  consentVersion: string = CONSENT_VERSION,
): ProvisioningRequest {
  return { tokenHash, passwordHash, consentVersion };
}
const RUN_TAG = randomBytes(3).toString("hex");

let sequence = 0;

/** A token hash as the table keeps it: SHA-256, 64 lower-case hexadecimal characters. */
function tokenHashOf(seed: string): string {
  return createHash("sha256").update(seed).digest("hex");
}

function signUpOf(slug: string, overrides: Partial<NewSignUp> = {}): NewSignUp {
  sequence += 1;
  const tag = String(sequence).padStart(7, "0");
  return {
    id: `signUp${RUN_TAG}${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: tokenHashOf(`sentinel-${RUN_TAG}-${tag}`),
    slug,
    displayName: `Display ${slug}`,
    email: EMAIL,
    emailNormalForm: EMAIL,
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    ...overrides,
  };
}

function freshNames(world: PublicSideWorld, base: string): string[] {
  return Array.from({ length: RACING_NAME_COUNT }, () => world.freshName(base));
}

/**
 * Sends two holds of each name at once and waits for every one to settle before the caller asserts, so a hold that fails
 * cannot leave another in flight past the world's clean-up. A rejection is reported as the outcome "rejected".
 */
async function holdEachNameTwiceTogether(
  world: PublicSideWorld,
  slugs: readonly string[],
): Promise<readonly (readonly string[])[]> {
  const settled = await Promise.all(
    slugs.map((slug) =>
      Promise.allSettled([
        world.signUps.holdName(signUpOf(slug)),
        world.signUps.holdName(signUpOf(slug)),
      ]),
    ),
  );
  return settled.map((pair) =>
    pair.map((result) =>
      result.status === "fulfilled" ? result.value : "rejected",
    ),
  );
}

async function held(
  world: PublicSideWorld,
  slug: string,
  overrides: Partial<NewSignUp> = {},
): Promise<NewSignUp> {
  const signUp = signUpOf(slug, overrides);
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

/** What `pruneExpired` answers on a shared database is a count and no more: other runs' rows are in it. */
function expectACount(removed: number): void {
  expect(Number.isInteger(removed) && removed >= 0).toBe(true);
}

/** A check that cannot be made on this world, reported as skipped and never as passed. */
export class ContractCheckSkipped extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "ContractCheckSkipped";
  }
}

function requireAnExactClock(world: PublicSideWorld): void {
  if (world.clockDrifts === true) {
    throw new ContractCheckSkipped(
      "the database's clock runs on between calls, so no check can rest on an exact instant",
    );
  }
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

/**
 * Rows each of which breaks a check of the table the batch copies it into (`sign-up-row-rules.ts` states them, and a
 * test reads them from the migrations). A store must refuse them at the hold: held, they could never become an
 * organization. The slug is overridden only where the slug is the fault.
 */
const ROWS_THE_TABLE_REFUSES: readonly (readonly [
  string,
  Partial<NewSignUp>,
])[] = [
  ["a slug in capitals", { slug: `Acme${RUN_TAG}` }],
  ["a slug of 64 characters", { slug: "a".repeat(64) }],
  ["an empty display name", { displayName: "" }],
  ["a display name of 121 characters", { displayName: "x".repeat(121) }],
  ["an address of two characters", { email: "a@", emailNormalForm: "a@" }],
  [
    "an address of 255 characters",
    { email: "a".repeat(255), emailNormalForm: "a".repeat(255) },
  ],
  ["a default language in capitals", { defaultLocale: "RO", locales: ["RO"] }],
  ["a default language not offered", { locales: ["ru"], defaultLocale: "ro" }],
  ["no language at all", { locales: [] }],
  [
    "nine languages",
    {
      locales: ["aa", "ab", "ac", "ad", "ae", "af", "ag", "ah", "ai"],
      defaultLocale: "aa",
    },
  ],
];

/** Versions of the terms `accounts_privacy_notice_version_shape` refuses, before any statement is sent. */
const CONSENT_VERSIONS_REFUSED: readonly (readonly [string, string])[] = [
  ["an empty version", ""],
  ["a version with a space", "version 1"],
  ["a version in capitals", "V1"],
  ["a version of 33 characters", "a".repeat(33)],
  ["a version with an underscore", "v_1"],
  ["a version with a trailing newline", "2026.1\n"],
];

/** Hashes provisioning refuses before a statement is sent: not argon2id PHC (another scheme the table accepts too). */
const PASSWORD_HASHES_REFUSED: readonly (readonly [string, string])[] = [
  ["a hash that is not in the PHC form", "hash-not-in-phc-form"],
  [
    "a hash with a short salt",
    "$argon2id$v=19$m=1,t=1,p=1$c2FsdA$c2VudGluZWxoYXNobmV2ZXJyZXR1cm5lZA",
  ],
  ["a NUL in the parameters", PASSWORD_HASH.replace("m=1", "m=1\u0000")],
  ["half a surrogate pair in the hash", `${PASSWORD_HASH}\ud800`],
  ["a trailing newline", `${PASSWORD_HASH}\n`],
  [
    "a bcrypt-shaped hash",
    "$2b$12$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234",
  ],
  [
    "a scrypt-shaped hash",
    "$scrypt$ln=16,r=8,p=1$c2VudGluZWxzYWx0bmV2ZXJyZXR1cm5lZA$c2VudGluZWxoYXNobmV2ZXJyZXR1cm5lZA",
  ],
];

/** Rows the process refuses before a statement is sent: a token hash, a slug or a language list the rules do not allow. */
const ROWS_THE_PROCESS_REFUSES: readonly (readonly [
  string,
  Partial<NewSignUp>,
])[] = [
  ["a token hash of 63 characters", { tokenHash: "a".repeat(63) }],
  ["a token hash in capitals", { tokenHash: "A".repeat(64) }],
  ["a token hash that is not hexadecimal", { tokenHash: "g".repeat(64) }],
  ["a language listed twice", { locales: ["ro", "ru", "ro"] }],
  [
    "a NUL in the address",
    { email: "ow\u0000ner@acme.test", emailNormalForm: "owner@acme.test" },
  ],
  ["a reserved slug", { slug: "admin" }],
  ["a slug of two characters", { slug: "ab" }],
  [
    "a slug with two hyphens at its third and fourth places",
    { slug: "ab--cd" },
  ],
];

async function holdFailureOf(
  world: PublicSideWorld,
  row: NewSignUp,
): Promise<unknown> {
  try {
    await world.signUps.holdName(row);
  } catch (failure) {
    return failure;
  }
  return undefined;
}

const publicSide: readonly ContractCheck<PublicSideWorld>[] = [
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
      await world.advanceTimeMs(
        HOURS_A_ROW_LIVES * MS_PER_HOUR + MS_PER_MINUTE,
      );

      expect(await world.signUps.isNameHeld(slug)).toBe(false);
      expect(await world.signUpRowsOfSlug(slug)).toBe(1);
      expect(await world.signUps.holdName(signUpOf(slug))).toBe("held");
      expect(await world.signUpRowsOfSlug(slug)).toBe(1);
    },
  },
  {
    name: "a row is live a minute before its day ends and holds no name a minute after",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      await held(world, slug);
      await world.advanceTimeMs(
        HOURS_A_ROW_LIVES * MS_PER_HOUR - MS_PER_MINUTE,
      );

      expect(await world.signUps.isNameHeld(slug)).toBe(true);
      expect(await world.signUps.holdName(signUpOf(slug))).toBe("already-held");
      await world.advanceTimeMs(2 * MS_PER_MINUTE);
      expect(await world.signUps.isNameHeld(slug)).toBe(false);
    },
  },
  {
    name: "a row is live until the last moment of its day and no longer (an exact clock)",
    run: async (makeWorld) => {
      const world = await makeWorld();
      requireAnExactClock(world);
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
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(consumed.tokenHash),
      );
      await world.advanceTimeMs(MS_PER_HOUR);
      await held(world, youngSlug);
      expectACount(await world.signUps.pruneExpired());
      expect(await world.signUpRowsOfSlug(youngSlug)).toBe(1);
      expect(await world.signUpRowsOfSlug(consumedSlug)).toBe(1);

      await world.advanceTimeMs(
        HOURS_A_ROW_LIVES * MS_PER_HOUR + MS_PER_MINUTE,
      );
      await held(world, freshSlug);

      expectACount(await world.signUps.pruneExpired());
      expect(await world.signUpRowsOfSlug(youngSlug)).toBe(0);
      expect(await world.signUpRowsOfSlug(freshSlug)).toBe(1);
      expect(await world.signUpRowsOfSlug(consumedSlug)).toBe(1);

      const hoursOld = 1 + HOURS_A_ROW_LIVES;
      await world.advanceTimeMs(
        (DAYS_A_CONSUMED_ROW_IS_KEPT * 24 - 1 - hoursOld) * MS_PER_HOUR,
      );
      expectACount(await world.signUps.pruneExpired());
      expect(await world.signUpRowsOfSlug(consumedSlug)).toBe(1);

      await world.advanceTimeMs(2 * MS_PER_HOUR);
      expectACount(await world.signUps.pruneExpired());
      expect(await world.signUpRowsOfSlug(consumedSlug)).toBe(0);
    },
  },
  {
    name: "a consumed row's name is not held: the directory answers for it",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const signUp = await held(world, slug);
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );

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
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(signUp.tokenHash),
        ),
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(signUp.tokenHash),
        ),
        await world.signUps.pruneExpired(),
      ];

      const text = JSON.stringify(answers);
      for (const secret of [EMAIL, PASSWORD_HASH, signUp.tokenHash]) {
        expect(text).not.toContain(secret);
      }
    },
  },
  {
    name: "a row the table's checks refuse is refused by the hold with an error that names the operation and no value, and nothing is stored",
    run: async (makeWorld) => {
      for (const [label, overrides] of ROWS_THE_TABLE_REFUSES) {
        const world = await makeWorld();
        const row = signUpOf(world.freshName("refused"), overrides);

        const failure = await holdFailureOf(world, row);

        expect(failure, label).toBeInstanceOf(SignUpStoreError);
        const message = failure instanceof Error ? failure.message : "";
        for (const value of [
          row.slug,
          row.displayName,
          row.email,
          row.tokenHash,
        ]) {
          if (value.length >= 4) expect(message, label).not.toContain(value);
        }
        expect(await world.signUpRowsOfSlug(row.slug), label).toBe(0);
        expect(await world.signUps.isNameHeld(row.slug), label).toBe(false);
      }
    },
  },
  {
    name: "a row the process's rules refuse is refused by the hold the same way, and nothing is stored",
    run: async (makeWorld) => {
      for (const [label, overrides] of ROWS_THE_PROCESS_REFUSES) {
        const world = await makeWorld();
        const row = signUpOf(world.freshName("refused"), overrides);

        const failure = await holdFailureOf(world, row);

        expect(failure, label).toBeInstanceOf(SignUpStoreError);
        expect(await world.signUpRowsOfSlug(row.slug), label).toBe(0);
        expect(await world.signUps.isNameHeld(row.slug), label).toBe(false);
      }
    },
  },
  {
    name: "a held name is answered 'already held' to a row the table's checks would refuse, as the insert is never reached",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("held");
      await held(world, slug);
      const refusedByTheTable = signUpOf(slug, { displayName: "" });

      expect(await world.signUps.holdName(refusedByTheTable)).toBe(
        "already-held",
      );
      expect(await world.signUpRowsOfSlug(slug)).toBe(1);
    },
  },
  {
    name: "a token hash is one row's: a second row with it is refused, whatever its name",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const first = await held(world, world.freshName("hash"));
      const second = signUpOf(world.freshName("hashed"), {
        tokenHash: first.tokenHash,
      });

      expect(await holdFailureOf(world, second)).toBeInstanceOf(
        SignUpStoreError,
      );
      expect(await world.signUpRowsOfSlug(second.slug)).toBe(0);
    },
  },
  {
    name: "a hold that is refused leaves the expired row its delete would have removed, as the one batch rolls back",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("atomic");
      const old = await held(world, slug);
      const other = await held(world, world.freshName("elsewhere"));
      await world.advanceTimeMs(
        HOURS_A_ROW_LIVES * MS_PER_HOUR + MS_PER_MINUTE,
      );
      const clash = signUpOf(slug, { id: other.id });

      expect(await holdFailureOf(world, clash)).toBeInstanceOf(
        SignUpStoreError,
      );

      expect(await world.signUpRowsOfSlug(slug)).toBe(1);
      expect(await world.signUpOf(old.tokenHash)).toBeDefined();
    },
  },
  {
    name: "two holds of one name sent together: exactly one is held, the other finds the name taken, and one row is stored",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slugs = freshNames(world, "race");

      const outcomes = await holdEachNameTwiceTogether(world, slugs);

      for (const [index, pair] of outcomes.entries()) {
        expect([...pair].sort(), slugs[index]).toEqual([
          "already-held",
          "held",
        ]);
        expect(
          await world.signUpRowsOfSlug(slugs[index] ?? ""),
          slugs[index],
        ).toBe(1);
      }
    },
  },
  {
    name: "two holds sent together of a name whose row has expired: exactly one takes it over, the other finds the name taken, and one row is stored",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slugs = freshNames(world, "takeover");
      for (const slug of slugs) await held(world, slug);
      await world.advanceTimeMs(
        HOURS_A_ROW_LIVES * MS_PER_HOUR + MS_PER_MINUTE,
      );

      const outcomes = await holdEachNameTwiceTogether(world, slugs);

      for (const [index, pair] of outcomes.entries()) {
        expect([...pair].sort(), slugs[index]).toEqual([
          "already-held",
          "held",
        ]);
        expect(
          await world.signUpRowsOfSlug(slugs[index] ?? ""),
          slugs[index],
        ).toBe(1);
      }
    },
  },
  {
    name: "the prune keeps an unconsumed row a minute before its day ends and deletes it a minute after",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("expiring");
      await held(world, slug);
      await world.advanceTimeMs(
        HOURS_A_ROW_LIVES * MS_PER_HOUR - MS_PER_MINUTE,
      );

      expectACount(await world.signUps.pruneExpired());
      expect(await world.signUpRowsOfSlug(slug)).toBe(1);
      await world.advanceTimeMs(2 * MS_PER_MINUTE);
      expectACount(await world.signUps.pruneExpired());
      expect(await world.signUpRowsOfSlug(slug)).toBe(0);
    },
  },
  {
    name: "the prune keeps a consumed row a minute before its seven days end and deletes it a minute after",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("consumed");
      const signUp = await held(world, slug);
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );
      await world.advanceTimeMs(
        DAYS_A_CONSUMED_ROW_IS_KEPT * 24 * MS_PER_HOUR - MS_PER_MINUTE,
      );

      expectACount(await world.signUps.pruneExpired());
      expect(await world.signUpRowsOfSlug(slug)).toBe(1);
      await world.advanceTimeMs(2 * MS_PER_MINUTE);
      expectACount(await world.signUps.pruneExpired());
      expect(await world.signUpRowsOfSlug(slug)).toBe(0);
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
        provisioningRequestOf(signUp.tokenHash),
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
        privacy_notice_version: CONSENT_VERSION,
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
    name: "consumes the row and erases the address in it",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const signUp = await held(world, world.freshName("acme"));
      expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
        holdsEmail: true,
      });

      await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );

      expect(await world.signUpOf(signUp.tokenHash)).toEqual({
        isConsumed: true,
        organizationId: only(await world.organizationIds()),
        holdsEmail: false,
      });
    },
  },
  {
    name: "a password hash that is not an argon2id PHC string rejects the call before any statement is sent, names no value, and leaves the link live",
    run: async (makeWorld) => {
      for (const [label, passwordHash] of PASSWORD_HASHES_REFUSED) {
        const world = await makeWorld();
        const signUp = await held(world, world.freshName("acme"));
        const batchesBefore = await world.batchesSent();

        const failure = await world.provisioning
          .provisionOrganization(
            provisioningRequestOf(signUp.tokenHash, passwordHash),
          )
          .then(
            () => undefined,
            (error: unknown) => error,
          );

        expect(failure, label).toBeInstanceOf(Error);
        expect(inspect(failure, { depth: 5 }), label).not.toContain(
          passwordHash,
        );
        expect(await world.batchesSent(), label).toBe(batchesBefore);
        expect(await world.organizationIds(), label).toEqual([]);
        expect(await world.signUpOf(signUp.tokenHash), label).toMatchObject({
          isConsumed: false,
          holdsEmail: true,
        });
      }
    },
  },
  {
    name: "a consent version that accounts would refuse rejects the call before any statement is sent, names no value, and leaves the link live",
    run: async (makeWorld) => {
      for (const [label, consentVersion] of CONSENT_VERSIONS_REFUSED) {
        const world = await makeWorld();
        const signUp = await held(world, world.freshName("acme"));
        const batchesBefore = await world.batchesSent();

        const failure = await world.provisioning
          .provisionOrganization(
            provisioningRequestOf(
              signUp.tokenHash,
              PASSWORD_HASH,
              consentVersion,
            ),
          )
          .then(
            () => undefined,
            (error: unknown) => error,
          );

        expect(failure, label).toBeInstanceOf(Error);
        if (consentVersion.length >= 4) {
          expect(inspect(failure, { depth: 5 }), label).not.toContain(
            consentVersion,
          );
        }
        expect(await world.batchesSent(), label).toBe(batchesBefore);
        expect(await world.organizationIds(), label).toEqual([]);
        expect(await world.signUpOf(signUp.tokenHash), label).toMatchObject({
          isConsumed: false,
          holdsEmail: true,
        });
      }
    },
  },
  {
    name: "reading a live link whose address is free answers ready with its address, name and host, sends no batch and changes nothing",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const signUp = await held(world, slug);
      const batchesBefore = await world.batchesSent();
      const viewBefore = await ownerViewsOf(world, [signUp]);

      const reading = await world.provisioning.readLink(signUp.tokenHash);

      expect(reading).toEqual({
        kind: "ready",
        email: EMAIL,
        displayName: `Display ${slug}`,
        host: `${slug}.${world.tenantApex}`,
      });
      expect(await world.batchesSent()).toBe(batchesBefore);
      expect(await world.organizationIds()).toEqual([]);
      expect(await ownerViewsOf(world, [signUp])).toBe(viewBefore);
    },
  },
  {
    name: "reading any other state of a link answers exactly what provisioning it would answer, never try-again, and changes nothing",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const expired = await held(world, world.freshName("late"));
      await world.advanceTimeMs(
        HOURS_A_ROW_LIVES * MS_PER_HOUR + MS_PER_MINUTE,
      );
      const takenSlug = world.freshName("taken");
      const planted = await world.plantOrganization(takenSlug);
      const mappedSlug = world.freshName("mapped");
      await world.plantOrganization(world.freshName("other"), {
        hostLabel: mappedSlug,
      });
      const { platformSignUpHost } = world;
      const platformSlug = platformSignUpHost.slice(
        0,
        -`.${world.tenantApex}`.length,
      );
      const consumed = await held(world, world.freshName("done"));
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(consumed.tokenHash),
      );
      const links = {
        "a consumed link": consumed,
        "a live link whose name exists": await held(world, takenSlug),
        "a live link whose host is mapped to another organization": await held(
          world,
          mappedSlug,
        ),
        "a live link on the platform's own sign-up host": await held(
          world,
          platformSlug,
        ),
        "an expired link": expired,
      };
      const tokens: [string, string][] = [
        ...Object.entries(links).map(
          ([state, { tokenHash }]): [string, string] => [state, tokenHash],
        ),
        ["an unknown link", tokenHashOf(`no-such-token-${RUN_TAG}`)],
      ];
      const batchesBefore = await world.batchesSent();
      const organizationsBefore = await world.organizationIds();
      const rowsBefore = await rowsOfEach(world, organizationsBefore);
      const readings = new Map<string, unknown>();

      for (const [state, tokenHash] of tokens) {
        const reading = await world.provisioning.readLink(tokenHash);
        expect(reading.kind, state).not.toBe("try-again");
        expect(reading.kind, state).not.toBe("ready");
        readings.set(state, reading);
      }

      expect(await world.batchesSent()).toBe(batchesBefore);
      expect(await world.organizationIds()).toEqual(organizationsBefore);
      expect(await rowsOfEach(world, organizationsBefore)).toBe(rowsBefore);
      expect(organizationsBefore).toContain(planted);
      // The platform-host link is read against the answer itself: provisioning it is another check's subject.
      const PLATFORM_HOST_LINK =
        "a live link on the platform's own sign-up host";
      expect(readings.get(PLATFORM_HOST_LINK)).toEqual({
        kind: "address-taken",
      });
      for (const [state, tokenHash] of tokens) {
        if (state === PLATFORM_HOST_LINK) continue;
        const outcome = await world.provisioning.provisionOrganization(
          provisioningRequestOf(tokenHash),
        );
        expect(readings.get(state), state).toEqual(outcome);
      }
      expect(readings.get("a consumed link")).toMatchObject({
        kind: "go-to-login",
      });
    },
  },
  {
    name: "a link read as ready, then committed by another call, is answered go-to-login by provisioning and by a second read",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const signUp = await held(world, slug);
      expect((await world.provisioning.readLink(signUp.tokenHash)).kind).toBe(
        "ready",
      );

      await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash, OTHER_PASSWORD_HASH),
      );
      const answered = await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );
      const reread = await world.provisioning.readLink(signUp.tokenHash);

      expect(answered).toEqual({
        kind: "go-to-login",
        host: `${slug}.${world.tenantApex}`,
        locale: "ro",
      });
      expect(reread).toEqual(answered);
      expect(await world.organizationIds()).toHaveLength(1);
    },
  },
  {
    name: "a refused password hash or consent version rejects the call whatever the link's state: unknown, consumed or expired, and nothing changes",
    run: async (makeWorld) => {
      const [hashLabel, passwordHash] = PASSWORD_HASHES_REFUSED[0] ?? ["", ""];
      const [versionLabel, consentVersion] = CONSENT_VERSIONS_REFUSED[1] ?? [
        "",
        "",
      ];
      const refusedRequests = [
        [
          hashLabel,
          passwordHash,
          (tokenHash: string) => provisioningRequestOf(tokenHash, passwordHash),
        ],
        [
          versionLabel,
          consentVersion,
          (tokenHash: string) =>
            provisioningRequestOf(tokenHash, PASSWORD_HASH, consentVersion),
        ],
      ] as const;
      const world = await makeWorld();
      const consumed = await held(world, world.freshName("done"));
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(consumed.tokenHash),
      );
      const expired = await held(world, world.freshName("late"));
      await world.advanceTimeMs(
        HOURS_A_ROW_LIVES * MS_PER_HOUR + MS_PER_MINUTE,
      );
      const links = [
        ["an unknown link", tokenHashOf(`no-such-token-${RUN_TAG}`)],
        ["a consumed link", consumed.tokenHash],
        ["an expired link", expired.tokenHash],
      ] as const;
      const batchesBefore = await world.batchesSent();
      const organizationId = only(await world.organizationIds());
      const rowsBefore = await rowsOfEach(world, [organizationId]);

      for (const [state, tokenHash] of links) {
        for (const [label, secret, requestOf] of refusedRequests) {
          const failure = await world.provisioning
            .provisionOrganization(requestOf(tokenHash))
            .then(
              () => undefined,
              (error: unknown) => error,
            );

          expect(failure, `${state}: ${label}`).toBeInstanceOf(Error);
          expect(inspect(failure, { depth: 5 }), state).not.toContain(secret);
        }
      }

      expect(await world.batchesSent()).toBe(batchesBefore);
      expect(await world.organizationIds()).toEqual([organizationId]);
      expect(await rowsOfEach(world, [organizationId])).toBe(rowsBefore);
      expect(await world.signUpOf(expired.tokenHash)).toMatchObject({
        isConsumed: false,
      });
    },
  },
  {
    name: "a token hash that is not a digest rejects both calls, names no value, and changes nothing",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const batchesBefore = await world.batchesSent();

      for (const malformed of ["not-a-digest", "", "A".repeat(64)]) {
        const failures = await Promise.all(
          [
            world.provisioning.readLink(malformed),
            world.provisioning.provisionOrganization(
              provisioningRequestOf(malformed),
            ),
          ].map((call: Promise<unknown>) =>
            call.then(
              () => undefined,
              (error: unknown) => error,
            ),
          ),
        );

        for (const failure of failures) {
          expect(failure, malformed).toBeInstanceOf(Error);
          if (malformed !== "")
            expect(inspect(failure)).not.toContain(malformed);
        }
      }

      expect(await world.batchesSent()).toBe(batchesBefore);
      expect(await world.organizationIds()).toEqual([]);
    },
  },
  {
    name: "a second submit of a consumed link with another password and another consent version changes nothing, keeps the first of both, and is answered like the first",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("acme");
      const signUp = await held(world, slug);
      const first = await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash, PASSWORD_HASH),
      );
      const id = only(await world.organizationIds());
      const before = await rowsOfEach(world, [id]);

      const second = await world.provisioning.provisionOrganization(
        provisioningRequestOf(
          signUp.tokenHash,
          OTHER_PASSWORD_HASH,
          OTHER_CONSENT_VERSION,
        ),
      );

      expect(first.kind).toBe("go-to-login");
      expect(second).toEqual(first);
      expect(await world.organizationIds()).toEqual([id]);
      expect(await rowsOfEach(world, [id])).toBe(before);
      expect(only((await world.rowsOf(id))["accounts"] ?? [])).toMatchObject({
        password_hash: PASSWORD_HASH,
        privacy_notice_version: CONSENT_VERSION,
      });
    },
  },
  {
    name: "a first attempt that fails stores no password or version, and the retry's are the ones the account gets",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const signUp = await held(world, world.freshName("acme"));
      await world.failAtStatement(3, "network");

      const failed = await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash, PASSWORD_HASH),
      );
      const retried = await world.provisioning.provisionOrganization(
        provisioningRequestOf(
          signUp.tokenHash,
          OTHER_PASSWORD_HASH,
          OTHER_CONSENT_VERSION,
        ),
      );

      expect(failed).toEqual({ kind: "try-again" });
      expect(retried.kind).toBe("go-to-login");
      const id = only(await world.organizationIds());
      expect(only((await world.rowsOf(id))["accounts"] ?? [])).toMatchObject({
        password_hash: OTHER_PASSWORD_HASH,
        privacy_notice_version: OTHER_CONSENT_VERSION,
      });
    },
  },
  {
    name: "the same link twice, one after the other or together, makes one organization and answers the redirect both times",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const signUp = await held(world, world.freshName("acme"));
      const second = await held(world, world.freshName("beta"));

      // Only a real database shows the two calls meeting: the second waits on the guard's lock for the first (probe P6).
      // On the fakes the first call runs to its end before the second begins, so this pair is a plain repeat there and
      // proves no more than the replay below it; the contract does not pretend otherwise.
      const [first, again] = await Promise.all([
        world.provisioning.provisionOrganization(
          provisioningRequestOf(signUp.tokenHash),
        ),
        world.provisioning.provisionOrganization(
          provisioningRequestOf(signUp.tokenHash),
        ),
      ]);
      const replay = await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );

      expect(await world.organizationIds()).toHaveLength(1);
      expect(first.kind).toBe("go-to-login");
      expect(again).toEqual(first);
      expect(replay).toEqual(first);
      expect(
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(second.tokenHash),
        ),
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
        provisioningRequestOf(signUp.tokenHash),
      );

      expect(outcome).toEqual({ kind: "address-taken" });
      expect(await world.organizationIds()).toEqual([planted]);
      expect(await rowsOfEach(world, [planted])).toBe(before);
      expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
        isConsumed: false,
        holdsEmail: true,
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
        provisioningRequestOf(signUp.tokenHash),
      );

      expect(outcome).toEqual({ kind: "address-taken" });
      expect(await world.organizationIds()).toEqual([planted]);
      expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
        isConsumed: false,
      });
    },
  },
  {
    name: "a live link whose host is the platform's own sign-up host is told 'taken', consumes nothing and makes nothing",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const { platformSignUpHost } = world;
      const suffix = `.${world.tenantApex}`;
      expect(platformSignUpHost.endsWith(suffix)).toBe(true);
      const slug = platformSignUpHost.slice(0, -suffix.length);
      const signUp = await held(world, slug);

      const outcome = await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );

      expect(outcome).toEqual({ kind: "address-taken" });
      expect(await world.organizationIds()).toEqual([]);
      expect(await world.signUpOf(signUp.tokenHash)).toMatchObject({
        isConsumed: false,
        holdsEmail: true,
      });
    },
  },
  {
    name: "an expired link and an unknown one are told the link has expired, and nothing is made",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const signUp = await held(world, world.freshName("acme"));
      await world.advanceTimeMs(
        HOURS_A_ROW_LIVES * MS_PER_HOUR + MS_PER_MINUTE,
      );

      expect(
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(signUp.tokenHash),
        ),
      ).toEqual({
        kind: "link-expired",
      });
      expect(
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(tokenHashOf(`no-such-token-${RUN_TAG}`)),
        ),
      ).toEqual({
        kind: "link-expired",
      });
      expect(await world.organizationIds()).toEqual([]);
    },
  },
  {
    name: "a link is expired at the very instant its day ends (an exact clock)",
    run: async (makeWorld) => {
      const world = await makeWorld();
      requireAnExactClock(world);
      const signUp = await held(world, world.freshName("acme"));
      await world.advanceTimeMs(HOURS_A_ROW_LIVES * MS_PER_HOUR);

      expect(
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(signUp.tokenHash),
        ),
      ).toEqual({ kind: "link-expired" });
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
            provisioningRequestOf(signUp.tokenHash),
          );

          const where = `${kind} at statement ${String(index)}`;
          expect(outcome, where).toEqual({ kind: "try-again" });
          expect(await world.organizationIds(), where).toEqual([planted]);
          expect(await rowsOfEach(world, [planted]), where).toBe(before);
          expect(await world.signUpOf(signUp.tokenHash), where).toMatchObject({
            isConsumed: false,
            holdsEmail: true,
          });
          expect(
            await world.provisioning.provisionOrganization(
              provisioningRequestOf(signUp.tokenHash),
            ),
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
        provisioningRequestOf(signUp.tokenHash),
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
    name: "a settlement reads the directory before the sign-up row: a commit between the two reads is told success, never 'taken'",
    run: async (makeWorld) => {
      const world = await makeWorld();
      if (world.commitBetweenSettlementReads === undefined) {
        throw new ContractCheckSkipped(
          "this world cannot put a commit between a settlement's two reads",
        );
      }
      const slug = world.freshName("between");
      const signUp = await held(world, slug);
      await world.failAtStatement(3, "network");
      await world.commitBetweenSettlementReads(signUp.tokenHash);

      const outcome = await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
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
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );
      expect((await world.batchesSent()) - countBefore).toBe(1);
      await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );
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

          await world.provisioning.provisionOrganization(
            provisioningRequestOf(signUp.tokenHash),
          );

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
  {
    name: "the organization's rows and the redirect carry the sign-up's own language, not the platform's first",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("lang");
      const signUp = await held(world, slug, {
        locales: ["ru", "ro"],
        defaultLocale: "ru",
      });

      const outcome = await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );

      expect(outcome).toEqual({
        kind: "go-to-login",
        host: `${slug}.${world.tenantApex}`,
        locale: "ru",
      });
      const rows = await world.rowsOf(only(await world.organizationIds()));
      expect(only(rows["accounts"] ?? [])).toMatchObject({ locale: "ru" });
      expect(only(rows["organization_settings"] ?? [])).toMatchObject({
        default_locale: "ru",
        locales: ["ru", "ro"],
      });
    },
  },
  {
    name: "a link is judged by its own row: another visitor's hold of a name whose organization exists is told 'taken' and consumes nothing",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("twice");
      const first = await held(world, slug);
      expect(
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(first.tokenHash),
        ),
      ).toMatchObject({ kind: "go-to-login" });

      const second = await held(world, slug);
      const outcome = await world.provisioning.provisionOrganization(
        provisioningRequestOf(second.tokenHash),
      );

      expect(outcome).toEqual({ kind: "address-taken" });
      expect(await world.organizationIds()).toHaveLength(1);
      expect(await world.signUpOf(second.tokenHash)).toMatchObject({
        isConsumed: false,
        holdsEmail: true,
      });
    },
  },
  {
    name: "a number drawn for a failed batch is never drawn again",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const planted = await world.plantOrganization(world.freshName("first"));
      const signUp = await held(world, world.freshName("later"));
      await world.failAtStatement(2, "network");
      expect(
        await world.provisioning.provisionOrganization(
          provisioningRequestOf(signUp.tokenHash),
        ),
      ).toEqual({ kind: "try-again" });

      await world.provisioning.provisionOrganization(
        provisioningRequestOf(signUp.tokenHash),
      );

      const made = (await world.organizationIds()).filter(
        (id) => id !== planted,
      );
      // On a shared database other runs draw numbers too, so the gap is at least the one the failed batch took.
      expect(made).toHaveLength(1);
      expect((made[0] ?? 0) - planted).toBeGreaterThanOrEqual(2);
    },
  },
];

/**
 * A check, run with every world it made cleaned up afterwards, whether it passed or not. The clean-up belongs to the
 * world, because only the world knows which rows are its own.
 */
function cleaningUp<World extends PublicSideWorld>(
  check: ContractCheck<World>,
): ContractCheck<World> {
  return {
    name: check.name,
    run: async (makeWorld) => {
      const made: World[] = [];
      try {
        await check.run(async () => {
          const world = await makeWorld();
          made.push(world);
          return world;
        });
      } finally {
        for (const world of made) await world.cleanUp?.();
      }
    },
  };
}

/** The public side's checks alone, for a world that offers `PublicSideWorld` and no more. */
export const PUBLIC_SIDE_CONTRACT: readonly ContractCheck<PublicSideWorld>[] =
  publicSide.map(cleaningUp);

/** Every check of the contract, public side first. */
export const PROVISIONING_CONTRACT: readonly ContractCheck[] = [
  ...publicSide,
  ...provisioningSide,
].map(cleaningUp);
