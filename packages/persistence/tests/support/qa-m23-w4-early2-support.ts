import { expect } from "vitest";

import { FakeProvisioningDatabase } from "../../src/fake-provisioning-database.js";
import type {
  FakeDatabaseState,
  FakeSignUpRow,
} from "../../src/fake-provisioning-database.js";
import { FakeProvisioningSignUpStore } from "../../src/fake-provisioning-sign-up-store.js";
import {
  FAKE_BATCH_STATEMENTS,
  FakeProvisioningStore,
} from "../../src/fake-provisioning-store.js";
import type { FakeProvisioningStoreOptions } from "../../src/fake-provisioning-store.js";
import type {
  HoldNameOutcome,
  NewSignUp,
} from "../../src/provisioning-sign-up-store.js";
import { settledOutcomeOf } from "../../src/provisioning-store.js";
import type {
  ProvisioningOutcome,
  SignUpState,
} from "../../src/provisioning-store.js";
import { adr0201Text } from "./qa-m23-w4-early-support.js";
import type {
  ContractCheck,
  OrganizationRows,
  ProvisioningContractWorld,
  SignUpOwnerView,
} from "./provisioning-contract.js";

/**
 * Support for the adversarial reading of the early W4 stores (ADR 0201 decisions 3, 4 and 6): decision 6's grants read
 * from the decision's text, a world builder that lets a test put its own database, sign-up store or provisioning store
 * in the honest ones' place, the planted faults of this review, and the contract checks they showed to be missing.
 */

// --- Decision 6, as the decision writes it ----------------------------------------------------------------------

export interface PublicGrantsOnSignUps {
  readonly insert: readonly string[];
  readonly select: readonly string[];
  readonly canDelete: boolean;
}

export function publicGrantsOnSignUps(
  adr: string = adr0201Text(),
): PublicGrantsOnSignUps {
  const start = adr.indexOf("**`app_designs` on `organization_signups`:**");
  if (start === -1) throw new Error("decision 6's grants are not in the ADR");
  const section = (adr.slice(start).split("\n## ")[0] ?? "").replace(
    /\s+/g,
    " ",
  );
  const listOf = (privilege: string): string[] => {
    const found = new RegExp(`\`${privilege} \\(([^)]*)\\)`).exec(section);
    if (found?.[1] === undefined)
      throw new Error(`no ${privilege} list in decision 6`);
    return found[1].split(",").map((column) => column.trim());
  };
  return {
    insert: listOf("INSERT"),
    select: listOf("SELECT"),
    canDelete: section.includes("- `DELETE`."),
  };
}

/** Every column of the sign-up table that any statement of this task can name: the insert's, the three it gets by default. */
export const SIGN_UP_COLUMNS = [
  "id",
  "token_hash",
  "slug",
  "display_name",
  "email",
  "email_normal_form",
  "password_hash",
  "locales",
  "default_locale",
  "consent_version",
  "expires_at",
  "consumed_at",
  "organization_id",
  "created_at",
] as const;

export function flatText(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

function withoutLiterals(text: string): string {
  return text.replace(/'(?:[^']|'')*'/g, "''");
}

/** The sign-up columns a statement's text names, outside literals, with the insert's own column list counted apart. */
export function signUpColumnsNamedIn(statementText: string): {
  readonly written: readonly string[];
  readonly read: readonly string[];
} {
  const text = withoutLiterals(flatText(statementText));
  const insertList =
    /insert into organization_signups \(([^)]*)\)/.exec(text)?.[1] ?? "";
  const written = insertList
    .split(",")
    .map((column) => column.trim())
    .filter((column) => column !== "");
  const rest = text.replace(/insert into organization_signups \([^)]*\)/, "");
  const read = [...rest.matchAll(/\b[a-z_]+\b/g)]
    .map((match) => match[0])
    .filter((word) => (SIGN_UP_COLUMNS as readonly string[]).includes(word));
  return { written, read: [...new Set(read)] };
}

