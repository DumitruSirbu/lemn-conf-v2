import type {
  FakeDatabaseState,
  FakeSignUpRow,
} from "../../src/fake-provisioning-database.js";
import { FakeProvisioningSignUpStore } from "../../src/fake-provisioning-sign-up-store.js";
import { FakeProvisioningStore } from "../../src/fake-provisioning-store.js";
import { SignUpStoreError } from "../../src/provisioning-sign-up-store.js";
import type {
  HoldNameOutcome,
  NewSignUp,
} from "../../src/provisioning-sign-up-store.js";
import type { FakeWorldParts } from "./fake-provisioning-world.js";
import {
  AlwaysRomanianRedirectStore,
  AlwaysRomanianRowsStore,
  ConsumesOnFailureStore,
  DeletesALiveHoldSignUps,
  DeploymentFlagsOnStore,
  ErasesButTheNormalFormStore,
  HoldsConsumedNamesSignUps,
  HoldsForTwentyFiveHoursSignUps,
  LiveAtTheInstantStore,
  PrunesLiveRowsSignUps,
  RetriesOnceStore,
  ReusingIdsDatabase,
  SettlesByTheSlugStore,
  SlugInCapitalsStore,
  TwoAdministratorsStore,
} from "./qa-m23-w4-early2-support.js";
import { settledOutcomeOf } from "../../src/provisioning-store.js";
import type {
  ProvisioningOutcome,
  SignUpState,
} from "../../src/provisioning-store.js";

/**
 * Provisioning stores with one planted defect each, to show the contract suite is not satisfied by anything that looks
 * like a store. Each subclass changes exactly one `protected` place of the honest fake.
 */

/** A failed batch leaves what it had written: an organization that is only partly made. */
export class PartlyMadeOrganizationStore extends FakeProvisioningStore {
  protected override finishFailed(transaction: FakeDatabaseState): void {
    this.database.commit(transaction);
  }
}

/** The sign-up row is consumed but keeps its e-mail and its hash. */
export class ConsumedRowKeepsItsHashStore extends FakeProvisioningStore {
  protected override consume(row: FakeSignUpRow, organizationId: number): void {
    row.consumedAtMs = this.database.nowMs();
    row.organizationId = organizationId;
  }
}

/** After a lost reply the store finds the name in the directory, which its own commit put there, and says "taken". */
export class TakenAfterLostReplyStore extends FakeProvisioningStore {
  protected override settleAfterFailure(
    tokenHash: string,
  ): Promise<ProvisioningOutcome> {
    const state = this.stateOf(tokenHash);
    if (state.kind === "consumed" && this.directoryHolds(state.slug)) {
      return Promise.resolve({ kind: "address-taken" });
    }
    return Promise.resolve(settledOutcomeOf(state, this.options.tenantApex));
  }
}

/** The settlement reads the row first and the directory second, so a commit between them reads as "taken". */
export class RowBeforeDirectoryStore extends FakeProvisioningStore {
  protected override async settle(
    tokenHash: string,
  ): Promise<ProvisioningOutcome> {
    const row = this.stateOf(tokenHash);
    await this.database.runInterleavedAction();
    const state: SignUpState =
      row.kind === "live"
        ? { ...row, nameExistsInDirectory: this.directoryHolds(row.slug) }
        : row;
    return settledOutcomeOf(state, this.options.tenantApex);
  }
}

/** The platform's own sign-up host is provisioned like any other name. */
export class SignUpHostIsAnOrdinaryNameStore extends FakeProvisioningStore {
  protected override isPlatformSignUpHost(): boolean {
    return false;
  }
}

/** The guard lets a consumed row through, and the second organization takes a name of its own. */
export class SecondOrganizationFromOneLinkStore extends FakeProvisioningStore {
  protected override isLive(row: FakeSignUpRow | undefined): boolean {
    return row !== undefined;
  }

  protected override slugOf(
    row: FakeSignUpRow,
    organizationId: number,
  ): string {
    return row.consumedAtMs === null
      ? row.slug
      : `${row.slug}-${String(organizationId)}`;
  }
}

