import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// W6a-20: the price-dashboard backup is a cron, and a job never resolves by host (M18 §5.3, *Jobs never resolve by host*).
// It names the organizations it backs up from the directory, so no module that tells an organization from a request, or
// that makes one organization's stores from a request, may be reachable from it inside `lib/server`.

const SOURCE_ROOT = resolve(__dirname, "../../../src");

const BACKUP_MODULE = "lib/server/backup-price-dashboard.ts";
const BACKUP_CRON_ROUTE = "app/api/cron/backup-price-dashboard/route.ts";
const BACKUP_ENTRIES = [BACKUP_MODULE, BACKUP_CRON_ROUTE];

// A module that tells an organization from the request, or makes stores from what it told, joins this list the day it
// is written: nothing else notices a new one.
const MODULES_A_JOB_MAY_NOT_REACH = [
  "lib/server/organization/request-organization.ts",
  "lib/server/active-price-book.ts",
  "lib/server/price-dashboard/new-kitchen-defaults.ts",
  "lib/server/price-dashboard/request-organization-reads.ts",
  "lib/server/price-notice.ts",
  "lib/server/price-stores.ts",
];

const GUARDED_DIRECTORY = "lib/server";

const MODULE_SPECIFIER =
  /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

const CANDIDATE_SUFFIXES = [".ts", ".tsx", "/index.ts", "/index.tsx"];

function resolvedFile(
  specifier: string,
  importer: string,
  sourceRoot: string,
): string | undefined {
  const base = specifier.startsWith("@/")
    ? join(sourceRoot, specifier.slice(2))
    : specifier.startsWith(".")
      ? resolve(dirname(importer), specifier)
      : undefined;
  if (base === undefined) return undefined;
  return CANDIDATE_SUFFIXES.map((suffix) => `${base}${suffix}`).find((path) =>
    existsSync(path),
  );
}

function isGuarded(path: string, sourceRoot: string): boolean {
  return path.startsWith(join(sourceRoot, GUARDED_DIRECTORY));
}

/** Every module of `lib/server` the entry reaches by imports, the entry itself included. */
function reachedFrom(entry: string, sourceRoot: string): Set<string> {
  const reached = new Set<string>();
  const pending = [join(sourceRoot, entry)];
  for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
    if (reached.has(path)) continue;
    reached.add(path);
    const text = readFileSync(path, "utf8");
    for (const [, specifier] of text.matchAll(MODULE_SPECIFIER)) {
      const next = resolvedFile(specifier ?? "", path, sourceRoot);
      if (next !== undefined && isGuarded(next, sourceRoot)) pending.push(next);
    }
  }
  return reached;
}

function forbiddenModulesReached(
  entries: readonly string[],
  sourceRoot: string,
): string[] {
  const forbidden = new Set(
    MODULES_A_JOB_MAY_NOT_REACH.map((module) => join(sourceRoot, module)),
  );
  return entries.flatMap((entry) =>
    [...reachedFrom(entry, sourceRoot)]
      .filter((path) => forbidden.has(path))
      .map((path) => `${entry} reaches ${path.slice(sourceRoot.length + 1)}`),
  );
}

describe("the price-dashboard backup never resolves by host", () => {
  it("reaches none of the request-resolving modules, directly or through lib/server", () => {
    expect(forbiddenModulesReached(BACKUP_ENTRIES, SOURCE_ROOT)).toEqual([]);
  });

  it("walks the real graph: the backup reaches its own helper module", () => {
    const reached = reachedFrom(BACKUP_CRON_ROUTE, SOURCE_ROOT);

    expect(reached).toContain(join(SOURCE_ROOT, BACKUP_MODULE));
    expect(reached).toContain(
      join(SOURCE_ROOT, "lib/server/backup-designs.ts"),
    );
  });

  describe("proved able to fail by a planted fixture", () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), "backup-reach-"));
    afterAll(() => {
      rmSync(fixtureRoot, { recursive: true, force: true });
    });

    function plant(files: Record<string, string>): void {
      for (const [name, text] of Object.entries(files)) {
        const path = join(fixtureRoot, name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
      }
    }

    it("names a forbidden module reached through a relative hop inside lib/server", () => {
      plant({
        "app/api/cron/job/route.ts":
          'import { run } from "@/lib/server/job";\n',
        "lib/server/job.ts": 'import { stores } from "./helper";\n',
        "lib/server/helper.ts":
          'import { get } from "@/lib/server/price-stores";\n',
        "lib/server/price-stores.ts": "export const get = 1;\n",
      });

      expect(
        forbiddenModulesReached(["app/api/cron/job/route.ts"], fixtureRoot),
      ).toEqual([
        "app/api/cron/job/route.ts reaches lib/server/price-stores.ts",
      ]);
    });

    it("names a forbidden module that is imported only dynamically", () => {
      plant({
        "lib/server/lazy-job.ts":
          'export const load = () => import("@/lib/server/organization/request-organization");\n',
        "lib/server/organization/request-organization.ts": "export {};\n",
      });

      expect(
        forbiddenModulesReached(["lib/server/lazy-job.ts"], fixtureRoot),
      ).toEqual([
        "lib/server/lazy-job.ts reaches lib/server/organization/request-organization.ts",
      ]);
    });

    it("names nothing for a job that reaches only modules outside the list", () => {
      plant({
        "lib/server/clean-job.ts": 'import { sha } from "./sha256-hex";\n',
        "lib/server/sha256-hex.ts": "export const sha = 1;\n",
      });

      expect(
        forbiddenModulesReached(["lib/server/clean-job.ts"], fixtureRoot),
      ).toEqual([]);
    });
  });
});
