import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The note, status, unhide and seen routes, and the two modules that run their writes, name no limiter: a later change
 * that makes one judge a request is noticed here, whichever purpose it would judge it under. The behavioural guard is
 * `qa-m13-w7d-four-routes-never-limit`.
 */

const SOURCES_OF_THE_UNLIMITED_WRITES = [
  "src/app/api/staff/kitchens/[id]/notes/route.ts",
  "src/app/api/staff/kitchens/[id]/status/route.ts",
  "src/app/api/staff/kitchens/[id]/unhide/route.ts",
  "src/app/api/staff/kitchens/[id]/seen/route.ts",
  "src/lib/server/staff/staff-kitchen-actions.ts",
  "src/lib/server/staff/staff-kitchen-seen.ts",
];

const IMPORT_FROM_THE_RATE_LIMIT_FOLDER =
  /from\s+["'][^"']*\/rate-limit\/[^"']*["']/;
const CALL_OF_THE_ACCOUNT_JUDGE = /\bjudgeAccountSubject\b/;

const APP_ROOT = join(__dirname, "../../../..");

function sourceOf(relativePath: string): string {
  return readFileSync(join(APP_ROOT, relativePath), "utf8");
}

describe("the unlimited writes' own files name no limiter", () => {
  it.each(SOURCES_OF_THE_UNLIMITED_WRITES)(
    "%s imports nothing from the rate-limit folder and does not name judgeAccountSubject",
    (relativePath) => {
      const source = sourceOf(relativePath);

      expect(source).not.toMatch(IMPORT_FROM_THE_RATE_LIMIT_FOLDER);
      expect(source).not.toMatch(CALL_OF_THE_ACCOUNT_JUDGE);
    },
  );
});
