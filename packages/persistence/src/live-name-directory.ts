/** The two names an organization is found by: its slug, and the host its address is served under. */
export interface DirectoryNames {
  readonly slug: string;
  readonly host: string;
}

/**
 * The one question the provisioning store's settlement asks of the directory, answered from the tables as they stand now
 * and never from a snapshot: does an organization, of any status, hold this slug, or does any organization hold this
 * host? The provisioning role has no grant on `organizations.slug` or on `organization_domains` (ADR 0201 decision 2), so
 * the store is handed a reader that runs over the application's own connection.
 *
 * It answers about the two names asked and nothing else. A fallback organization does not make a name "held", and an
 * unreadable row does not make one unheld: only a failure to ask throws.
 */
export interface LiveNameDirectory {
  holdsSlugOrHost(names: DirectoryNames): Promise<boolean>;
}
