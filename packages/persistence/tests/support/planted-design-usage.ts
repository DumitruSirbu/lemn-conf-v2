import { randomInt } from "node:crypto";

import { neon } from "@neondatabase/serverless";
import { expect } from "vitest";

import {
  designChoosesTier,
  designPlacesBodies,
  tierSettingKeyOf,
} from "../../src/kitchen-usage-statements.js";
import type { ItemUsageProbe } from "../../src/m10-ports.js";
import type { StatementTag } from "../../src/preset-statements.js";
import { sqlFragment, statementFrom } from "../../src/sql-fragment.js";
import { LEMNARIA_ORGANIZATION } from "./lemnaria-organization.js";

/** A probe the usage reader answers in SQL: a tier chosen in `settings`, or a body of a linked accessory placed. */
export type SqlCountedProbe = Exclude<
  ItemUsageProbe,
  { readonly via: "migrated-design" }
>;

/**
 * How many of the designs this test planted, named by the ids `plantStoredDesign` answered, the usage reader counts as
 * using the item. It runs the reader's own predicate (`designChoosesTier`, `designPlacesBodies`: the text the reader and
 * the publish's guard splice) over Lemnaria's rows narrowed to those ids, as the owner, so a design another suite or
 * another wave writes to the shared organization never moves it. The reader's organization-wide count is read beside
 * it and can only be asserted to be no lower.
 */
export async function countPlantedDesignsUsing(
  connectionUrl: string,
  probe: SqlCountedProbe,
  plantedIds: readonly string[],
): Promise<number> {
  const statement = statementFrom(
    neon(connectionUrl) as unknown as StatementTag<
      Promise<readonly { designs: number }[]>
    >,
    sqlFragment`
      select count(*)::int as designs
      from designs d
      where ${usagePredicateOf(probe)} and d.id = any(${plantedIds}::text[])
    `,
  );
  const [row] = await statement;
  return row?.designs ?? NaN;
}

export interface GuardVerdictEvidence {
  /** How many of the designs this test planted use the item (`countPlantedDesignsUsing`). */
  readonly plantedUsing: number;
  /** The usage reader's organization-wide count, read just before the guard's verdict and just after it. */
  readonly countBeforeVerdict: number;
  readonly countAfterVerdict: number;
}

/**
 * Asserts the guard's verdict, which is "in use" exactly when some design of Lemnaria uses the item. A design this
 * test planted that uses it makes the verdict true. Where none did, the verdict is the one the organization-wide count
 * implies, read just before it or just after it: a writer that lands between the two reads can make them differ, and
 * then either verdict was right at its instant, but where they agree the verdict must be that one.
 */
export function expectGuardVerdict(
  verdict: boolean,
  evidence: GuardVerdictEvidence,
  label: string,
): void {
  const allowedVerdicts =
    evidence.plantedUsing > 0
      ? [true]
      : [evidence.countBeforeVerdict > 0, evidence.countAfterVerdict > 0];
  expect(allowedVerdicts, label).toContain(verdict);
}

/** About nine years from 2001: every mark stays before a fixture's `updatedAt`, since a design saved before it was
 *  created is one the product refuses to open, and a walk leaves such a design out. */
const RUN_MARK_RANGE_MS = 2 ** 38;

/**
 * A `createdAt` no other run plants: a stored design carries it through migration unchanged (every fixture schema
 * version), so a walk probe that also requires it counts this run's designs and no other design of the organization.
 */
export function aRunUniqueCreatedAt(): string {
  return new Date(
    Date.UTC(2001, 0, 1) + randomInt(RUN_MARK_RANGE_MS),
  ).toISOString();
}

function usagePredicateOf(probe: SqlCountedProbe) {
  const organizationId = sqlFragment`${LEMNARIA_ORGANIZATION}`;
  if (probe.via === "placed-bodies") {
    return designPlacesBodies({
      organizationId,
      buildIds: sqlFragment`${probe.buildIds}`,
    });
  }
  return designChoosesTier({
    organizationId,
    settingKey: sqlFragment`${tierSettingKeyOf(probe.item.kind)}`,
    tierId: sqlFragment`${probe.item.tierId}`,
    isFallback: sqlFragment`${probe.isFallback}`,
  });
}
