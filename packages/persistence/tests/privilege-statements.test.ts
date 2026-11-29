import { describe, expect, it } from "vitest";

import {
  grantStatementsOf,
  privilegeStatementsOf,
  revokeStatementsOf,
} from "./support/privilege-statements.js";

describe("privilegeStatementsOf", () => {
  it.each([
    [
      "a lower-case grant in an sql fence",
      "```sql\ngrant update (preset_id) on table public.preset_working_copies to app_designs;\n```",
    ],
    [
      "an indented grant in a bash fence",
      "```bash\n  GRANT DELETE ON TABLE public.preset_working_copies TO app_designs;\n```",
    ],
    [
      "a grant whose keywords are split over lines",
      "```psql\nGrant\nselect on table public.preset_working_copies to public;\n```",
    ],
    [
      "alter default privileges",
      "```sql\nALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO app_designs;\n```",
    ],
    [
      "a revoke",
      "```sql\nrevoke insert (created_at) on table public.preset_working_copies from app_designs;\n```",
    ],
    [
      "a grant in a comment line",
      "-- GRANT SELECT ON TABLE public.preset_working_copies TO app_designs;",
    ],
  ])("finds %s", (_name, text) => {
    expect(privilegeStatementsOf(text)).toHaveLength(1);
  });

  it("returns a statement on one line, whatever its spacing", () => {
    expect(
      privilegeStatementsOf("GRANT  SELECT\n  ON TABLE t   TO  app_designs;"),
    ).toEqual(["GRANT SELECT ON TABLE t TO app_designs;"]);
  });

  it("finds nothing in prose that names a privilege in backticks", () => {
    expect(
      privilegeStatementsOf("Never grant `INSERT (created_at)` or `DELETE`."),
    ).toEqual([]);
  });
});

describe("grantStatementsOf and revokeStatementsOf", () => {
  const GRANT = "GRANT DELETE ON TABLE public.presets TO app_designs;";
  const REVOKE = "REVOKE DELETE ON TABLE public.presets FROM app_designs;";
  const RUNBOOK_FENCES = `\`\`\`sql\n${GRANT}\n\`\`\`\n\nThe rollback:\n\n\`\`\`sql\n${REVOKE}\n\`\`\`\n`;

  it("tells the grant from the revoke that undoes it, each exactly as written", () => {
    expect(grantStatementsOf(RUNBOOK_FENCES)).toEqual([GRANT]);
    expect(revokeStatementsOf(RUNBOOK_FENCES)).toEqual([REVOKE]);
  });

  it("finds an alter default privileges in neither, so a test that wants no grant still sees it in privilegeStatementsOf", () => {
    const text =
      "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO app_designs;";

    expect(grantStatementsOf(text)).toEqual([]);
    expect(revokeStatementsOf(text)).toEqual([]);
    expect(privilegeStatementsOf(text)).toHaveLength(1);
  });

  it("finds a statement written in lower case or split over lines", () => {
    expect(
      grantStatementsOf(
        "grant\n  delete on table public.presets to app_designs;",
      ),
    ).toEqual(["grant delete on table public.presets to app_designs;"]);
    expect(
      revokeStatementsOf(
        "revoke delete on table public.presets from app_designs;",
      ),
    ).toHaveLength(1);
  });

  it("counts a statement quoted inline in prose, which is why a section keeps each one in a fence only", () => {
    const inline = `Run \`${GRANT}\` and, to undo it, \`${REVOKE}\`.`;

    expect(grantStatementsOf(inline)).toEqual([GRANT]);
    expect(revokeStatementsOf(inline)).toEqual([REVOKE]);
  });
});
