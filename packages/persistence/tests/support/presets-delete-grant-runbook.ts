import { readFileSync } from "node:fs";

import { expect } from "vitest";

/** The runbook that holds the `DELETE` grant on `presets`, and the one section the grant's tests read. */
export const RUNBOOK = readFileSync(
  new URL(
    "../../../../docs/runbooks/applying-a-table-migration-and-its-application-role-grant.md",
    import.meta.url,
  ),
  "utf8",
);

export const SECTION_OPENING =
  "## Granting DELETE on presets (M13 W6a; no migration)";
export const GRANT = "GRANT DELETE ON TABLE public.presets TO app_designs;";
export const REVOKE = "REVOKE DELETE ON TABLE public.presets FROM app_designs;";

/** The section as written, from its heading to the next `## ` heading. */
export function theSection(): string {
  const start = RUNBOOK.indexOf(SECTION_OPENING);
  expect(start, "the runbook has a section for the grant").toBeGreaterThan(-1);
  const end = RUNBOOK.indexOf("\n## ", start + 1);
  return RUNBOOK.slice(start, end === -1 ? undefined : end);
}