/** The new organization's batch also writes a row into an organization that already exists. */
export class TouchesAnotherOrganizationStore extends FakeProvisioningStore {
  protected override afterCommit(
    committed: FakeDatabaseState,
    organizationId: number,
  ): void {
    for (const [id, tables] of committed.organizations) {
      if (id === organizationId) continue;
      tables["accounts"] = [...(tables["accounts"] ?? []), { id: "intruder" }];
    }
  }
}

/** The sign-up store holds a row the table's checks would refuse. */
export class LenientHoldSignUps extends FakeProvisioningSignUpStore {
  protected override isRefusedByTheTable(): boolean {
    return false;
  }
}

/** The process's own rules (token hash, slug, languages once) are not kept: only the tables' checks are. */
export class LenientProcessHoldSignUps extends FakeProvisioningSignUpStore {
  protected override isRefusedByTheProcess(): boolean {
    return false;
  }
}

/** The tables' checks are applied before the name is looked up, so a held name answers with an error. */
export class TableChecksBeforeHeldSignUps extends FakeProvisioningSignUpStore {
  override holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    if (this.isRefusedByTheTable(signUp)) {
      return Promise.reject(new SignUpStoreError("hold a name"));
    }
    return super.holdName(signUp);
  }
}

/** Two rows may share a token hash, so a link would name two rows and the first would answer for both. */
export class SharedTokenHashSignUps extends FakeProvisioningSignUpStore {
  protected override isKeyTaken(
    signUps: FakeDatabaseState["signUps"],
    signUp: NewSignUp,
  ): boolean {
    return signUps.has(signUp.id);
  }
}

/** A hold deletes the expired row of its slug for good, and only then finds its insert refused. */
export class DeletesBeforeItIsRefusedSignUps extends FakeProvisioningSignUpStore {
  override async holdName(signUp: NewSignUp): Promise<HoldNameOutcome> {
    const { signUps } = this.database.committed();
    for (const [id, row] of signUps) {
      const isExpiredOfSlug =
        row.slug === signUp.slug &&
        row.consumedAtMs === null &&
        row.expiresAtMs <= this.database.nowMs();
      if (isExpiredOfSlug) signUps.delete(id);
    }
    return super.holdName(signUp);
  }
}

/** A defect planted into the fakes, and the check of the contract that must fail on it. */
export interface PlantedFault {
  readonly fault: string;
  readonly parts: FakeWorldParts;
  /** The name of the check that fails on it, as a pattern. Others may fail too. */
  readonly caughtBy: RegExp;
}

/**
 * Every planted fault, in one list: the developer's, the review's, and the ones the table's rules and keys added. The
 * contract is run on each, and each must fail it by the check named. The classes of the review live in its own support
 * file, which is where they were written.
 */
