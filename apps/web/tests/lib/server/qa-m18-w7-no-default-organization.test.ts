import { readFileSync } from "node:fs";
import { join, relative } from "node:path";

import ts from "typescript";
import { describe, expect, it } from "vitest";

import { filesUnder } from "../../support/files-under";

/**
 * M18 W7 QA probe 5, third clause: "It never defaults to 2". No source module mints an organization id from a number or
 * names a default, a fallback or a "Lemnaria" organization, whether in the failure-path resolution
 * (`organization-of-failed-request.ts`, `answerUnavailableOnFailureOfRequest`), a job, a line or a store getter. Read from
 * the syntax tree over `apps/web/src` and `packages/persistence/src`, so a comment that says "organization 2" is not a
 * finding. The persistence package's in-memory doubles are left out. The one place the number 2 is allowed to be an organization is the database (the `default 2` of `0035` and the
 * fallback mapping of `organization_domains`), which is SQL, not a module.
 */
const REPOSITORY_ROOT = join(import.meta.dirname, "..", "..", "..", "..", "..");
const SCANNED_ROOTS = [
  join(REPOSITORY_ROOT, "apps", "web", "src"),
  join(REPOSITORY_ROOT, "packages", "persistence", "src"),
] as const;
const ORGANIZATION_CALLEES: ReadonlySet<string> = new Set([
  "assertOrganizationId",
  "openScopedExecutor",
  "openJobScopedExecutor",
  "getRepository",
  "getPriceStores",
  "getTranslationStore",
  "organizationIdOf",
]);
const DEFAULT_NAME =
  /^(LEMNARIA|DEFAULT|FALLBACK)[_A-Z]*ORG(ANIZATION)?[_A-Z]*$/i;
const ORGANIZATION_NAME = /organization/i;
/** A table whose name holds the word: a number given under it is a count of its rows, never an organization. */
const ORGANIZATION_SETTINGS_TABLE = "organization_settings";
/** The least id a sign-up may be given: a bound that refuses organizations 1 and 2, held to that use by a case below. */
const NEW_ORGANIZATION_FLOOR = "FIRST_NEW_ORGANIZATION_ID";
const NEW_ORGANIZATION_FLOOR_FILE =
  "packages/persistence/src/neon-provisioning-store.ts";

interface Finding {
  readonly line: number;
  readonly why: string;
}

function isNumber(node: ts.Node): node is ts.NumericLiteral {
  return ts.isNumericLiteral(node);
}

