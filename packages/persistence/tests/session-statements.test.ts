import { describe, expect, it } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import type { OrganizationId } from "../src/organization-directory.js";
import type { StatementScope } from "../src/scoped-executor.js";
import {
  createSessionStatement,
  findLiveStatement,
  liveSessionPredicate,
  revokeAllSessionsOfAccountStatement,
  revokeSessionStatement,
  touchSessionStatement,
} from "../src/session-statements.js";
import type { NewSession, SessionLookupRequest } from "../src/session-store.js";
import { sqlFragment, statementFrom } from "../src/sql-fragment.js";
import {
  recordedStatement,
  statementsBuiltUnder,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";

/**
 * The text of the session store's statements as the executor would send them, with no database. What a statement does
 * with a row is the two-organization contract's to show; this file pins what the contract cannot: that **every**
 * reference to a tenant table names the organization (a sub-select that is not scoped answers the same on one
 * organization's data), the insert list, and the one liveness clause the staff stores copy (M18 W4b plan, ruling C-1).
 */
const ORGANIZATION = parseOrganizationId(3);
const OTHER_ORGANIZATION = parseOrganizationId(4);
const TOKEN_HASH = "b".repeat(64);
const ACCOUNT_ID = "a".repeat(21);
const PASSWORD_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${"A".repeat(22)}$${"B".repeat(43)}`;
const LIFETIMES = { client: 30, operator: 20, administrator: 10 };
const REQUEST: SessionLookupRequest = {
  tokenHash: TOKEN_HASH,
  idleLifetimeSeconds: LIFETIMES,
};
const NEW_SESSION: NewSession = {
  tokenHash: TOKEN_HASH,
  accountId: ACCOUNT_ID,
  expectedPasswordHash: PASSWORD_HASH,
  absoluteExpiresAt: new Date("2030-01-01T00:00:00.000Z"),
};

/** The canonical liveness clause, written out once here so the builder's spelling is something a test can fail. */
const LIVENESS_CLAUSE =
  "s.revoked_at is null and s.absolute_expires_at > now() and s.created_at >= a.password_changed_at " +
  "and s.last_seen_at + ((?::jsonb ->> a.role)::double precision * interval '1 second') > now() " +
  "and s.organization_id = ?::bigint and a.organization_id = ?::bigint";

const STATEMENTS: readonly {
  readonly name: string;
  readonly build: (organization: OrganizationId) => Promise<RecordedStatement>;
}[] = [
  {
    name: "create",
    build: (org) => built(org, (s) => createSessionStatement(s, NEW_SESSION)),
  },
  {
    name: "findLive",
    build: (org) => built(org, (s) => findLiveStatement(s, REQUEST)),
  },
  {
    name: "touch",
    build: (org) => built(org, (s) => touchSessionStatement(s, REQUEST)),
  },
  {
    name: "revoke",
    build: (org) => built(org, (s) => revokeSessionStatement(s, TOKEN_HASH)),
  },
  {
    name: "revokeAllForAccount",
    build: (org) =>
      built(org, (s) => revokeAllSessionsOfAccountStatement(s, ACCOUNT_ID)),
  },
];

async function built(
  organization: OrganizationId,
  build: (scope: StatementScope<RecordedStatement>) => RecordedStatement,
): Promise<RecordedStatement> {
  const [statement] = await statementsBuiltUnder(organization, (scope) => [
    build(scope),
  ]);
  if (statement === undefined) throw new Error("nothing was built");
  return statement;
}

function normalised(statement: RecordedStatement): string {
  return statement.text.replace(/\s+/g, " ").trim().toLowerCase();
}

const TENANT_TABLE_REFERENCE =
  /\b(insert into|update|from|join) (account_sessions|accounts)(?: (?!set\b|on\b|where\b|for\b|union\b|join\b|returning\b)([a-z_]+))?/g;

/** What is wrong with how the statement scopes its tenant tables; empty when nothing is. */
function unscopedReferencesIn(statement: RecordedStatement): string[] {
  const text = normalised(statement);
  const references = [...text.matchAll(TENANT_TABLE_REFERENCE)];
  const problems: string[] = [];
  const uses = new Map<string, number>();
  for (const [, verb, table, alias] of references) {
    if (verb === "insert into") continue;
    if (alias === undefined) {
      problems.push(`${String(table)} is referenced without an alias`);
      continue;
    }
    uses.set(alias, (uses.get(alias) ?? 0) + 1);
  }
  for (const [alias, count] of uses) {
    const scoped =
      text.split(`${alias}.organization_id = ?::bigint`).length - 1;
    if (scoped < count)
      problems.push(
        `${alias}: ${String(count)} references, ${String(scoped)} scoped`,
      );
  }
  return problems;
}

describe("every reference to a tenant table names the organization", () => {
  it.each(STATEMENTS)(
    "$name scopes each reference it makes",
    async ({ build }) => {
      const statement = await build(ORGANIZATION);

      expect(unscopedReferencesIn(statement)).toEqual([]);
      expect(normalised(statement)).toMatch(/\.organization_id = \?::bigint/);
    },
  );

  it("create scopes the insert list, the account it selects, its own-row arm and both stale sub-selects", async () => {
    const text = normalised(
      await built(ORGANIZATION, (s) => createSessionStatement(s, NEW_SESSION)),
    );

    expect(
      text.match(/\b(?:from|join) (?:accounts|account_sessions) [a-z]\b/g),
    ).toHaveLength(4);
    expect(text.split("a.organization_id = ?::bigint")).toHaveLength(2);
    expect(text.split("s.organization_id = ?::bigint")).toHaveLength(2);
    expect(text.split("x.organization_id = ?::bigint")).toHaveLength(3);
  });

  it("create lists organization_id first in the insert, so the row carries it", async () => {
    const text = normalised(
      await built(ORGANIZATION, (s) => createSessionStatement(s, NEW_SESSION)),
    );

    expect(text).toContain(
      "insert into account_sessions (organization_id, token_hash, account_id, absolute_expires_at) " +
        "select ?::bigint, ?, a.id, ?::timestamptz",
    );
  });

  it("binds only the executor's organization as a bigint, and not the other one", async () => {
    for (const { build } of STATEMENTS) {
      const statement = await build(OTHER_ORGANIZATION);
      const bound = statement.text
        .split("?")
        .slice(1)
        .flatMap((rest, index) =>
          rest.startsWith("::bigint") ? [statement.values[index]] : [],
        );

      expect(bound.length).toBeGreaterThan(0);
      expect(bound.every((value) => value === OTHER_ORGANIZATION)).toBe(true);
    }
  });

  it("the checker fails on a statement that leaves one reference unscoped", () => {
    const unscoped = statementFrom(
      recordedStatement,
      sqlFragment`
        update account_sessions s set revoked_at = now()
        where s.organization_id = ${ORGANIZATION}::bigint and s.token_hash = ${TOKEN_HASH}
          and exists (select 1 from accounts a where a.id = s.account_id)
      `,
    );

    expect(unscopedReferencesIn(unscoped)).toEqual([
      "a: 1 references, 0 scoped",
    ]);
  });
});

describe("the liveness clause (ruling C-1)", () => {
  it("is the canonical spelling, ending in the organization of both tables directly after the terminator", async () => {
    const text = normalised(
      await built(ORGANIZATION, (s) => findLiveStatement(s, REQUEST)),
    );

    expect(text).toContain(LIVENESS_CLAUSE);
    expect(text.endsWith(LIVENESS_CLAUSE)).toBe(true);
  });

  it("is the same fragment in findLive and in touch, which adds only its own conditions around it", async () => {
    const touch = normalised(
      await built(ORGANIZATION, (s) => touchSessionStatement(s, REQUEST)),
    );

    expect(touch).toContain(
      `where s.token_hash = ? and a.id = s.account_id and ${LIVENESS_CLAUSE} and s.last_seen_at < now()`,
    );
  });

  it("is what the exported fragment builds, bound to the organization and the lifetimes", () => {
    const fragment = liveSessionPredicate(
      ORGANIZATION,
      JSON.stringify(LIFETIMES),
    );

    expect(fragment.values).toEqual([
      JSON.stringify(LIFETIMES),
      ORGANIZATION,
      ORGANIZATION,
    ]);
  });

  it("reads from the join the staff stores' copies start at, word for word up to the terminator", async () => {
    const text = normalised(
      await built(ORGANIZATION, (s) => findLiveStatement(s, REQUEST)),
    );
    const start = text.indexOf("from account_sessions s");

    expect(
      text.slice(
        start,
        start +
          "from account_sessions s join accounts a on a.id = s.account_id"
            .length,
      ),
    ).toBe("from account_sessions s join accounts a on a.id = s.account_id");
  });
});

describe("what no session statement does", () => {
  it.each(STATEMENTS)(
    "$name never updates on conflict and never deletes (ADR 0197 F-8)",
    async ({ build }) => {
      const text = normalised(await build(ORGANIZATION));

      expect(text).not.toContain("do update");
      expect(text).not.toMatch(/\bdelete\b/);
    },
  );

  it("create's one conflict clause is do nothing on the global token hash", async () => {
    const text = normalised(
      await built(ORGANIZATION, (s) => createSessionStatement(s, NEW_SESSION)),
    );

    expect(text.match(/on conflict/g)).toHaveLength(1);
    expect(text).toContain("on conflict (token_hash) do nothing");
  });

  it("writes no column the application role is not granted on an update", async () => {
    for (const { name, build } of STATEMENTS.filter(
      ({ name: n }) => n !== "create" && n !== "findLive",
    )) {
      const text = normalised(await build(ORGANIZATION));
      const written = /\bset ([a-z_]+) = /.exec(text)?.[1];

      expect(["last_seen_at", "revoked_at"], name).toContain(written);
    }
  });
});
