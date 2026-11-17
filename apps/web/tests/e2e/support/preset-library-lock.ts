import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The preset library is ONE ordered list for the whole database, and a staff move or delete carries the order the person
// saw: a preset saved, moved or deleted by another worker between the page load and the press answers 409 and the screen
// reloads. Playwright runs two spec files in two workers at once (the local run does), so a spec file that writes presets
// holds this lock from `beforeAll` to `afterAll`: the files take turns and none sees another's preset move.
//
// The lock is `price-draft-lock.ts`'s pattern: a directory made atomically, holding the holder's process id; a lock whose
// holder is gone, or that is older than any file takes, is taken over, so a killed run does not stop the next one.
//
// It is per machine. Two CI shards on two runners share the test database and not this lock, which the plan for the
// close names as a residual (the specs retry a write the screen reports as overtaken, which narrows it and does not
// close it).

const POLL_MS = 250;
const NO_FILE_TAKES_THIS_LONG_MS = 15 * 60 * 1000;
const OWNER_FILE = "owner.json";

const lockDirectory = join(
  tmpdir(),
  `lemnaria-e2e-preset-library-${process.env.E2E_PORT ?? "4320"}.lock`,
);

export async function holdPresetLibrary(): Promise<void> {
  for (;;) {
    if (tryToTakeLock()) return;
    if (isHolderGone()) rmSync(lockDirectory, { recursive: true, force: true });
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** Gives the lock back if this process holds it; a file whose wait never ended does not release another's. */
export function releasePresetLibrary(): void {
  if (ownerPid() === process.pid) {
    rmSync(lockDirectory, { recursive: true, force: true });
  }
}

function tryToTakeLock(): boolean {
  try {
    mkdirSync(lockDirectory);
  } catch {
    return false;
  }
  writeFileSync(
    join(lockDirectory, OWNER_FILE),
    JSON.stringify({ pid: process.pid, takenAt: Date.now() }),
  );
  return true;
}

function isHolderGone(): boolean {
  const owner = readOwner();
  // No owner file yet: the holder is between the two lines of `tryToTakeLock`.
  if (owner === undefined) return false;
  return (
    Date.now() - owner.takenAt > NO_FILE_TAKES_THIS_LONG_MS ||
    !isProcessAlive(owner.pid)
  );
}

function ownerPid(): number | undefined {
  return readOwner()?.pid;
}

function readOwner(): { pid: number; takenAt: number } | undefined {
  try {
    return JSON.parse(
      readFileSync(join(lockDirectory, OWNER_FILE), "utf8"),
    ) as { pid: number; takenAt: number };
  } catch {
    return undefined;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
