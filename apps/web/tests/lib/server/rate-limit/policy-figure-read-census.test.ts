import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";

const SOURCE_ROOT = join(import.meta.dirname, "../../../../src");
const THE_SEAM = join("lib", "server", "rate-limit", "limit-policy.ts");
const RATE_LIMIT_DIRECTORY = join("lib", "server", "rate-limit");
const FIGURE = "figure";
const FIGURE_CONSTANT_SUFFIX = "_FIGURE";

/**
 * Whether the text reads a policy's figure, by what the syntax says and not by what a type says: a member called
 * `figure` (`x.figure`, `x["figure"]`, and `{ figure }` or `{ figure: renamed }` taken apart from a value), or a
 * default's constant (`MINT_DAILY_FIGURE`), which skips the organization's override as surely as a member does. Writing
 * a member (`{ figure: 3 }`) or naming a parameter `figure` is not a read.
 */
function readsAFigure(text: string): boolean {
  const file = ts.createSourceFile(
    "scanned.ts",
    text,
    ts.ScriptTarget.Latest,
    true,
  );
  let found = false;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (isFigureRead(node)) found = true;
    else ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function isFigureRead(node: ts.Node): boolean {
  if (ts.isIdentifier(node)) return node.text.endsWith(FIGURE_CONSTANT_SUFFIX);
  if (ts.isPropertyAccessExpression(node)) return node.name.text === FIGURE;
  if (ts.isElementAccessExpression(node)) {
    return (
      ts.isStringLiteralLike(node.argumentExpression) &&
      node.argumentExpression.text === FIGURE
    );
  }
  return ts.isBindingElement(node) && isFigureOfObjectPattern(node);
}

function isFigureOfObjectPattern(element: ts.BindingElement): boolean {
  if (!ts.isObjectBindingPattern(element.parent)) return false;
  const member = element.propertyName ?? element.name;
  return (
    (ts.isIdentifier(member) || ts.isStringLiteralLike(member)) &&
    member.text === FIGURE
  );
}

/** Whether the file is the limiter's: it sits in the rate-limit directory or imports a module from it. */
function isOfTheLimiter(path: string, text: string): boolean {
  return (
    path.startsWith(RATE_LIMIT_DIRECTORY) ||
    /from\s+["'][^"']*\/rate-limit\//.test(text)
  );
}

/** Paths, relative to `root`, of the limiter's files other than the seam that read a figure. */
function filesReadingAFigureOutsideTheSeam(root: string): string[] {
  return readdirSync(root, { recursive: true })
    .map(String)
    .filter((path) => /\.(?:ts|tsx|mts|cts)$/.test(path))
    .filter((path) => path !== THE_SEAM)
    .filter((path) => {
      const text = readFileSync(join(root, path), "utf8");
      return isOfTheLimiter(path, text) && readsAFigure(text);
    });
}

describe("what reads a policy's figure", () => {
  it.each([
    "const limit = request.policy.figure;",
    "const limit = policy?.figure;",
    'const limit = policy["figure"];',
    "const { figure } = policy;",
    "const { figure: allowed } = policy;",
    "function judge({ policy: { figure } }: Judgement) { return figure; }",
    "if (count <= policy.figure) return ALLOWED;",
    "const limit = MINT_DAILY_FIGURE;",
    'import { MINT_DAILY_FIGURE } from "@/lib/server/rate-limit/limit-policy";',
    "store.totalsOfWindow(day, READS_PER_BLOCK_FIGURE);",
  ])("reads source: the scan recognises %s", (text) => {
    expect(readsAFigure(text)).toBe(true);
  });

  it.each([
    "const limit = effectiveFigureOf(policy, organization);",
    "const policy = { name, figure: 20, window };",
    "function show(figure: number) { return String(figure); }",
    "const label = 'the figure';",
    "// request.policy.figure in a comment",
    "const { name, window } = policy;",
    "const FIGURE_OF_THE_DAY = effectiveFigureOf(policy, organization);",
    "// MINT_DAILY_FIGURE in a comment",
  ])("reads source: the scan passes %s", (text) => {
    expect(readsAFigure(text)).toBe(false);
  });
});

describe("the limiter's files read a policy's figure through the seam alone (T-2, the census)", () => {
  const plantedRoots: string[] = [];

  afterEach(() => {
    for (const root of plantedRoots.splice(0))
      rmSync(root, { recursive: true });
  });

  function plantedTree(files: Readonly<Record<string, string>>): string {
    const root = mkdtempSync(join(tmpdir(), "figure-census-"));
    plantedRoots.push(root);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return root;
  }

  it("names a planted judge or prune that reads a figure or its constant itself, and the seam's own file is not named", () => {
    const root = plantedTree({
      [THE_SEAM]: "export const own = (policy: P) => policy.figure;",
      [join(RATE_LIMIT_DIRECTORY, "judge-planted.ts")]:
        "export const limit = (r: R) => r.policy.figure;",
      [join(RATE_LIMIT_DIRECTORY, "prune-planted.ts")]:
        'import { MINT_DAILY_FIGURE } from "./limit-policy";\nexport const day = MINT_DAILY_FIGURE;',
      [join(RATE_LIMIT_DIRECTORY, "judge-honest.ts")]:
        "export const limit = (r: R) => effectiveFigureOf(r.policy, r.organization);",
      [join("app", "api", "planted", "route.ts")]:
        'import { x } from "@/lib/server/rate-limit/enforce-rate-limit";\nexport const y = x.policy.figure;',
      [join("settings", "unrelated.tsx")]: "export const z = view.figure;",
    });

    expect(filesReadingAFigureOutsideTheSeam(root).sort()).toEqual([
      join("app", "api", "planted", "route.ts"),
      join(RATE_LIMIT_DIRECTORY, "judge-planted.ts"),
      join(RATE_LIMIT_DIRECTORY, "prune-planted.ts"),
    ]);
  });

  it("finds no file under apps/web/src that reads a figure outside the seam", () => {
    const scanned = readdirSync(SOURCE_ROOT, { recursive: true })
      .map(String)
      .filter((path) => path.startsWith(RATE_LIMIT_DIRECTORY));

    expect(scanned.length).toBeGreaterThanOrEqual(20);
    expect(readFileSync(join(SOURCE_ROOT, THE_SEAM), "utf8")).toContain(
      "policy.figure",
    );
    expect(filesReadingAFigureOutsideTheSeam(SOURCE_ROOT)).toEqual([]);
  });
});
