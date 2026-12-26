import { isSubdomainShape } from "@lemnaria/configurator-domain";

/** Why a host is not one the miss path may look up: it costs no query. */
export type TenantHostRefusal =
  | "outside-the-apex"
  | "not-one-label"
  | "not-a-subdomain-shape";

export type TenantHostJudgement =
  | { readonly kind: "candidate"; readonly label: string }
  | { readonly kind: "not-a-candidate"; readonly reason: TenantHostRefusal };

/**
 * Whether `host` could be a tenant's own host, `<label>.<tenantApex>`, so that the miss path may look it up (parent plan
 * §5.4 step 3): exactly one label before the apex, and that label passes `isSubdomainShape`. Pure, and exact: the host is
 * not trimmed or lower-cased, so `Acme.sirbu.xyz` is no candidate. It does not use `judgeSubdomain`: a reserved name may
 * have been mapped by the owner, so a reserved label is still a candidate. The caller looks up the whole host and never
 * the label, and it is the caller that holds `tenantApex` as `readTenantApex` read it.
 */
export function judgeTenantSubdomainHost(
  host: unknown,
  tenantApex: string,
): TenantHostJudgement {
  const suffix = `.${tenantApex}`;
  if (typeof host !== "string" || !host.endsWith(suffix)) {
    return refused("outside-the-apex");
  }
  const label = host.slice(0, host.length - suffix.length);
  if (label === "" || label.includes(".")) return refused("not-one-label");
  return isSubdomainShape(label)
    ? { kind: "candidate", label }
    : refused("not-a-subdomain-shape");
}

function refused(reason: TenantHostRefusal): TenantHostJudgement {
  return { kind: "not-a-candidate", reason };
}