export const PLANTED_FAULTS: readonly PlantedFault[] = [
  {
    fault: "a partly made organization",
    parts: { makeStore: (db, o) => new PartlyMadeOrganizationStore(db, o) },
    caughtBy: /a failure at any statement/,
  },
  {
    fault: "a consumed row that keeps its hash",
    parts: { makeStore: (db, o) => new ConsumedRowKeepsItsHashStore(db, o) },
    caughtBy: /consumes the row and erases/,
  },
  {
    fault: "'taken' after a lost reply",
    parts: { makeStore: (db, o) => new TakenAfterLostReplyStore(db, o) },
    caughtBy: /reply is lost is told success/,
  },
  {
    fault: "a second organization from one link",
    parts: {
      makeStore: (db, o) => new SecondOrganizationFromOneLinkStore(db, o),
    },
    caughtBy: /the same link twice/,
  },
  {
    fault: "a write into another organization",
    parts: { makeStore: (db, o) => new TouchesAnotherOrganizationStore(db, o) },
    caughtBy: /leaves every other organization's rows/,
  },
  {
    fault: "the organization and its host are written in capitals",
    parts: { makeStore: (db, o) => new SlugInCapitalsStore(db, o) },
    caughtBy: /makes the organization/,
  },
  {
    fault: "the new organization's language rows always say Romanian",
    parts: { makeStore: (db, o) => new AlwaysRomanianRowsStore(db, o) },
    caughtBy: /carry the sign-up's own language/,
  },
  {
    fault: "the redirect always names Romanian",
    parts: { makeStore: (db, o) => new AlwaysRomanianRedirectStore(db, o) },
    caughtBy: /carry the sign-up's own language/,
  },
  {
    fault: "two administrators",
    parts: { makeStore: (db, o) => new TwoAdministratorsStore(db, o) },
    caughtBy: /makes the organization/,
  },
  {
    fault: "the three deployment flags set true",
    parts: { makeStore: (db, o) => new DeploymentFlagsOnStore(db, o) },
    caughtBy: /makes the organization/,
  },
  {
    fault: "a settlement that reads another link's row (found by slug)",
    parts: { makeStore: (db, o) => new SettlesByTheSlugStore(db, o) },
    caughtBy: /a link is judged by its own row/,
  },
  {
    fault: "an erase that skips email_normal_form",
    parts: { makeStore: (db, o) => new ErasesButTheNormalFormStore(db, o) },
    caughtBy: /consumes the row and erases/,
  },
  {
    fault: "an organization number reused after a failure",
    parts: { makeDatabase: (clock) => new ReusingIdsDatabase(clock) },
    caughtBy: /never drawn again/,
  },
  {
    fault: "a failed batch is sent again once",
    parts: { makeStore: (db, o) => new RetriesOnceStore(db, o) },
    caughtBy: /sent at most once/,
  },
  {
    fault: "a link that expires at this very instant is still live",
    parts: { makeStore: (db, o) => new LiveAtTheInstantStore(db, o) },
    caughtBy: /the very instant its day ends/,
  },
  {
    fault: "a failed batch still consumes the sign-up",
    parts: { makeStore: (db, o) => new ConsumesOnFailureStore(db, o) },
    caughtBy: /a failure at any statement/,
  },
  {
    fault: "a settlement that reads the row before the directory",
    parts: { makeStore: (db, o) => new RowBeforeDirectoryStore(db, o) },
    caughtBy: /reads the directory before the sign-up row/,
  },
  {
    fault: "the platform's own sign-up host is provisioned as an ordinary name",
    parts: { makeStore: (db, o) => new SignUpHostIsAnOrdinaryNameStore(db, o) },
    caughtBy: /the platform's own sign-up host/,
  },
  {
    fault: "a hold that does not keep the process's own rules",
    parts: { makeSignUps: (db) => new LenientProcessHoldSignUps(db) },
    caughtBy: /the process's rules refuse/,
  },
  {
    fault: "a hold that applies the tables' checks before it looks up the name",
    parts: { makeSignUps: (db) => new TableChecksBeforeHeldSignUps(db) },
    caughtBy: /answered 'already held'/,
  },
  {
    fault: "a hold deletes another visitor's live hold",
    parts: { makeSignUps: (db) => new DeletesALiveHoldSignUps(db) },
    caughtBy: /a live name is held once/,
  },
  {
    fault: "the prune deletes live rows",
    parts: { makeSignUps: (db) => new PrunesLiveRowsSignUps(db) },
    caughtBy: /the prune deletes expired rows/,
  },
  {
    fault: "a row lives a day and an hour",
    parts: { makeSignUps: (db) => new HoldsForTwentyFiveHoursSignUps(db) },
    caughtBy: /a minute before its day ends/,
  },
  {
    fault: "a consumed row's name is held as well",
    parts: { makeSignUps: (db) => new HoldsConsumedNamesSignUps(db) },
    caughtBy: /a consumed row's name is not held/,
  },
  {
    fault: "a row the table's checks refuse is held",
    parts: { makeSignUps: (db) => new LenientHoldSignUps(db) },
    caughtBy: /a row the table's checks refuse/,
  },
  {
    fault: "two rows share a token hash",
    parts: { makeSignUps: (db) => new SharedTokenHashSignUps(db) },
    caughtBy: /a token hash is one row's/,
  },
  {
    fault: "a refused hold keeps the delete of the expired row",
    parts: { makeSignUps: (db) => new DeletesBeforeItIsRefusedSignUps(db) },
    caughtBy: /a hold that is refused leaves the expired row/,
  },
];
