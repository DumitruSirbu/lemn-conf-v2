import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { filesUnder } from "../../../support/files-under";
import {
  FILES_ASKING_THE_EXEMPTION,
  HELPERS_FILE,
  OWN_ACCOUNT_SERVICES,
} from "../../../support/exemption-users";
import {
  SOURCE_ROOT,
  sourceUnderSrc,
} from "../../../support/route-source-scan";

/**
 * Where the exemption may be asked from (ADR 0187). The account-protection limits (the password check, the e-mail
 * change, sign-in, registration, reset, claims, a kitchen's changes) stay counted for staff, so none of their files may
 * reach the exemption; and the helper for an account's own bucket may be called for the profile and the export only.
 */

const EXEMPTION_NAME =
  /\b(limitExemptionOf|isExemptFromTheCustomerLimits|[a-zA-Z]+UnlessExempt)\b/;
const EXEMPTION_MODULE =
  /@\/lib\/server\/rate-limit\/(limits-unless-exempt|limit-exemption)"/;

const ACCOUNT_PROTECTION_FILES = [
  "lib/server/account/change-password.ts",
  "lib/server/account/change-email.ts",
  "lib/server/account/sign-in.ts",
  "lib/server/account/register-account.ts",
  "lib/server/account/reset-password.ts",
  "lib/server/account/kitchen-mutations.ts",
  "app/api/account/claim/route.ts",
  "app/api/account/password/route.ts",
  "app/api/account/email-change/route.ts",
  "app/api/account/login/route.ts",
  "app/api/account/register/route.ts",
];

function srcFilesNaming(pattern: RegExp): string[] {
  return filesUnder(SOURCE_ROOT)
    .filter((file) => file.endsWith(".ts") || file.endsWith(".tsx"))
    .filter((file) => pattern.test(readFileSync(file, "utf8")))
    .map((file) => file.slice(SOURCE_ROOT.length + 1))
    .sort();
}

describe("the files that reach the exemption are exactly the ones named", () => {
  it("imports the exemption's modules in no file beyond the ones that ask it", () => {
    expect(srcFilesNaming(EXEMPTION_MODULE)).toEqual(
      FILES_ASKING_THE_EXEMPTION,
    );
  });

  it.each(ACCOUNT_PROTECTION_FILES)(
    "%s names no exemption helper and imports no exemption module",
    (relativePath) => {
      const source = sourceUnderSrc(relativePath);

      expect(source).not.toMatch(EXEMPTION_NAME);
      expect(source).not.toMatch(EXEMPTION_MODULE);
    },
  );
});

describe("the account's own bucket helper is asked for the profile and the export only", () => {
  const CALL =
    /refusalOfAccountBucketUnlessExempt\(\s*request,\s*\{\s*(?:organization,\s*)?purpose:\s*("[^"]*"),/g;

  it("is called only from the two services, and only with those two purposes", () => {
    const callers = srcFilesNaming(
      /\brefusalOfAccountBucketUnlessExempt\(/,
    ).filter((file) => file !== HELPERS_FILE);
    const purposes = callers.flatMap((file) =>
      [...sourceUnderSrc(file).matchAll(CALL)].map(
        ([, purpose]) => `${file}: ${purpose ?? ""}`,
      ),
    );

    expect(callers).toEqual([...OWN_ACCOUNT_SERVICES].sort());
    expect(purposes).toEqual([
      'lib/server/account/export-account.ts: "export"',
      'lib/server/account/update-profile.ts: "profile"',
    ]);
  });
});