function findingsIn(fileName: string, source: string): readonly Finding[] {
  const tree = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
  );
  const found: Finding[] = [];
  const note = (node: ts.Node, why: string): void => {
    found.push({
      line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
      why,
    });
  };
  const visit = (node: ts.Node): void => {
    if (isNumber(node)) noteNumberIfAnOrganization(node, note);
    if (ts.isIdentifier(node) && DEFAULT_NAME.test(node.text)) {
      note(node, `names a default organization (${node.text})`);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function noteNumberIfAnOrganization(
  literal: ts.NumericLiteral,
  note: (node: ts.Node, why: string) => void,
): void {
  const parent = literal.parent;
  if (
    ts.isAsExpression(parent) &&
    parent.type.getText().includes("OrganizationId")
  ) {
    note(literal, "a number cast to OrganizationId");
  }
  if (
    ts.isTypeAssertionExpression(parent) &&
    parent.type.getText().includes("OrganizationId")
  ) {
    note(literal, "a number asserted as OrganizationId");
  }
  if (
    ts.isPropertyAssignment(parent) &&
    parent.name.getText() !== ORGANIZATION_SETTINGS_TABLE &&
    ORGANIZATION_NAME.test(parent.name.getText())
  ) {
    note(literal, `a number given as ${parent.name.getText()}`);
  }
  if (
    ts.isVariableDeclaration(parent) &&
    !isNewOrganizationFloor(parent) &&
    ORGANIZATION_NAME.test(parent.name.getText())
  ) {
    note(literal, `a number held as ${parent.name.getText()}`);
  }
  if (ts.isBinaryExpression(parent) && isDefaultingOperator(parent)) {
    const receiver = receiverOf(parent);
    if (parent.right === literal && ORGANIZATION_NAME.test(receiver)) {
      note(literal, `${receiver} defaults to a number`);
    }
  }
  if (ts.isCallExpression(parent) && ts.isIdentifier(parent.expression)) {
    if (
      ORGANIZATION_CALLEES.has(parent.expression.text) &&
      parent.arguments[0] === literal
    ) {
      note(literal, `${parent.expression.text}(<a number>)`);
    }
  }
}

function isNewOrganizationFloor(declaration: ts.VariableDeclaration): boolean {
  return (
    declaration.name.getText() === NEW_ORGANIZATION_FLOOR &&
    declaration
      .getSourceFile()
      .fileName.endsWith(join(NEW_ORGANIZATION_FLOOR_FILE))
  );
}

/** What a defaulting expression is given to, or its own left side: `organization = a ?? 2` and `a ?? 2` as `organization`. */
function receiverOf(expression: ts.BinaryExpression): string {
  const holder = expression.parent;
  if (ts.isVariableDeclaration(holder)) return holder.name.getText();
  if (ts.isPropertyAssignment(holder)) return holder.name.getText();
  if (ts.isBinaryExpression(holder) && isDefaultingOperator(holder)) {
    return holder.left.getText();
  }
  return expression.left.getText();
}

function isDefaultingOperator(expression: ts.BinaryExpression): boolean {
  return [
    ts.SyntaxKind.QuestionQuestionToken,
    ts.SyntaxKind.BarBarToken,
    ts.SyntaxKind.EqualsToken,
    ts.SyntaxKind.QuestionQuestionEqualsToken,
    ts.SyntaxKind.BarBarEqualsToken,
  ].includes(expression.operatorToken.kind);
}

/** The persistence package's in-memory doubles (`fake-*.ts`) model the database's fallback mapping on purpose. */
const TEST_DOUBLE_FILE = /(^|[\\/])fake-[^\\/]*\.ts$/;

const scanned = SCANNED_ROOTS.flatMap((root) =>
  filesUnder(root).filter(
    (file) => !file.endsWith(".d.ts") && !TEST_DOUBLE_FILE.test(file),
  ),
);

describe("no source module defaults an organization to a number (probe 5)", () => {
  it("scans both source trees, so a clean answer is not an empty scan", () => {
    expect(scanned.length).toBeGreaterThan(500);
  });

  it("finds no organization minted from a number, defaulted to one, or named as a default", () => {
    const offending = scanned.flatMap((file) =>
      findingsIn(file, readFileSync(file, "utf8")).map(
        ({ line, why }) =>
          `${relative(REPOSITORY_ROOT, file)}:${String(line)} ${why}`,
      ),
    );

    expect(offending).toEqual([]);
  });

  it("uses the least id of a new organization to refuse a smaller one, and for nothing else", () => {
    const usesByFile = scanned.flatMap((file) => {
      const lines = readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => line.includes(NEW_ORGANIZATION_FLOOR))
        .map((line) => line.trim());
      return lines.length === 0
        ? []
        : [{ file: relative(REPOSITORY_ROOT, file), lines }];
    });

    expect(usesByFile).toEqual([
      {
        file: join(NEW_ORGANIZATION_FLOOR_FILE),
        lines: [
          `const ${NEW_ORGANIZATION_FLOOR} = 3;`,
          `if (id < ${NEW_ORGANIZATION_FLOOR}) {`,
        ],
      },
    ]);
  });

  it("finds no `LEMNARIA`-named organization constant in any source module", () => {
    const named = scanned.filter((file) =>
      /\bLEMNARIA[_A-Z]*ORG(ANIZATION)?[_A-Z]*\b/.test(
        readFileSync(file, "utf8"),
      ),
    );

    expect(named.map((file) => relative(REPOSITORY_ROOT, file))).toEqual([]);
  });
});

describe("control: the scan sees each way of defaulting to organization 2", () => {
  it.each([
    ["a cast", "const a = 2 as OrganizationId;"],
    ["an angle-bracket assertion", "const a = <OrganizationId>2;"],
    ["a property", "const line = { event: 'x', organizationId: 2 };"],
    ["a column's name", "const row = { organization_id: 2 };"],
    ["a variable", "const organizationId = 2;"],
    [
      "the new organizations' floor, in a module that is not the provisioning store",
      `const ${NEW_ORGANIZATION_FLOOR} = 3;`,
    ],
    [
      "a nullish default",
      "const id = resolved ?? 2; const organization = found ?? 2;",
    ],
    ["an or-default", "organization = found || 2;"],
    ["an opener's argument", "openJobScopedExecutor(2);"],
    ["a named default", "export const DEFAULT_ORGANIZATION_ID = 7;"],
    ["a fallback name", "const FALLBACK_ORGANIZATION = load();"],
    ["a LEMNARIA name", "const LEMNARIA_ORGANIZATION = load();"],
  ])("flags a planted module with %s", (_name, source) => {
    expect(findingsIn("planted.ts", source).length).toBeGreaterThan(0);
  });

  it.each([
    [
      "a comment",
      "// the default organization 2 is the database's\nconst a = 1;",
    ],
    [
      "an organization read from a variable",
      "const line = { organizationId, count: 2 };",
    ],
    ["a count of two", "const organizations = list.slice(0, 2);"],
    ["a string", "const a = 'organization 2';"],
    [
      "a count under the settings table's name",
      "const counts = { organization_settings: 0 };",
    ],
  ])("does not flag a planted module with only %s", (_name, source) => {
    expect(findingsIn("planted.ts", source)).toEqual([]);
  });
});
