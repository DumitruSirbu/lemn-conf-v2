import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { filesUnder } from "../../../support/files-under";
import {
  HELPERS_FILE,
  OWN_ACCOUNT_SERVICES,
  STAFF_READ_SERVICES,
} from "../../../support/exemption-users";
import {
  SOURCE_ROOT,
  routeNames,
  sourceOf,
  sourceUnderSrc,
} from "../../../support/route-source-scan";

/**
 * What `route-limiter-exemption-scan` cannot see: it reads route files for three of the helpers and a fixed list of
 * judge names. These read the whole of `src` for the read judges and the exemption lookup, the services that judge the
 * staff reads, the staff routes for any limiter module, the helpers for the order of their guard, and `src` and the e2e
 * support for the two deleted buckets.
 */

const APP_ROOT = join(SOURCE_ROOT, "..");
const READ_JUDGE_FILE = "lib/server/rate-limit/judge-read-request.ts";
const EXEMPTION_FILE = "lib/server/rate-limit/limit-exemption.ts";

function relativeToSrc(file: string): string {
  return file.slice(SOURCE_ROOT.length + 1);
}

function sourcesNaming(name: RegExp): string[] {
  return filesUnder(SOURCE_ROOT)
    .filter((file) => name.test(readFileSync(file, "utf8")))
    .map(relativeToSrc)
    .sort();
}

describe("the judges of the staff reads are reached through the exemption alone", () => {
  it("names the poll's judge in the helpers and the judge's own file, and nowhere else in src", () => {
    expect(sourcesNaming(/\bjudgeChangedCountRequest\b/)).toEqual(
      [HELPERS_FILE, READ_JUDGE_FILE].sort(),
    );
  });

  it("names the pages' judge only in files known to ask it: no staff file is among them", () => {
    const knownUsers = new Set([
      HELPERS_FILE,
      READ_JUDGE_FILE,
      "lib/server/rate-limit/page-limit-response.ts",
      "app/api/account/kitchens/route.ts",
    ]);

    const unknownUsers = sourcesNaming(/\bjudgeReadRequest\b/).filter(
      (file) => !knownUsers.has(file),
    );

    expect(unknownUsers).toEqual([]);
  });

  it.each(STAFF_READ_SERVICES)(
    "%s imports the unless-exempt helpers, and neither imports nor names a read judge",
    (relativePath) => {
      const source = sourceUnderSrc(relativePath);

      expect(source).toMatch(
        /from\s+["'][^"']*\/rate-limit\/limits-unless-exempt["']/,
      );
      expect(source).not.toMatch(
        /from\s+["'][^"']*\/rate-limit\/judge-read-request["']/,
      );
      expect(source).not.toMatch(
        /\b(judgeReadRequest|judgeChangedCountRequest|judgeBlockBucket|refusalOfReadLimit)\b/,
      );
    },
  );

  it.each(OWN_ACCOUNT_SERVICES)(
    "%s reaches the account's own bucket through the helpers, and names no judge",
    (relativePath) => {
      const source = sourceUnderSrc(relativePath);

      expect(source).toMatch(/\brefusalOfAccountBucketUnlessExempt\(/);
      expect(source).not.toMatch(/\b(judgeAccountSubject|answerOfJudgement)\b/);
    },
  );

  it("names the two account-style helpers in the staff reads' own files and the helpers at least", () => {
    expect(
      sourcesNaming(
        /\b(refusalOfNetworkReadBlockUnlessExempt|refusalOfChangedCountLimitUnlessExempt)\b/,
      ),
    ).toEqual(expect.arrayContaining([HELPERS_FILE, ...STAFF_READ_SERVICES]));
  });

  it("gives the staff routes (the presets' aside) no rate-limit module and no judge by name", () => {
    const staffRoutes = routeNames().filter(
      (route) =>
        route.startsWith("staff/") && !route.startsWith("staff/presets/"),
    );
    const judgeNames =
      /\b(judge[A-Z]\w*|answerOfReadJudgement|refusalOf\w*Limit\w*|enforceRateLimit|ReadJudgement)\b/;

    const offenders = staffRoutes.filter((route) => {
      const source = sourceOf(route);
      return (
        source.includes("lib/server/rate-limit/") || judgeNames.test(source)
      );
    });

    expect(staffRoutes.length).toBeGreaterThanOrEqual(20);
    expect(offenders).toEqual([]);
  });
});

describe("the exemption is asked through one guarded check", () => {
  const helpers = sourceUnderSrc(HELPERS_FILE);

  function bodyOf(helper: string): string {
    const start = helpers.indexOf(`export async function ${helper}(`);
    expect(start, helper).toBeGreaterThan(-1);
    const nextDocComment = helpers.indexOf("\n/**", start + 1);
    return helpers.slice(
      start,
      nextDocComment === -1 ? undefined : nextDocComment,
    );
  }

  it.each([
    ["refusalOfNetworkReadBlockUnlessExempt", "judgeReadRequest"],
    ["refusalOfChangedCountLimitUnlessExempt", "judgeChangedCountRequest"],
  ])("%s asks the exemption, then %s, and no other judge", (helper, judge) => {
    const body = bodyOf(helper);

    const asked = body.indexOf(
      "isExemptFromTheCustomerLimits(organization, request)",
    );
    const judged = body.indexOf(`${judge}(organization, request.headers)`);

    expect(asked).toBeGreaterThan(-1);
    expect(judged).toBeGreaterThan(asked);
    expect(body.match(/\bjudge\w*\(/g)).toEqual([`${judge}(`]);
    expect(body).not.toMatch(/\blimitExemptionOf\b/);
    expect(body).toMatch(
      /\bawait isExemptFromTheCustomerLimits\(organization, request\)/,
    );
  });

  it("exports the guarded check, so a later caller asks it and not the bare lookup", () => {
    expect(helpers).toMatch(
      /^export async function isExemptFromTheCustomerLimits\(/m,
    );
  });

  it("is the only reader of the bare exemption lookup besides the design mint and the lookup's own file", () => {
    const knownUsers = new Set([
      EXEMPTION_FILE,
      HELPERS_FILE,
      "app/api/designs/route.ts",
    ]);

    const unknownUsers = sourcesNaming(/\blimitExemptionOf\b/).filter(
      (file) => !knownUsers.has(file),
    );

    expect(unknownUsers).toEqual([]);
  });
});

describe("no source, test support or e2e support still counts the two deleted buckets", () => {
  const DELETED =
    /staff-prices-read|staff-price-draft-by|STAFF_PRICES_READ|STAFF_PRICE_DRAFT_|prices-read-by|price-draft-by-account/;

  it("finds neither a purpose, a policy name nor a figure of them under src", () => {
    expect(sourcesNaming(DELETED)).toEqual([]);
  });

  it("finds none under the e2e support and the e2e specs either", () => {
    const e2e = filesUnder(join(APP_ROOT, "tests/e2e")).filter((file) =>
      DELETED.test(readFileSync(file, "utf8")),
    );

    expect(e2e.map((file) => file.slice(APP_ROOT.length + 1))).toEqual([]);
  });

  it("leaves the log events staff-prices and staff-price-draft in place: they are not buckets", () => {
    expect(sourcesNaming(/"staff-price-draft"/)).toEqual(
      expect.arrayContaining([
        "lib/server/account/account-log.ts",
        "lib/server/price-dashboard/price-dashboard-service.ts",
      ]),
    );
  });
});