/** The set clause's target columns of an `update`. */
export function updatedColumnsOf(statementText: string): string[] {
  const text = withoutLiterals(flatText(statementText));
  const set = /\bset (.*?) where\b/.exec(text)?.[1] ?? "";
  return set
    .split(",")
    .map((assignment) => assignment.split("=")[0]?.trim() ?? "")
    .filter((column) => column !== "");
}

// --- A small three-valued reading of the sign-up row's time predicates -----------------------------------------

export interface TimedRow {
  readonly consumedAt: number | null;
  readonly expiresAt: number | null;
}

type Truth = true | false | null;

const NOW = 1_000_000;

/** Evaluates one conjunct of the time predicates the statements use, in SQL's three-valued logic. */
function conjunctTruth(conjunct: string, row: TimedRow, now: number): Truth {
  switch (conjunct) {
    case "consumed_at is null":
      return row.consumedAt === null;
    case "consumed_at is not null":
      return row.consumedAt !== null;
    case "expires_at > now()":
      return row.expiresAt === null ? null : row.expiresAt > now;
    case "expires_at <= now()":
      return row.expiresAt === null ? null : row.expiresAt <= now;
    default:
      throw new Error(`a conjunct this reading does not know: ${conjunct}`);
  }
}

export function predicateHolds(
  predicate: string,
  row: TimedRow,
  now: number = NOW,
): boolean {
  return predicate
    .split(" and ")
    .every((conjunct) => conjunctTruth(conjunct.trim(), row, now) === true);
}

export const REFERENCE_NOW = NOW;

// --- A world with the parts a test may replace ------------------------------------------------------------------

const TENANT_APEX = "tenants.example.test";
const START_OF_THE_TEST_DAY_MS = Date.UTC(2026, 11, 23);

export interface WorldParts {
  readonly makeDatabase?: (
    readClockMs: () => number,
  ) => FakeProvisioningDatabase;
  readonly makeSignUps?: (
    database: FakeProvisioningDatabase,
  ) => FakeProvisioningSignUpStore;
  readonly makeStore?: (
    database: FakeProvisioningDatabase,
    options: FakeProvisioningStoreOptions,
  ) => FakeProvisioningStore;
}

export interface FakeWorld extends ProvisioningContractWorld {
  readonly database: FakeProvisioningDatabase;
}

/** `fakeProvisioningWorld` with each of its three parts replaceable, and the database handed back. */
export function worldWith(parts: WorldParts = {}): Promise<FakeWorld> {
  let nowMs = START_OF_THE_TEST_DAY_MS;
  let mintedCount = 0;
  let namedCount = 0;
  const database = (
    parts.makeDatabase ?? ((clock) => new FakeProvisioningDatabase(clock))
  )(() => nowMs);
  const mintId = (): string => {
    mintedCount += 1;
    return `mintedId${String(mintedCount).padStart(13, "0")}`;
  };
  const ownerViewOf = (tokenHash: string): SignUpOwnerView | undefined => {
    const row = [...database.committed().signUps.values()].find(
      (candidate) => candidate.tokenHash === tokenHash,
    );
    if (row === undefined) return undefined;
    return {
      isConsumed: row.consumedAtMs !== null,
      organizationId: row.organizationId,
      holdsEmail: row.email !== null || row.emailNormalForm !== null,
      holdsPasswordHash: row.passwordHash !== null,
    };
  };
  const options: FakeProvisioningStoreOptions = {
    tenantApex: TENANT_APEX,
    mintId,
  };

  return Promise.resolve({
    database,
    signUps: (
      parts.makeSignUps ?? ((db) => new FakeProvisioningSignUpStore(db))
    )(database),
    provisioning: (
      parts.makeStore ?? ((db, opts) => new FakeProvisioningStore(db, opts))
    )(database, options),
    tenantApex: TENANT_APEX,
    statementsPerBatch: FAKE_BATCH_STATEMENTS.length,
    freshName: (base) => {
      namedCount += 1;
      return `${base}${String(namedCount)}`;
    },
    advanceTimeMs: (milliseconds) => {
      nowMs += milliseconds;
      return Promise.resolve();
    },
    plantOrganization: (slug, planted) =>
      Promise.resolve(
        database.plantOrganization(slug, TENANT_APEX, planted?.hostLabel),
      ),
    organizationIds: () =>
      Promise.resolve([...database.committed().organizations.keys()]),
    rowsOf: (organizationId): Promise<OrganizationRows> =>
      Promise.resolve(
        structuredClone(
          database.committed().organizations.get(organizationId) ?? {},
        ),
      ),
    signUpOf: (tokenHash) => Promise.resolve(ownerViewOf(tokenHash)),
    signUpRowsOfSlug: (slug) =>
      Promise.resolve(
        [...database.committed().signUps.values()].filter(
          (row) => row.slug === slug,
        ).length,
      ),
    failAtStatement: (statementIndex, kind) => {
      database.failAtStatement(statementIndex, kind);
      return Promise.resolve();
    },
    dropNextReply: () => {
      database.dropNextReply();
      return Promise.resolve();
    },
    batchesSent: () => Promise.resolve(database.batchesSent()),
  });
}

