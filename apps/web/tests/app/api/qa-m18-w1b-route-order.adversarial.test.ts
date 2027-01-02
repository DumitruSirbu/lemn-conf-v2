import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * M18 W1b, QA: no function judges a limit before it has resolved the organization, read from the source of every file
 * under `src/app` and `src/lib/server` (the dynamic twin is `qa-m18-w1b-route-census.adversarial.test.ts`).
 *
 * A function that reaches both a judge and the resolver must reach the resolver first; a route handler that reaches a
 * judge must reach the resolver at all, since a route owns the resolving (ADR 0197 decision 6) and has no organization
 * to be handed. A function in `src/lib/server` that calls a judge and no resolver is handed its organization, and its
 * callers are the routes the first rule reads.
 */

const SRC = join(import.meta.dirname, "..", "..", "..", "src");
const JUDGE_MODULE =
  /@\/lib\/server\/(?:rate-limit\/(?:judge-[a-z-]+|limits-unless-exempt|page-limit-response|enforce-rate-limit)|csp\/judge-csp-report)/;
const RESOLVER_CALL =
  /\b(?:readRouteOrganization|readDesignRouteOrganization|readPresetRouteOrganization|resolveRequestOrganization|organizationOfReport|admitPaymentRoute)\(/;
const IMPORT_FROM_JUDGE_MODULE = new RegExp(
  `import\\s*(?:type\\s*)?\\{([^}]*)\\}\\s*from\\s*"(${JUDGE_MODULE.source})"`,
  "g",
);
const HTTP_HANDLER_HEAD =
  /^(?:export\s+)?async\s+function\s+(?:GET|POST|PUT|PATCH|DELETE|HEAD)\b/;
/** A helper of a route that is handed its organization names it in its parameters, before its body begins. */
const NAMES_AN_ORGANIZATION_PARAMETER =
  /^[^{]*\([^)]*\borganization\s*[:,}]|^[^{]*\(\s*\{[^}]*\borganization\b/;
/** Plain functions and the arrow functions a module binds to a name. */
const FUNCTION_START =
  /\n(?:export\s+)?(?:async\s+)?function\s+\w+|\n(?:export\s+)?const\s+\w+\s*=\s*(?:async\s*)?\(/g;

interface Violation {
  readonly file: string;
  readonly functionHead: string;
  readonly problem: "judge-before-resolver" | "judge-without-resolver";
}

function judgeNamesImportedBy(source: string): string[] {
  return [...source.matchAll(IMPORT_FROM_JUDGE_MODULE)].flatMap(([, names]) =>
    (names ?? "")
      .split(",")
      .map((entry) => entry.trim().replace(/^type\s+/, ""))
      .filter((name) => name !== "" && !startsLikeATypeName(name))
      .map((name) => name.split(/\s+as\s+/).pop() ?? name),
  );
}

function startsLikeATypeName(name: string): boolean {
  return /^[A-Z]/.test(name);
}

function functionsOf(source: string): { head: string; body: string }[] {
  const starts = [...source.matchAll(FUNCTION_START)].map(
    (match) => match.index,
  );
  return starts.map((start, index) => {
    const body = source.slice(start, starts[index + 1] ?? source.length);
    return { head: body.trim().split("\n")[0] ?? "", body };
  });
}

function firstCallIndex(body: string, names: readonly string[]): number {
  const indexes = names
    .map((name) => body.search(new RegExp(`\\b${name}\\(`)))
    .filter((index) => index >= 0);
  return indexes.length === 0 ? -1 : Math.min(...indexes);
}

/** What a file's functions get wrong, read from its source alone. `isRoute` adds the rule that a handler resolves. */
function violationsIn(
  file: string,
  source: string,
  isRoute: boolean,
): Violation[] {
  const judges = judgeNamesImportedBy(source);
  if (judges.length === 0) return [];
  return functionsOf(source).flatMap(({ head, body }): Violation[] => {
    const judgeAt = firstCallIndex(body, judges);
    if (judgeAt < 0) return [];
    const resolverAt = body.search(RESOLVER_CALL);
    if (resolverAt >= 0 && resolverAt < judgeAt) return [];
    if (resolverAt >= 0) {
      return [{ file, functionHead: head, problem: "judge-before-resolver" }];
    }
    const isHandedItsOrganization =
      !HTTP_HANDLER_HEAD.test(head) &&
      NAMES_AN_ORGANIZATION_PARAMETER.test(body);
    return isRoute && !isHandedItsOrganization
      ? [{ file, functionHead: head, problem: "judge-without-resolver" }]
      : [];
  });
}

function sourceFilesUnder(directory: string): string[] {
  return readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((entry) => /\.tsx?$/.test(entry))
    .map((entry) => join(directory, entry));
}

const APP_FILES = sourceFilesUnder(join(SRC, "app"));
const SERVER_FILES = sourceFilesUnder(join(SRC, "lib", "server")).filter(
  (file) => !file.includes(`${sep}rate-limit${sep}`),
);

function violationsOfFiles(files: readonly string[]): Violation[] {
  return files.flatMap((file) =>
    violationsIn(
      relative(SRC, file),
      readFileSync(file, "utf8"),
      file.endsWith(`${sep}route.ts`),
    ),
  );
}

describe("the order of resolving and judging, read from the source", () => {
  it("catches a handler that judges before it resolves, and one that judges without resolving", () => {
    const judgeFirst = `
import { judgeAccountBlock } from "@/lib/server/rate-limit/judge-account-request";
import { readRouteOrganization } from "@/lib/server/account/route-organization";
export async function POST(request) {
  const blocked = await judgeAccountBlock({ organization: 2, purpose: "login", headers: request.headers });
  const requested = await readRouteOrganization("login");
  return blocked;
}
`;
    const noResolver = `
import { refusalOfReadLimit } from "@/lib/server/rate-limit/judge-read-request";
export async function GET(request) {
  return refusalOfReadLimit(2, request.headers);
}
`;
    const resolvesFirst = `
import { refusalOfReadLimit } from "@/lib/server/rate-limit/judge-read-request";
export async function GET(request) {
  const requested = await readRouteOrganization("kitchens");
  return refusalOfReadLimit(requested.organization, request.headers);
}
`;

    const admitsFirst = `
import { judgeAccountSubject } from "@/lib/server/rate-limit/judge-account-request";
export async function POST(request) {
  const admission = await admitPaymentRoute();
  return judgeAccountSubject({ organization: admission.organization, purpose: "payment-checkout" });
}
`;

    expect(violationsIn("planted-d.ts", admitsFirst, true)).toEqual([]);
    expect(violationsIn("planted-a.ts", judgeFirst, true)).toMatchObject([
      { problem: "judge-before-resolver" },
    ]);
    expect(violationsIn("planted-b.ts", noResolver, true)).toMatchObject([
      { problem: "judge-without-resolver" },
    ]);
    expect(violationsIn("planted-c.ts", resolvesFirst, true)).toEqual([]);
  });

  it("finds the judges the routes import, so the census is not an empty one", () => {
    const routesWithAJudge = APP_FILES.filter(
      (file) =>
        file.endsWith(`${sep}route.ts`) &&
        judgeNamesImportedBy(readFileSync(file, "utf8")).length > 0,
    );

    expect(routesWithAJudge.length).toBeGreaterThanOrEqual(19);
  });

  it("has every route handler resolve the organization before it judges any limit", () => {
    expect(violationsOfFiles(APP_FILES)).toEqual([]);
  });

  it("has no function of the server's own code judge before it resolves, wherever it does both", () => {
    expect(violationsOfFiles(SERVER_FILES)).toEqual([]);
  });
});
