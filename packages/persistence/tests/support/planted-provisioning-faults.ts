import type {
  FakeDatabaseState,
  FakeSignUpRow,
} from "../../src/fake-provisioning-database.js";
import { FakeProvisioningStore } from "../../src/fake-provisioning-store.js";
import { settledOutcomeOf } from "../../src/provisioning-store.js";
import type { ProvisioningOutcome } from "../../src/provisioning-store.js";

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
  ): ProvisioningOutcome {
    const state = this.stateOf(tokenHash);
    if (state.kind === "consumed" && this.directoryHolds(state.slug)) {
      return { kind: "address-taken" };
    }
    return settledOutcomeOf(state, this.options.tenantApex);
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
