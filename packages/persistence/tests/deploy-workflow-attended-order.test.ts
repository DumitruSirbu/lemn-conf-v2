import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * M18 W8b-13: the pending half of ADR 0096 decision 5 is only a refusal if it runs after the ledger is readable and
 * before `Migrate`, with nothing that lets a red through. Text, because the workflow cannot be run offline.
 */

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPOSITORY_ROOT = resolve(PACKAGE_ROOT, "../..");

const STATIC_STEP = "Refuse a migration that needs an operator";
const READ_BACK_STEP = "Read the schema back before migrating";
const PENDING_STEP = "Refuse a pending migration that needs an operator";
const MIGRATE_STEP = "Migrate";
const GATE_STEP = "Verify by reading the schema back";

interface WorkflowStep {
  readonly name: string;
  readonly body: string;
}

/** Comment lines are dropped first, so a step named only in prose cannot satisfy an ordering check. */
function stepsOfDeployWorkflow(): WorkflowStep[] {
  const workflow = readFileSync(
    resolve(REPOSITORY_ROOT, ".github/workflows/deploy.yml"),
    "utf8",
  )
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");
  return workflow
    .split(/^ {6}- name: /m)
    .slice(1)
    .map((block) => ({ name: block.split("\n")[0] ?? "", body: block }));
}

function stepNamed(name: string): WorkflowStep {
  const found = stepsOfDeployWorkflow().find((step) => step.name === name);
  if (found === undefined) throw new Error(`deploy.yml has no step "${name}"`);
  return found;
}

function positionOf(name: string): number {
  return stepsOfDeployWorkflow().findIndex((step) => step.name === name);
}

describe("deploy.yml, the attended-pending step", () => {
  it("runs the static check, the read-back, the pending check, Migrate and the gate, in that order", () => {
    const ordered = [
      STATIC_STEP,
      READ_BACK_STEP,
      PENDING_STEP,
      MIGRATE_STEP,
      GATE_STEP,
    ].map(positionOf);

    expect(ordered.every((position) => position >= 0)).toBe(true);
    expect(ordered).toEqual([...ordered].sort((a, b) => a - b));
  });

  it("sits directly after the read-back and directly before Migrate", () => {
    const names = stepsOfDeployWorkflow().map((step) => step.name);
    const at = names.indexOf(PENDING_STEP);

    expect(names[at - 1]).toBe(READ_BACK_STEP);
    expect(names[at + 1]).toBe(MIGRATE_STEP);
  });

  it("runs migrate:attended-pending-check for the target environment", () => {
    expect(stepNamed(PENDING_STEP).body).toMatch(
      /^ {8}run: pnpm --filter @lemnaria\/persistence run migrate:attended-pending-check "\$TARGET_ENVIRONMENT"$/m,
    );
  });

  it("has no continue-on-error, no if and no swallowed exit status, so a red stops the run", () => {
    const { body } = stepNamed(PENDING_STEP);

    expect(body).not.toMatch(/continue-on-error/);
    expect(body).not.toMatch(/^ {8}if:/m);
    expect(body).not.toMatch(/\|\|\s*true/);
  });

  it("leaves the static check where it was: right after the credential assertion, unconditional, in the same form", () => {
    const names = stepsOfDeployWorkflow().map((step) => step.name);
    const at = names.indexOf(STATIC_STEP);

    expect(names[at - 1]).toBe("Assert the migration credential is present");
    expect(stepNamed(STATIC_STEP).body).toMatch(
      /^ {8}run: pnpm --filter @lemnaria\/persistence run migrate:unattended-check$/m,
    );
    expect(stepNamed(STATIC_STEP).body).not.toMatch(
      /continue-on-error|^ {8}if:/m,
    );
  });

  it("names a package script that exists and runs the pending check's source file", () => {
    const manifest = JSON.parse(
      readFileSync(resolve(PACKAGE_ROOT, "package.json"), "utf8"),
    ) as { scripts: Record<string, string> };

    expect(manifest.scripts["migrate:attended-pending-check"]).toBe(
      "tsx src/attended-pending-check.ts",
    );
  });
});