// --- Faults of this review, one defect each -----------------------------------------------------------------------

function accountsOf(
  committed: FakeDatabaseState,
  organizationId: number,
): Record<string, unknown>[] {
  return (committed.organizations.get(organizationId)?.["accounts"] ??
    []) as Record<string, unknown>[];
}

function rowsOfTable(
  committed: FakeDatabaseState,
  organizationId: number,
  table: string,
): Record<string, unknown>[] {
  return (committed.organizations.get(organizationId)?.[table] ?? []) as Record<
    string,
    unknown
  >[];
}

/** The organization and its host are written in capitals. */
export class SlugInCapitalsStore extends FakeProvisioningStore {
  protected override slugOf(row: FakeSignUpRow): string {
    return row.slug.toUpperCase();
  }
}

/** The new organization's language rows always say Romanian, whatever the sign-up chose. */
export class AlwaysRomanianRowsStore extends FakeProvisioningStore {
  protected override afterCommit(
    committed: FakeDatabaseState,
    organizationId: number,
  ): void {
    for (const account of accountsOf(committed, organizationId)) {
      account["locale"] = "ro";
    }
    for (const settings of rowsOfTable(
      committed,
      organizationId,
      "organization_settings",
    )) {
      settings["default_locale"] = "ro";
    }
  }
}

/** The redirect always names Romanian, whatever the sign-up chose. */
export class AlwaysRomanianRedirectStore extends FakeProvisioningStore {
  protected override stateOf(tokenHash: string): SignUpState {
    const state = super.stateOf(tokenHash);
    return state.kind === "consumed"
      ? { ...state, defaultLocale: "ro" }
      : state;
  }
}

/** The organization gets two administrators. */
export class TwoAdministratorsStore extends FakeProvisioningStore {
  protected override afterCommit(
    committed: FakeDatabaseState,
    organizationId: number,
  ): void {
    const accounts = rowsOfTable(committed, organizationId, "accounts");
    const [first] = accounts;
    if (first !== undefined) accounts.push({ ...first, id: "second-admin" });
  }
}

/** The organization starts out using the deployment's inbox, phone and origin. */
export class DeploymentFlagsOnStore extends FakeProvisioningStore {
  protected override afterCommit(
    committed: FakeDatabaseState,
    organizationId: number,
  ): void {
    for (const settings of rowsOfTable(
      committed,
      organizationId,
      "organization_settings",
    )) {
      settings["uses_deployment_notification_address"] = true;
      settings["uses_deployment_shop_phone"] = true;
      settings["uses_deployment_origin"] = true;
    }
  }
}

/** The settlement finds a link's row by its slug, and so can read the row of another link that has the same slug. */
export class SettlesByTheSlugStore extends FakeProvisioningStore {
  protected override stateOf(tokenHash: string): SignUpState {
    const own = [...this.database.committed().signUps.values()].find(
      (row) => row.tokenHash === tokenHash,
    );
    if (own === undefined) return super.stateOf(tokenHash);
    const rows = [...this.database.committed().signUps.values()].filter(
      (row) => row.slug === own.slug,
    );
    const consumed = rows.find((row) => row.consumedAtMs !== null);
    if (consumed === undefined) return super.stateOf(tokenHash);
    return {
      kind: "consumed",
      slug: consumed.slug,
      defaultLocale: consumed.defaultLocale,
    };
  }
}

