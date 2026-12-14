import type { OrganizationId } from "@lemnaria/persistence";

/**
 * A getter that makes one value per organization on first use and answers the same one afterwards. The map holds no
 * more entries than there are organizations, whose ids are the directory's (ADR 0197).
 */
export function perOrganization<T>(
  make: (organization: OrganizationId) => T,
): (organization: OrganizationId) => T {
  const byOrganization = new Map<OrganizationId, T>();
  return (organization) => {
    if (byOrganization.has(organization)) {
      return byOrganization.get(organization) as T;
    }
    const created = make(organization);
    byOrganization.set(organization, created);
    return created;
  };
}
