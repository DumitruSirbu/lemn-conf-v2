import { readTally, forgetTally, overspendOf, BUDGET } from "./support/budget";
import {
  assertEveryOrganizationTableIsListed,
  contentOfOrganization,
  markedRowsOf,
  removeMarkedRows,
  STALE_AFTER_HOURS,
  tablesThatDiffer,
  ownerQuery,
  countOf,
} from "./support/owner-database";
import {
  markerOfThisRun,
  SLUG_PREFIX_OF_THE_SUITE,
} from "./support/run-environment";

// Runs once, in the runner's main process. Before the first test it removes what an earlier, interrupted run of this suite
// left (by the prefix only this suite writes, never an id below 3, and only rows at least two hours old, so that a run in
// progress on the same database keeps its own) and reads the content of organizations 1 and 2. What it returns runs after
// the last test, whether or not any failed: it removes what this run made (by its own marker), says how many rows went,
// proves organizations 1 and 2 hold exactly what they held (the same rows, by a digest computed in the database, except
// the tables serving requests write, which are told by their count), proves nothing of the run is left, and fails if a
// budget was passed.

type Content = Record<string, string>;

const SHARED_ORGANIZATION_IDS = [1, 2] as const;

async function contentOfSharedOrganizations(): Promise<
  Record<number, Content>
> {
  const content: Record<number, Content> = {};
  for (const id of SHARED_ORGANIZATION_IDS) {
    content[id] = await contentOfOrganization(id);
  }
  return content;
}

function differencesBetween(
  before: Record<number, Content>,
  after: Record<number, Content>,
): string[] {
  return SHARED_ORGANIZATION_IDS.flatMap((id) =>
    tablesThatDiffer(before[id] ?? {}, after[id] ?? {}).map(
      (table) => `organization ${String(id)}: ${table}`,
    ),
  );
}

export default async function globalSetup(): Promise<() => Promise<void>> {
  const marker = markerOfThisRun();
  await assertEveryOrganizationTableIsListed();
  const staleRows = await markedRowsOf(
    SLUG_PREFIX_OF_THE_SUITE,
    STALE_AFTER_HOURS,
  );
  if (staleRows.organizations + staleRows.signUps > 0) {
    await removeMarkedRows(SLUG_PREFIX_OF_THE_SUITE, STALE_AFTER_HOURS);
  }
  console.log(
    `signup e2e: found ${String(staleRows.organizations)} organizations and ${String(staleRows.signUps)} sign-up rows ` +
      `of earlier runs, over ${String(STALE_AFTER_HOURS)} hours old${staleRows.organizations + staleRows.signUps > 0 ? ", removed" : ""}`,
  );
  const before = await contentOfSharedOrganizations();
  const countersBefore = await platformCounterRows();

  return async () => {
    const failures: string[] = [];
    const made = await markedRowsOf(marker);
    await removeMarkedRows(marker);
    const left = await markedRowsOf(marker);
    const after = await contentOfSharedOrganizations();
    const tally = readTally();
    forgetTally();
    console.log(
      `signup e2e: this run made ${String(made.organizations)} organizations and ${String(made.signUps)} sign-up rows; ` +
        `removed them (left: ${String(left.organizations)} and ${String(left.signUps)})`,
    );
    console.log(
      `signup e2e: counted ${String(tally.submit)} of ${String(BUDGET.submit)} submits, ${String(tally.verify)} of ` +
        `${String(BUDGET.verify)} verify posts, ${String(tally.availability)} of ${String(BUDGET.availability)} availability posts`,
    );
    console.log(
      `signup e2e: platform rate-limit rows ${String(countersBefore)} before, ${String(await platformCounterRows())} after ` +
        "(their keys are digests under this run's secret, not slugs, so the run does not remove them)",
    );
    if (left.organizations + left.signUps > 0) {
      failures.push("rows of this run are left after the cleanup");
    }
    const differing = differencesBetween(before, after);
    console.log(
      `signup e2e: organizations 1 and 2 hold the same content as before the run in ${String(
        Object.keys(before[1] ?? {}).length * SHARED_ORGANIZATION_IDS.length -
          differing.length,
      )} of ${String(Object.keys(before[1] ?? {}).length * SHARED_ORGANIZATION_IDS.length)} tables`,
    );
    if (differing.length > 0) {
      failures.push(
        `organization 1 or 2 holds different rows than before the run (${differing.join(", ")})`,
      );
    }
    failures.push(
      ...overspendOf(tally).map((line) => `budget passed, ${line}`),
    );
    if (failures.length > 0)
      throw new Error(`signup e2e: ${failures.join("; ")}`);
  };
}

async function platformCounterRows(): Promise<number> {
  const tables = await ownerQuery(
    "select to_regclass('public.platform_rate_limit_counters')::text as name",
  );
  if (tables[0]?.name === null) return 0;
  return countOf(
    "select count(*)::int as count from platform_rate_limit_counters",
  );
}
