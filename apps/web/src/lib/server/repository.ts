import "server-only";

import type {
  AuthorizedConfigurationRepository,
  AuthorizedDesignRepository,
  EditableDesignRepository,
  OrganizationId,
  OwnedDesignRepository,
  PresetRepository,
  SentKitchenViewRepository,
  ShareLinkRepository,
  VisitorResumeRepository,
} from "@lemnaria/persistence";
import {
  NeonConfigurationRepository,
  NeonPresetRepository,
  NeonSentKitchenViewRepository,
  NeonShareLinkRepository,
  openScopedExecutor,
} from "@lemnaria/persistence";

/**
 * The one instance's shape every web module may reach: the write port every route already depended
 * on, minus the ungated `load` (M7 wave 7E3b D4, ADR 0114 decision 5) — `Omit` rather than a second,
 * separate interface, so the removal shows up here as a type error at every existing call site
 * instead of a silently-still-callable method — plus the gated `loadOwned` and the resume lookup.
 * One class implements all three (`NeonConfigurationRepository`), so this is a fact about the
 * singleton below, not a new port to construct; `load` stays on that class itself for the
 * persistence package's own live suites, which need the unfiltered read to assert against the raw
 * row.
 */
type SharedRepository = Omit<AuthorizedConfigurationRepository, "load"> &
  OwnedDesignRepository &
  VisitorResumeRepository;

// Each map is filled on first use per organization, never at module load: `openScopedExecutor` reads
// `DATABASE_URL`, and doing that at import time would crash `next build` where the variable is not set (e.g. CI
// without secrets). The ids are the directory's, so no map holds more entries than there are organizations (I4).
type SharedConfigurationRepository = SharedRepository &
  AuthorizedDesignRepository &
  EditableDesignRepository;

const configurationRepositories = new Map<
  OrganizationId,
  SharedConfigurationRepository
>();
const shareLinkRepositories = new Map<OrganizationId, ShareLinkRepository>();
const sentKitchenViewRepositories = new Map<
  OrganizationId,
  SentKitchenViewRepository
>();
let presetRepository: PresetRepository | undefined;

/** The single repository instance of an organization that route handlers and server components share — the
 *  server-side port, whose update path takes a write credential (ADR 0019 decision 1), plus the visitor-resume
 *  lookup (D3). The organization is the caller's, never derived here (parent §5.3, *Store getters*). Plain lazy
 *  getter, not a `Proxy` wrapper — a `Proxy` around the repository breaks any code that introspects the underlying
 *  object (e.g. `instanceof`, class-shape checks in test doubles). */
export function getRepository(organization: OrganizationId): SharedRepository {
  return sharedInstance(organization);
}

/** The read that proves a caller is a design's author: the same instance as `getRepository(organization)`'s, behind a
 *  port of its own so that widening `SharedRepository` does not oblige every test double of it to fake a read it never
 *  makes. */
export function getAuthorizedDesignRepository(
  organization: OrganizationId,
): AuthorizedDesignRepository {
  return sharedInstance(organization);
}

/** The read under exactly a save's credential: the token alone, or the editing account, and never a visitor. The same
 *  instance as `getRepository(organization)`'s, behind a port of its own for the reason
 *  `getAuthorizedDesignRepository` is. */
export function getEditableDesignRepository(
  organization: OrganizationId,
): EditableDesignRepository {
  return sharedInstance(organization);
}

function sharedInstance(
  organization: OrganizationId,
): SharedConfigurationRepository {
  return instanceOf(configurationRepositories, organization, (executor) => {
    return new NeonConfigurationRepository(executor);
  });
}

/** The share-link port's own instance per organization (M7 wave 7E3c D3) — separate from
 *  `getRepository(organization)`'s, because `ShareLinkRepository` is a separate port, for the same reason
 *  `VisitorResumeRepository` is not folded into `AuthorizedConfigurationRepository`: about 16
 *  existing test doubles for the design port would otherwise have to fake share-link behaviour
 *  their own tests never exercise. */
export function getShareLinkRepository(
  organization: OrganizationId,
): ShareLinkRepository {
  return instanceOf(shareLinkRepositories, organization, (executor) => {
    return new NeonShareLinkRepository(executor);
  });
}

/** The frozen copies of the kitchens the shop was sent: a port of its own beside the share link's, read by the share
 *  page when a token names no share link, and written by the shop's notice. */
export function getSentKitchenViewRepository(
  organization: OrganizationId,
): SentKitchenViewRepository {
  return instanceOf(sentKitchenViewRepositories, organization, (executor) => {
    return new NeonSentKitchenViewRepository(executor);
  });
}

/** The owner's saved kitchens, in a port of its own: `INSERT` and `SELECT` on `presets` are all its role holds. */
export function getPresetRepository(): PresetRepository {
  presetRepository ??= new NeonPresetRepository();
  return presetRepository;
}

function instanceOf<Store>(
  storesByOrganization: Map<OrganizationId, Store>,
  organization: OrganizationId,
  create: (executor: ReturnType<typeof openScopedExecutor>) => Store,
): Store {
  const existing = storesByOrganization.get(organization);
  if (existing !== undefined) return existing;
  const created = create(openScopedExecutor(organization));
  storesByOrganization.set(organization, created);
  return created;
}
