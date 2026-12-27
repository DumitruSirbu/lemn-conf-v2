import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { markerOfThisRun } from "../../e2e-signup/support/run-environment";

// Two small files named by the run's marker, in the system's temporary directory and outside the repository, through
// which the processes of a run tell each other what only one of them sees: the server's preload stamps the directory
// snapshot's asks, and a spec records the id of every design it made on Lemnaria's side, the moment it is made, so that
// the teardown (another process) removes exactly those, also after a failure. Neither holds a secret.

/** The teardown deletes the designs this file names, so no other user of the machine may add one. */
const READABLE_BY_ITS_OWNER_ONLY = 0o600;

function fileNamed(suffix: string): string {
  return join(tmpdir(), `${markerOfThisRun()}.${suffix}`);
}

export function snapshotStampsFile(): string {
  return fileNamed("snapshot-stamps");
}

export function lemnariaMadeFile(): string {
  return fileNamed("lemnaria-made");
}

export interface SnapshotStamp {
  readonly kind: "snapshot-start" | "snapshot-end";
  /** Which read of the server's it is, so that overlapping reads are not paired by their order. */
  readonly read: number;
  readonly at: number;
}

export function readSnapshotStamps(): SnapshotStamp[] {
  return readLines(snapshotStampsFile()).map(
    (line) => JSON.parse(line) as SnapshotStamp,
  );
}

export function recordLemnariaDesign(designId: string): void {
  appendFileSync(lemnariaMadeFile(), `${designId}\n`, {
    mode: READABLE_BY_ITS_OWNER_ONLY,
  });
}

export function lemnariaDesignsRecorded(): string[] {
  return readLines(lemnariaMadeFile());
}

export function forgetRunFiles(): void {
  rmSync(snapshotStampsFile(), { force: true });
  rmSync(lemnariaMadeFile(), { force: true });
}

function readLines(file: string): string[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean);
}
