import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { readMigrationFiles } from "../src/migration-files.js";
import { executableStatementsOf } from "../src/migration-safety.js";
import { DELETE_NOT_GRANTED_SKIP_REASON } from "./support/presets-delete-grant.js";
import {
  GRANT,
  REVOKE,
  RUNBOOK,
  theSection,
} from "./support/presets-delete-grant-runbook.js";
import {
  grantStatementsOf,
  privilegeStatementsOf,
  revokeStatementsOf,
} from "./support/privilege-statements.js";

/** The runbook section for the `DELETE` grant on `presets`, read as text: no migration carries the grant. */
const PRIVILEGE_TEST = readFileSync(
  new URL("./application-role-privileges.test.ts", import.meta.url),
  "utf8",
).replace(/\s+/g, " ");

function section(): string {
  return theSection().replace(/\s+/g, " ");
}

describe("the runbook section for the DELETE grant on presets", () => {
  it("prescribes exactly one grant, DELETE on public.presets to app_designs, and exactly one revoke that undoes it", () => {
    expect(privilegeStatementsOf(theSection())).toEqual([GRANT, REVOKE]);
    expect(grantStatementsOf(theSection())).toEqual([GRANT]);
    expect(revokeStatementsOf(theSection())).toEqual([REVOKE]);
  });

  it("puts the grant and the revoke on one line each, because the owner copies them line by line", () => {
    expect(theSection()).toContain(`\n  ${GRANT}\n`);
    expect(theSection()).toContain(`\n  ${REVOKE}\n`);
  });

  it("names what is never granted: TRUNCATE, ALL, a grant option, anything to PUBLIC and anything on preset_working_copies", () => {
    expect(section()).toContain(
      "**Never granted:** `TRUNCATE`, `ALL`, a grant option (`WITH GRANT OPTION`), anything to `PUBLIC`, and anything on `preset_working_copies`.",
    );
  });

  it("runs the probes before the grant, and again after it, with only delete on presets true", () => {
    const text = section();

    for (const probe of [
      "has_table_privilege('app_designs', 'public.presets', 'DELETE')",
      "has_table_privilege('app_designs', 'public.presets', 'DELETE WITH GRANT OPTION')",
      "has_table_privilege('app_designs', 'public.presets', 'TRUNCATE')",
      "has_table_privilege('app_designs', 'public.preset_working_copies', 'DELETE')",
    ]) {
      expect(text, probe).toContain(probe);
    }
    expect(text).toContain("Expect `held = false` on every row before step 4");
    expect(text).toContain("only `delete on presets` reads true");
  });

  it("probes the table-level PUBLIC grants, expecting 0 before and after the grant", () => {
    const text = section();

    expect(text).toContain(
      "from pg_class c cross join lateral aclexplode(c.relacl) a where c.oid = 'public.presets'::regclass and a.grantee = 0;",
    );
    expect(text).toContain("**Expect 0**, before and after step 4");
  });

  it("runs every probe again after the revoke, expecting false and a PUBLIC count of 0", () => {
    expect(section()).toContain(
      "**Run every probe above again after the revoke: all read false, and the `PUBLIC` count reads 0.**",
    );
  });

  it("starts with preview, reads pg_default_acl without taking it for evidence about presets, and keeps the rollout order", () => {
    const text = section();

    expect(text).toContain("preview first, then production");
    expect(text).toContain("read `pg_default_acl`");
    expect(text).toContain("it is no evidence about `presets`");
    expect(text).toMatch(/\*\*After\*\* W6a's privilege-test change/);
    expect(text).toMatch(/Do not use `\.github\/workflows\/deploy\.yml`/);
  });

  it("opens the window immediately before W6d deploys on each environment, and not earlier (ADR 0008)", () => {
    const text = section();

    expect(text).toMatch(
      /\*\*Immediately before\*\* W6d deploys on that environment, and \*\*not earlier\*\* \(least privilege, ADR 0008/,
    );
    expect(text).not.toMatch(/\*\*Before\*\* W6d deploys/);
  });

  it("says the delete fails closed without the grant: 42501, then unavailable, then 503, and nothing deleted", () => {
    expect(section()).toContain(
      "SQLSTATE 42501 becomes `unavailable`, the route answers 503, and nothing is deleted",
    );
  });

  it("quotes the reached-database line and requires the batch arm to have run and passed, not skipped, with the skip reason it prints", () => {
    const text = section();

    expect(text).toContain('`reached database "…" as role "…"`');
    expect(text).toContain("It must have run and passed. A skip");
    expect(text).toContain(`*"${DELETE_NOT_GRANTED_SKIP_REASON}"*`);
  });

  it("names the three privilege-test arms by the titles the privilege test really has", () => {
    const text = section();
    const titles = [
      "holds exactly select on public.presets or exactly delete and select, never truncate, and has the server agree with the catalog about a delete, once it exists",
      "can have the staff preset store's delete of a preset with its audit row planned, once DELETE on presets is granted",
      "effectively holds select on public.presets, insert on exactly eleven named columns and not on created_at or status, update on exactly the columns the applied migrations grant, nothing through PUBLIC, and has a delete planned only where the owner has granted it, once it exists",
    ];

    for (const title of titles) {
      expect(text, title).toContain(title);
      expect(PRIVILEGE_TEST, title).toContain(title);
    }
  });

  it("names the old lines it supersedes in the 0011, 0031 and 0032 sections, and the 0031 note it corrects", () => {
    const text = section();

    expect(text).toContain("What this section supersedes");
    for (const migration of ["`0011`", "`0031`", "`0032`"]) {
      expect(text, migration).toContain(`the ${migration} section's`);
    }
    expect(text).toContain("It is corrected in place");
  });

  it("names its residuals: W6-R2, a console recipe that commits only on exactly one row, the inert binding and the restore", () => {
    const text = section();

    expect(text).toContain(
      "A leaked application credential can empty the library",
    );
    expect(text).toContain("(plan W6-R2)");
    expect(theSection()).toContain(
      "  begin;\n  delete from presets where id = '<the preset id>' returning id;\n",
    );
    expect(text).toContain(
      "Check that **exactly one row** came back. Only then run `commit;`.",
    );
    expect(text).toContain("writes **no audit row** and leaves a **gap**");
    expect(text).toContain("A binding to a deleted preset stays");
    expect(text).toContain(
      "A restore of an export re-inserts what was deleted since it",
    );
  });

  it("is followed by the section it was placed before, so the section's end is not the file's", () => {
    expect(
      RUNBOOK.indexOf("\n## Why step 5 names the application role"),
    ).toBeGreaterThan(RUNBOOK.indexOf("## Granting DELETE on presets"));
  });
});

describe("the superseded lines of the 0011, 0031 and 0032 sections", () => {
  const POINTER = 'see "Granting DELETE on presets (M13 W6a; no migration)"';
  const text = () => RUNBOOK.replace(/\s+/g, " ");

  it("each carry a dated pointer to the section that supersedes them", () => {
    const pointers = text().split("Superseded").length - 1;

    expect(pointers).toBeGreaterThanOrEqual(8);
    expect(text()).toContain(
      `*(Superseded for \`DELETE\` on 2026-11-16: ${POINTER} below.)*`,
    );
  });

  it("puts a pointer at each place the three sections say a delete is refused or not granted", () => {
    for (const marker of [
      "The application never hides, shows or rewrites a preset: the owner does, by hand, below ([ADR 0008](../decisions/0008-least-privilege-database-role.md)). *(Superseded",
      "*(Superseded for `explain delete` on 2026-11-16",
      "nothing on `ALL TABLES IN SCHEMA`. `0011`'s grant, `SELECT` and `INSERT` on eleven named columns, is unchanged. *(Superseded",
      "`explain delete` *(superseded 2026-11-16: it moved to the two-state arm",
      "are unchanged. *(Superseded for `DELETE` on 2026-11-16",
    ]) {
      expect(text(), marker).toContain(marker);
    }
  });
});

describe("the corrections the DELETE grant makes elsewhere", () => {
  it("replaces the 0031 note that a deleted row holding a position makes the second pass raise 23505", () => {
    const text = RUNBOOK.replace(/\s+/g, " ");

    expect(text).not.toContain("(a deleted one, from M13 W6a)");
    expect(text).toContain(
      "**Corrected 2026-11-16 (M13 W6a, owner ruling O-11 (b)):**",
    );
  });

  it("tells the owner, after a restore, that deleted presets come back and must be deleted again and counted against 200", () => {
    const restore = readFileSync(
      new URL("../../../docs/runbooks/design-db-restore.md", import.meta.url),
      "utf8",
    ).replace(/\s+/g, " ");

    expect(restore).not.toContain("The table has no application `DELETE`");
    expect(restore).toContain("**Deleted presets come back.**");
    expect(restore).toContain(
      "**the owner deletes again what should stay gone**",
    );
    expect(restore).toContain("against the bound of 200");
  });
});

describe("no migration carries the grant", () => {
  it("has no executable statement in any migration that grants, revokes or deletes from presets", () => {
    for (const migration of readMigrationFiles()) {
      const statements = executableStatementsOf(migration.sql).join("\n");

      expect(statements, migration.fileName).not.toMatch(
        /\bgrant\b[^;]*\bpresets\b/,
      );
      expect(statements, migration.fileName).not.toMatch(
        /\bdelete\s+from\s+(?:public\.)?presets\b/,
      );
    }
  });
});
