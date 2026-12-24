import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// M18 W6b QA, the two source-wide guards the wave's plan states and no test held outside one folder (D9, M-4):
//
// 1. No organization id is made from a literal anywhere in `apps/web/src` or `apps/web/scripts`, in any spelling a cast
//    or a parser gives one. (`no-organization-literal.test.ts` reads the translations folder and two spellings only.)
// 2. A job, an `after()` task and the translation and mail modules they call never resolve an organization from the
//    request's host: nothing in their import closure names the functions that do. (A cron or `after()` has no request,
//    and a host read there would name whichever organization the process was last asked for.)

const WEB_ROOT = path.resolve(import.meta.dirname, "../../..");
const SOURCE_ROOT = path.join(WEB_ROOT, "src");
const SCRIPTS_ROOT = path.join(WEB_ROOT, "scripts");

function filesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return filesUnder(entryPath);
    return /\.(ts|tsx)$/.test(entry.name) ? [entryPath] : [];
  });
}

/** The code of a file with its comments blanked, so a rule written in a comment is not read as a use. */
function codeOf(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const LITERAL_SPELLINGS: readonly { name: string; pattern: RegExp }[] = [
  {
    name: "a cast to OrganizationId",
    pattern:
      /\bas\s+(?:unknown\s+as\s+)?(?:import\([^)]*\)\.)?OrganizationId\b/,
  },
  {
    name: "an angle-bracket cast to OrganizationId",
    pattern: /<OrganizationId>\s*\(?\s*\d/,
  },
  {
    name: "an organization parsed from a literal",
    pattern:
      /\b(?:parseOrganizationId|assertOrganizationId)\s*\(\s*(?:\d|["'`])/,
  },
  {
    name: "Lemnaria's organization named as a constant",
    pattern: /\bLEMNARIA_ORGANIZATION\w*/,
  },
  {
    name: "an organization property given a number",
    pattern: /\borganization(?:Id)?\s*[:=]\s*\d+\b/i,
  },
  {
    name: "an OrganizationId variable given a number",
    pattern: /\bOrganizationId\s*=\s*\d/,
  },
  {
    name: "a constant named for an organization given a number",
    pattern: /\b[A-Z_]*ORGANIZATION[A-Z_]*\s*(?::[^=;]+)?=\s*\d/,
  },
];

describe("no organization id is made from a literal outside the tests", () => {
  const files = [...filesUnder(SOURCE_ROOT), ...filesUnder(SCRIPTS_ROOT)];

  it("reads the application's source and its scripts", () => {
    expect(files.length).toBeGreaterThan(300);
    expect(
      files.some((file) => file.endsWith("fallback-organization.ts")),
    ).toBe(true);
  });

  it.each(LITERAL_SPELLINGS)("holds no $name", ({ pattern }) => {
    const offending = files
      .filter((file) => pattern.test(codeOf(file)))
      .map((file) => path.relative(WEB_ROOT, file));

    expect(offending).toEqual([]);
  });

  it("can tell a literal from a use: the spellings match what they are written against", () => {
    const planted = [
      "const id = 2 as OrganizationId;",
      "const id = 2 as unknown as OrganizationId;",
      'const id = 2 as unknown as import("@lemnaria/persistence").OrganizationId;',
      "const id = <OrganizationId>2;",
      "const id = parseOrganizationId(2);",
      "const id = assertOrganizationId('2');",
      "import { LEMNARIA_ORGANIZATION } from './x';",
      "const ports = { organizationId: 2 };",
      "let organization = 2;",
      "const ORGANIZATION_FOR_JOBS = 2;",
    ];

    for (const line of planted) {
      expect(
        LITERAL_SPELLINGS.some(({ pattern }) => pattern.test(line)),
        line,
      ).toBe(true);
    }
    expect(
      LITERAL_SPELLINGS.some(({ pattern }) =>
        pattern.test(
          "const { id: organization } = await resolveRequestOrganization();",
        ),
      ),
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

function resolveImport(from: string, specifier: string): string | undefined {
  const base = specifier.startsWith("@/")
    ? path.join(SOURCE_ROOT, specifier.slice(2))
    : specifier.startsWith(".")
      ? path.resolve(path.dirname(from), specifier)
      : undefined;
  if (base === undefined) return undefined;
  return [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")].find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  );
}

/** Every file the entries import, directly or not, within the application's own source. */
function importClosureOf(entries: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const pending = [...entries];
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    const specifiers = [
      ...codeOf(file).matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g),
    ].map(([, specifier]) => specifier ?? "");
    for (const specifier of specifiers) {
      const resolved = resolveImport(file, specifier);
      if (resolved !== undefined) pending.push(resolved);
    }
  }
  return seen;
}

/** What a read of the request's host is spelled as: the resolvers and the header read itself. */
const HOST_READS =
  /\b(?:resolveRequestOrganization|requestOrganizationId|priceStoresOfRequest|organizationOfHeaders)\b|["']next\/headers["']/;

const sourceFile = (relative: string) => path.join(SOURCE_ROOT, relative);

const JOBS: readonly { name: string; entries: string[] }[] = [
  {
    name: "every cron route",
    entries: filesUnder(sourceFile("app/api/cron")),
  },
  {
    name: "the account mail that runs inside after()",
    entries: [
      sourceFile("lib/server/account/queue-account-mail.ts"),
      sourceFile("lib/server/account/password-changed-notice.ts"),
      sourceFile("lib/server/account/email-change-reverted-notice.ts"),
    ],
  },
  {
    name: "the digest's copy and the translation loader every job calls",
    entries: [
      sourceFile("lib/server/mail/staff-change-digest.ts"),
      sourceFile("lib/server/translations/effective-messages.ts"),
      sourceFile("lib/server/translations/translation-created-rows.ts"),
      sourceFile("lib/server/translations/translation-stores.ts"),
    ],
  },
];

describe("nothing a job runs reads the request's host", () => {
  it.each(JOBS)(
    "$name has no host read anywhere in its import closure",
    ({ entries }) => {
      const closure = importClosureOf(entries);
      const reading = [...closure]
        .filter((file) => HOST_READS.test(codeOf(file)))
        .map((file) => path.relative(WEB_ROOT, file));

      expect(closure.size).toBeGreaterThan(entries.length);
      expect(reading).toEqual([]);
    },
  );

  it("can see a host read: the closure walk reaches the one module that holds the resolvers", () => {
    const closure = importClosureOf([
      sourceFile("lib/server/price-stores-of-request.ts"),
    ]);

    expect([...closure].some((file) => HOST_READS.test(codeOf(file)))).toBe(
      true,
    );
  });

  it("sees the dashboard's name sources as host-reading, so a job that imported one would be named", () => {
    const closure = importClosureOf([
      sourceFile("price-dashboard/cabinet-list-source.ts"),
    ]);

    expect([...closure].some((file) => HOST_READS.test(codeOf(file)))).toBe(
      true,
    );
  });
});