/** The erase leaves the normal form of the address. */
export class ErasesButTheNormalFormStore extends FakeProvisioningStore {
  protected override consume(row: FakeSignUpRow, organizationId: number): void {
    super.consume(row, organizationId);
    row.emailNormalForm = row.email ?? "kept@example.test";
    row.email = null;
  }
}

/** The sequence takes the next number after the highest organization there is, so a number drawn for a failed batch is drawn again. */
export class ReusingIdsDatabase extends FakeProvisioningDatabase {
  override allocateOrganizationId(): number {
    const ids = [...this.committed().organizations.keys()];
    return Math.max(2, ...ids) + 1;
  }
}

/** A failed batch is sent again once, with the same id. */
export class RetriesOnceStore extends FakeProvisioningStore {
  override async provisionOrganization(
    tokenHash: string,
  ): Promise<ProvisioningOutcome> {
    const first = await super.provisionOrganization(tokenHash);
    return first.kind === "try-again"
      ? super.provisionOrganization(tokenHash)
      : first;
  }
}

/** A link that expires at this very moment is still taken as live. */
export class LiveAtTheInstantStore extends FakeProvisioningStore {
  protected override isLive(row: FakeSignUpRow | undefined): boolean {
    return (
      row !== undefined &&
      row.consumedAtMs === null &&
      row.expiresAtMs >= this.database.nowMs()
    );
  }
}

/** A hold deletes the live hold of the same slug, and stores its own. */
export class DeletesALiveHoldSignUps extends FakeProvisioningSignUpStore {
  constructor(private readonly db: FakeProvisioningDatabase) {
    super(db);
  }

  override async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const { signUps } = this.db.committed();
    for (const [id, row] of signUps) {
      if (row.slug === signUp.slug && row.consumedAtMs === null)
        signUps.delete(id);
    }
    return super.holdName(signUp);
  }
}

/** The prune deletes every unconsumed row, live ones too. */
export class PrunesLiveRowsSignUps extends FakeProvisioningSignUpStore {
  constructor(private readonly db: FakeProvisioningDatabase) {
    super(db);
  }

  override async pruneExpired(): Promise<number> {
    const { signUps } = this.db.committed();
    let removed = 0;
    for (const [id, row] of signUps) {
      if (row.consumedAtMs === null) {
        signUps.delete(id);
        removed += 1;
      }
    }
    return removed + (await super.pruneExpired());
  }
}

/** A row lives a day and an hour. */
export class HoldsForTwentyFiveHoursSignUps extends FakeProvisioningSignUpStore {
  constructor(private readonly db: FakeProvisioningDatabase) {
    super(db);
  }

  override async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const outcome = await super.holdName(signUp);
    const row = this.db.committed().signUps.get(signUp.id) as
      | { expiresAtMs: number }
      | undefined;
    if (row !== undefined) row.expiresAtMs += 3_600_000;
    return outcome;
  }
}

/** A consumed row's name is held as well. */
export class HoldsConsumedNamesSignUps extends FakeProvisioningSignUpStore {
  constructor(private readonly db: FakeProvisioningDatabase) {
    super(db);
  }

  override async isNameHeld(slug: string): Promise<boolean> {
    return (
      (await super.isNameHeld(slug)) ||
      [...this.db.committed().signUps.values()].some(
        (row) => row.slug === slug && row.consumedAtMs !== null,
      )
    );
  }
}

/** A failed batch still consumes the sign-up row. */
export class ConsumesOnFailureStore extends FakeProvisioningStore {
  protected override finishFailed(transaction: FakeDatabaseState): void {
    for (const row of transaction.signUps.values()) {
      row.consumedAtMs ??= this.database.nowMs();
    }
    this.database.commit(transaction);
  }
}

// --- The contract checks that these faults showed to be missing -------------------------------------------------

const EMAIL = "owner@qa.example.test";
let sequence = 0;

