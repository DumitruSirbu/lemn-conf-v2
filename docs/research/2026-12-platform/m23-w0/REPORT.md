# M23 W0 — measurement report (2026-12-23)

Taken at `2bdb50af` (the local M18 tip, W9 merged) with gate E1 unmet, so **no database was used**. Plan:
[M23](../../../milestones/M23-organization-sign-up.md) §6, W0.

| Item | State | Record |
| --- | --- | --- |
| 1 Provisioning probes | **Run 2026-12-24 on `lemn_conf_m23_test`, P0 to P5 pass** (results below) | [`provisioning-probe-owner-setup.sql`](provisioning-probe-owner-setup.sql), [`provisioning-probe.mts`](provisioning-probe.mts), below |
| 2 Cloudflare and Turnstile | Done from current docs; two points need one observation each at E4 | [02](02-cloudflare-and-next-intl.md) §1 |
| 3 next-intl and Next.js | Done from installed source, and measured in a throwaway app | [02](02-cloudflare-and-next-intl.md) §2 |
| 4 Census of §5.6's values | Done, with the re-check of the plan's [src] claims | [03](03-source-recheck-and-census.md) |

## Item 1 — results, 2026-12-24

The owner allowed the role `app_provisioning` itself ("Yes, create it"), so no separate probe role was made and
`provisioning-probe-owner-setup.sql` was not run. The script was changed to that role and to its real grants (ADR 0201
decision 2, as its dated notes change it). Quoted from the run:

```text
identity {"database":"lemn_conf_m23_test","role":"app_provisioning","rolsuper":false,"rolbypassrls":false,"rolcreaterole":false,"rolcreatedb":false,"rolinherit":false,"memberships":0,"owned":0,"forced_tables":28}
PASS P0 the role is narrow, belongs to no other role and owns nothing: {"isNarrow":true}
PASS P1 nextval answers over HTTP and moves forward: 134, 135
PASS P2 an explicit id does not collide with the next default id: {"code":"22012","isPolicyRefusal":false}
PASS P3a the insert-only seed passes every policy and grant: 22012
PASS P3b the owner's seedPriceBookStatement is refused without SELECT and UPDATE: 42501
PASS P4a the role cannot read back even the row it just planted: it has no grant to read: {"code":"42501","isPolicyRefusal":false}
PASS P4b an insert naming another organization is refused by the policy: {"code":"42501","isPolicyRefusal":true}
PASS P4c an insert with no context is refused by the policy: {"code":"42501","isPolicyRefusal":true}
PASS P5 the grant set is exactly the expected one: {"held":14,"missing":[],"excess":[]}
ALL PROBES PASSED
```

**P4a changed its meaning.** It shows that the role has no grant to read, not that a read is isolated by context: the
probe-only `SELECT` it needed was not given to the real role. Isolation of reads is shown for the application role by M18's
row-security tests. P5 was run again, and passed, after `SELECT (xmin)` on `organizations` was added for the guard.

## Item 1 — the plan written before the run (2026-12-23, superseded by the results above)

1. Owner, attended, on M23's test database only: `provisioning-probe-owner-setup.sql`, then `\password`.
2. In a shell that holds the probe role's string in `PROVISIONING_PROBE_DATABASE_URL`, from `packages/persistence`:
   `pnpm run build:deps`, then `pnpm exec tsx ../../docs/research/2026-12-platform/m23-w0/provisioning-probe.mts`.
3. Owner teardown: the two statements in the setup file's header.

Every write sits in a transaction that ends in `select 1 / 0`, so no row is kept; the id sequence moves forward, which is
harmless. The script refuses, before any statement, a missing variable and any database but `lemn_conf_m23_test`
(both refusals were executed offline on 2026-12-23), and then any role but `app_provisioning_probe`.

**Expected output (inference until it is run).** `N` is a number that depends on the database.

```text
identity {"database":"lemn_conf_m23_test","role":"app_provisioning_probe","rolsuper":false,"rolbypassrls":false,"rolcreaterole":false,"rolinherit":false,"owned":0,"forced_tables":27}
PASS P0 the role is narrow and owns nothing: {"isNarrow":true}
PASS P1 nextval answers over HTTP and moves forward: N, N+1
PASS P2 an explicit id does not collide with the next default id: {"code":"22012","isPolicyRefusal":false}
PASS P3a the insert-only seed passes every policy and grant: 22012
PASS P3b the owner's seedPriceBookStatement is refused without SELECT and UPDATE: 42501
PASS P4a a planted row is seen only under its own context (2201F would be a leak): {"code":"22012","isPolicyRefusal":false}
PASS P4b an insert naming another organization is refused by the policy: {"code":"42501","isPolicyRefusal":true}
PASS P4c an insert with no context is refused by the policy: {"code":"42501","isPolicyRefusal":true}
PASS P5 the grant set is exactly the expected one: {"held":11,"missing":[],"excess":[]}
ALL PROBES PASSED
```

| A different answer | Means |
| --- | --- |
| P1 fails with `42501` | `USAGE` on the sequence is not enough for `nextval` over this path |
| P2 or P3a answers `23505` | An explicit id collides, or a key is still global |
| P3a answers `42501` | The insert set lacks a grant, or `WITH CHECK` refuses a seed row |
| P3b answers `22012` | The role holds more than the setup file grants |
| P4a answers `2201F` | The planted row was seen under another context, or not under its own |
| P5 lists an excess | A grant to `PUBLIC`, or one left by an earlier run |

**Not covered.** `organization_settings` and `organization_signups` do not exist until `0057` and `0059`, so their inserts,
and a failed consume rolling the whole batch back, are W4's live tests. P4 also shows what the policy does **not** stop: the
role chooses its own `app.org_id` (ADR 0201 records that residual).
