import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { markerOfThisRun } from "./run-environment";

// What one run may ask of the server's limiters. The ceilings have no e2e twin, so the run counts what it sends: every
// counted request is appended to a file named by the run's marker, by whichever worker sent it, and the teardown reads the
// file, reports the figures and fails when one is passed. The figures are the plan's (section 9): at most 5 submits and 20
// verify posts, and the availability route's own ceiling is 60 an hour.

export const BUDGET = { submit: 5, verify: 20, availability: 50 } as const;

export type Counted = keyof typeof BUDGET;

function tallyFile(): string {
  return join(tmpdir(), `${markerOfThisRun()}.tally`);
}

export function countRequest(kind: Counted): void {
  appendFileSync(tallyFile(), `${kind}\n`);
}

export type Tally = Record<Counted, number>;

export function readTally(): Tally {
  const tally: Tally = { submit: 0, verify: 0, availability: 0 };
  if (!existsSync(tallyFile())) return tally;
  for (const line of readFileSync(tallyFile(), "utf8").split("\n")) {
    if (line in tally) tally[line as Counted] += 1;
  }
  return tally;
}

export function forgetTally(): void {
  rmSync(tallyFile(), { force: true });
}

/** The kinds the run passed its budget in, with the figure and the allowance, or nothing. */
export function overspendOf(tally: Tally): string[] {
  return (Object.keys(BUDGET) as Counted[])
    .filter((kind) => tally[kind] > BUDGET[kind])
    .map(
      (kind) =>
        `${kind}: ${String(tally[kind])} sent, ${String(BUDGET[kind])} allowed`,
    );
}
