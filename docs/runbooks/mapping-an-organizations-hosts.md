# Mapping Lemnaria's hosts to its organization

Written in M23 W1 slice S5, 2026-12-23, from [the W1 plan](../milestones/M23-W1-host-gate-plan.md) section 8. **None of these
steps has been executed, and the SQL below has never been run against any database.** The owner runs them, with the owner's
credential. No agent runs this, sets or reads a variable, or prints a secret
([environments-and-resources.md](../best-practices/environments-and-resources.md): variables and resources are add-only).

## When

On each deployment, **before its fallback is turned off**, and before `PROVISIONING_DATABASE_URL` is set there. In M23 that is the
`sirbu.xyz` deployment. Production keeps the fallback (parent plan section 9, Q4); mapping its hosts is still right before W4.
Preview deployments get a new host every time and cannot be mapped, so they keep the fallback.

Why: with `TRUSTED_HOST_SOURCE=host` and no fallback, a host that is not in `organization_domains` answers `404`. Until Lemnaria's
own hosts are rows, turning the fallback off would take Lemnaria down (backlog 388).

## 1. List the hosts

From the hosting dashboard (every domain and alias the deployment answers on) and from the DNS dashboard (every name that points
at it). Write each as the table stores it:

- lower case, no scheme, no port, no trailing dot;
- `www.example.org` and `example.org` are two hosts and two rows;
- one name per line, copied from the dashboards and not typed from memory.

**A stored host the request normalizer cannot reach gets the fallback (backlog 410).** The table accepts some strings that the
request's host normalizer never produces (`127`, `shop.1`, `xn--a.example`), so no request matches such a row and the request is
served the fallback organization. Do not map a host of that shape by hand. Before any self-service host write exists, its insert
must require `normalizedHostOrUndefined(host) === host`.

Keep that list. Step 2 is checked against it.

## 2. Map them

Open **one session that stays open between statements**: `psql` with the owner's connection string, or the SQL editor tab you use for
the other owner steps ([m18-deploy-order.md](m18-deploy-order.md), *The identity row*). A console that runs each execution in a fresh
session loses the `begin;`, and the rows are then written the moment the insert runs. As the owner, on the one database of this
deployment, run this first part, replacing the two placeholders and adding a pair of parentheses for each further host:

```sql
begin;
insert into public.organization_domains (host, organization_id, kind, verified_at, is_canonical)
select listed.host, o.id, 'custom', now(), false
from public.organizations o cross join (values ('<host 1>'), ('<host 2>')) as listed (host)
where o.slug = 'lemnaria';
select d.host, o.slug, d.is_canonical from public.organization_domains d
join public.organizations o on o.id = d.organization_id order by d.host;
```

**Stop and compare the `select` with the list of step 1.** It must show exactly those hosts, each against `lemnaria`, each with
`is_canonical = f`, and no other row for `lemnaria` that you did not expect. A wrong slug inserts no row and raises no error, so an
empty or short `select` is the only sign of it, and **this comparison is the real check of the mapping** (step 3 cannot detect a
missing row while the fallback is on). Then, as a second step in the same session:

```sql
commit;
```

If anything differs, run `rollback;` instead, and start again from `begin;`. An error from the insert (a host already mapped, or one
the table refuses) leaves the transaction aborted: run `rollback;`, correct the list, and start again.

**`is_canonical` stays false.** W2b builds links from the canonical host, and Lemnaria's links must not move (M-1). Never set it
here.

## 3. Check

Wait 30 seconds: the resolver keeps its answer about a host that long. Then ask each host of step 1 for a page (`/` is enough).

This does **not** prove the mapping while the fallback is on, because an unmapped host is served Lemnaria's page by the fallback as
well; it only shows that the site is up. The proof is the comparison of step 2. The proof that nothing is missing is the next step:
**only after step 2's comparison was clean may the fallback go off**, and right after it goes off ask every host of step 1 again. If
any answers `404`, turn the fallback back on at once (see *Undo*), add the missing row, and repeat.

## Undo

Turn the fallback back on. **No row is deleted:** an unused row costs nothing and a deleted one takes a host away again. The
rows go only by a decision of the owner, in a separate step.

## Related

- Constraint counts on both tables, before and after `0056`: the `0036` section of
  [applying-a-table-migration-and-its-application-role-grant.md](applying-a-table-migration-and-its-application-role-grant.md).
- The variable and its gates: `TRUSTED_HOST_SOURCE` in [environments-and-resources.md](../best-practices/environments-and-resources.md)
  and backlog 388.