function newSignUp(
  slug: string,
  overrides: Partial<NewSignUp> = {},
): NewSignUp {
  sequence += 1;
  const tag = String(sequence).padStart(6, "0");
  return {
    id: `qaSignUp${tag}`.padEnd(21, "0").slice(0, 21),
    tokenHash: `qa-token-hash-${tag}`,
    slug,
    displayName: `Display ${slug}`,
    email: EMAIL,
    emailNormalForm: EMAIL,
    passwordHash: "$argon2id$qa-sentinel",
    locales: ["ro", "ru"],
    defaultLocale: "ro",
    consentVersion: "1.0",
    ...overrides,
  };
}

function onlyOne<Item>(items: readonly Item[]): Item {
  expect(items).toHaveLength(1);
  return items[0] as Item;
}

export const EXTRA_CONTRACT_CHECKS: readonly ContractCheck[] = [
  {
    name: "extra: the organization and the redirect carry the sign-up's own language, not the platform's first",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("lang");
      const signUp = newSignUp(slug, {
        locales: ["ru", "ro"],
        defaultLocale: "ru",
      });
      expect(await world.signUps.holdName(signUp)).toBe("held");

      const outcome = await world.provisioning.provisionOrganization(
        signUp.tokenHash,
      );

      expect(outcome).toEqual({
        kind: "go-to-login",
        host: `${slug}.${world.tenantApex}`,
        locale: "ru",
      });
      const rows = await world.rowsOf(onlyOne(await world.organizationIds()));
      expect(onlyOne(rows["accounts"] ?? [])).toMatchObject({ locale: "ru" });
      expect(onlyOne(rows["organization_settings"] ?? [])).toMatchObject({
        default_locale: "ru",
        locales: ["ru", "ro"],
      });
    },
  },
  {
    name: "extra: a link is judged by its own row: another visitor's hold of a name whose organization exists is told 'taken'",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const slug = world.freshName("twice");
      const first = newSignUp(slug);
      expect(await world.signUps.holdName(first)).toBe("held");
      expect(
        await world.provisioning.provisionOrganization(first.tokenHash),
      ).toMatchObject({ kind: "go-to-login" });

      const second = newSignUp(slug);
      expect(await world.signUps.holdName(second)).toBe("held");
      const outcome = await world.provisioning.provisionOrganization(
        second.tokenHash,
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
    name: "extra: a number drawn for a failed batch is never drawn again",
    run: async (makeWorld) => {
      const world = await makeWorld();
      const planted = await world.plantOrganization(world.freshName("first"));
      const signUp = newSignUp(world.freshName("later"));
      expect(await world.signUps.holdName(signUp)).toBe("held");
      await world.failAtStatement(2, "network");
      expect(
        await world.provisioning.provisionOrganization(signUp.tokenHash),
      ).toEqual({ kind: "try-again" });

      await world.provisioning.provisionOrganization(signUp.tokenHash);

      const made = (await world.organizationIds()).filter(
        (id) => id !== planted,
      );
      expect(made).toHaveLength(1);
      expect((made[0] ?? 0) - planted).toBeGreaterThanOrEqual(2);
    },
  },
];

/** The outcome a settlement must give for what the row says, whatever failure came before. */
export function settlementOf(
  state: SignUpState,
  apex: string = TENANT_APEX,
): ProvisioningOutcome {
  return settledOutcomeOf(state, apex);
}

// --- A database whose failure can take any shape a driver might give ---------------------------------------------

export type FailureShape = () => unknown;

/** Fails before the statement at `index`, with whatever `shape` throws: a typed error, a plain one, a string, nothing at all. */
export class ShapedFailureDatabase extends FakeProvisioningDatabase {
  private shaped:
    | { readonly index: number; readonly shape: FailureShape }
    | undefined;

  failWithShapeAt(index: number, shape: FailureShape): void {
    this.shaped = { index, shape };
  }

  override raiseIfFailureIsPlannedAt(statementIndex: number): void {
    const planned = this.shaped;
    if (planned?.index === statementIndex) {
      this.shaped = undefined;
      // The point of the class is that a driver may throw anything.

      throw planned.shape();
    }
    super.raiseIfFailureIsPlannedAt(statementIndex);
  }
}
