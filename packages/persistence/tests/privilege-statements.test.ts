import { describe, expect, it } from "vitest";

import { privilegeStatementsOf } from "./support/privilege-statements.js";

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
