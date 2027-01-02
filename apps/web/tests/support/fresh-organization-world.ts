import {
  FakeCatalogueAvailabilityStore,
  FakeDashboardAuditLedger,
  FakeHeldDesigns,
  FakeKitchenDefaultsStore,
  FakeOrganizationDirectory,
  FakePriceBookStore,
  FakePriceNoticeStore,
  FakeProvisioningDatabase,
  FakeProvisioningStore,
  FakeStaffAuditStore,
  FakeStaffAuditTables,
  FakeStaffKitchenReader,
  FakeStaffKitchenReaderTables,
  FakeStaffPresetStore,
  FakeTranslationStore,
  type OrganizationId,
  type OrganizationKind,
  type PlantedStaffKitchen,
} from "@lemnaria/persistence";

import { IDLE_LIFETIME_SECONDS_BY_ROLE } from "@/lib/server/account/session-lifetimes";
import { mintSessionValue } from "@/lib/server/account/session-cookie";
import { stampedWithItsVersionId } from "@/lib/server/price-book-test-seed";
import type { PriceStores } from "@/lib/server/price-stores";

import {
  aDesign,
  aDesignId,
  freshOrganizationAwareAccountWorld,
  hashOf,
  sha256Hex,
  type OrganizationStores,
} from "./account-world";
import { seedSettings } from "./organization-settings-world";
import { serveRequestsFrom, useOrganizationDirectory } from "./request-world";
import { SIGNUP_HOST, TENANT_APEX } from "./signup-surface-world";

// An organization as provisioning leaves it, on fakes: the provisioning batch's own rows (`FakeProvisioningStore` over a
// planted sign-up) copied into the store fakes the pages read. No kitchen and no preset. Every store answers for that
// organization alone and throws for any other, so a page that reads the wrong tenant fails.

const SIGN_UP = {
  slug: "atelier-nord",
  displayName: "Atelier Nord",
  email: "owner@atelier-nord.example.test",
  locales: ["ro", "ru"],
  defaultLocale: "ro",
} as const;
const ADMINISTRATOR_PASSWORD = "fresh-organization-passphrase-4471";
const CONSENT_VERSION = "placeholder.1";
const LINK_TOKEN_HASH = sha256Hex("fresh-organization-link");
const HOUR_MS = 3_600_000;

type ProvisionedRow = Readonly<Record<string, unknown>>;

export interface FreshOrganizationWorld {
  readonly organizationId: OrganizationId;
  /** The canonical host the batch wrote. */
  readonly host: string;
  readonly administratorSessionValue: string;
  /** The id version 1 of the price book holds in the fake. */
  readonly versionId: string;
  /** The batch's rows by table, as it wrote them. */
  readonly provisioned: Readonly<Record<string, readonly ProvisionedRow[]>>;
  readonly accounts: OrganizationStores;
  readonly prices: PriceStores;
  readonly translations: FakeTranslationStore;
  readonly kitchens: FakeStaffKitchenReader;
  readonly audit: FakeStaffAuditStore;
  readonly presets: FakeStaffPresetStore;
  /** A kitchen a visitor of this organization sent. */
  readonly plantSentKitchen: () => PlantedStaffKitchen;
}

let current: FreshOrganizationWorld | undefined;

export function currentFreshOrganization(): FreshOrganizationWorld {
  if (current === undefined) {
    throw new Error("No world: call freshOrganizationWorld() in beforeEach");
  }
  return current;
}

/** Call after the setup's reset: it registers the directory, the host and the settings row of the new organization. */
export async function freshOrganizationWorld(): Promise<FreshOrganizationWorld> {
  const { organizationId, provisioned } = await provision();
  const host = String(rowOf(provisioned, "organization_domains").host);
  serveFromTheNewOrganization(organizationId, host, provisioned);
  seedSettingsRow(organizationId, provisioned);
  const accounts = freshOrganizationAwareAccountWorld([
    organizationId,
  ]).storesOf(organizationId);
  const administratorSessionValue = await signInAdministrator(
    accounts,
    rowOf(provisioned, "accounts"),
  );
  const prices = await priceStoresOf(
    organizationId,
    accounts,
    administratorSessionValue,
    rowOf(provisioned, "price_book_versions"),
  );
  const translations = new FakeTranslationStore(organizationId, {
    sessions: accounts.sessions,
    now: () => new Date(),
  });
  translations.seedLemnariaLikeOrganization();
  const staff = staffStoresOf(organizationId, accounts);
  current = {
    organizationId,
    host,
    administratorSessionValue,
    provisioned,
    accounts,
    translations,
    ...prices,
    ...staff,
  };
  return current;
}

async function provision(): Promise<{
  organizationId: OrganizationId;
  provisioned: Readonly<Record<string, readonly ProvisionedRow[]>>;
}> {
  const database = new FakeProvisioningDatabase(() => Date.now());
  database.committed().signUps.set("freshSignUp0000000001", {
    ...SIGN_UP,
    id: "freshSignUp0000000001",
    tokenHash: LINK_TOKEN_HASH,
    emailNormalForm: SIGN_UP.email,
    expiresAtMs: Date.now() + HOUR_MS,
    consumedAtMs: null,
    organizationId: null,
  });
  let minted = 0;
  const store = new FakeProvisioningStore(database, {
    tenantApex: TENANT_APEX,
    platformSignUpHost: SIGNUP_HOST,
    mintId: () => `freshMinted${String((minted += 1)).padStart(10, "0")}`,
  });
  await store.provisionOrganization({
    tokenHash: LINK_TOKEN_HASH,
    passwordHash: await hashOf(ADMINISTRATOR_PASSWORD),
    consentVersion: CONSENT_VERSION,
  });
  const [organization] = database.committed().organizations;
  if (organization === undefined) throw new Error("nothing was provisioned");
  const [id, provisioned] = organization;
  return { organizationId: id as OrganizationId, provisioned };
}

function rowOf(
  provisioned: Readonly<Record<string, readonly ProvisionedRow[]>>,
  table: string,
): ProvisionedRow {
  const [row] = provisioned[table] ?? [];
  if (row === undefined) throw new Error(`the batch wrote no ${table} row`);
  return row;
}

function serveFromTheNewOrganization(
  organizationId: OrganizationId,
  host: string,
  provisioned: Readonly<Record<string, readonly ProvisionedRow[]>>,
): void {
  const row = rowOf(provisioned, "organizations");
  useOrganizationDirectory(
    new FakeOrganizationDirectory({
      organizations: [
        {
          id: organizationId,
          slug: String(row.slug),
          kind: row.kind as OrganizationKind,
          displayName: String(row.display_name),
          status: String(row.status),
          isFallbackForUnmappedHosts: false,
        },
      ],
      domains: [{ host, organizationId, isCanonical: true }],
    }),
  );
  serveRequestsFrom(host);
}

function seedSettingsRow(
  organizationId: OrganizationId,
  provisioned: Readonly<Record<string, readonly ProvisionedRow[]>>,
): void {
  const row = rowOf(provisioned, "organization_settings");
  seedSettings(organizationId, {
    locales: row.locales as string[],
    defaultLocale: String(row.default_locale),
    displayName: String(row.display_name),
    notificationAddress: String(row.notification_address),
    usesDeploymentNotificationAddress:
      row.uses_deployment_notification_address === true,
    usesDeploymentShopPhone: row.uses_deployment_shop_phone === true,
    usesDeploymentOrigin: row.uses_deployment_origin === true,
  });
}

/** The administrator the batch wrote, confirmed and signed in. The account fake mints its own id. */
async function signInAdministrator(
  { accounts, sessions }: OrganizationStores,
  row: ProvisionedRow,
): Promise<string> {
  const email = String(row.email);
  const passwordHash = String(row.password_hash);
  const created = await accounts.createUnverified({
    email,
    emailNormalForm: String(row.email_normal_form),
    phone: undefined,
    locale: String(row.locale),
    privacyNoticeVersion: String(row.privacy_notice_version),
    passwordHash,
  });
  if (created.kind !== "created") throw new Error("seed: address taken");
  const { accountId } = created;
  const tokenHash = sha256Hex(`verify-${accountId}`);
  await accounts.issueToken({
    accountId,
    purpose: "verify-email",
    tokenHash,
    expiresAt: new Date(Date.now() + HOUR_MS),
  });
  await accounts.confirmEmail({
    tokenHash,
    accountId,
    verifiedPasswordHash: passwordHash,
  });
  accounts.setRoleOf(accountId, row.role as "administrator");
  const value = mintSessionValue();
  const session = await sessions.create({
    tokenHash: sha256Hex(value),
    accountId,
    expectedPasswordHash: passwordHash,
    absoluteExpiresAt: new Date(Date.now() + HOUR_MS),
  });
  if (session.kind !== "created") throw new Error("seed: session refused");
  return value;
}

/** Version 1 is the batch's book, published by the administrator; the fake mints the id the row is read by. */
async function priceStoresOf(
  organizationId: OrganizationId,
  { sessions }: OrganizationStores,
  sessionValue: string,
  row: ProvisionedRow,
): Promise<{ prices: PriceStores; versionId: string }> {
  const ledger = new FakeDashboardAuditLedger({
    sessions,
    now: () => new Date(),
    organizationOfAccount: () => organizationId,
  });
  const availability = new FakeCatalogueAvailabilityStore(organizationId, {
    ledger,
  });
  const designs = new FakeHeldDesigns(organizationId);
  const options = { ledger, availability, designs };
  const priceBook = new FakePriceBookStore(organizationId, options);
  const defaults = new FakeKitchenDefaultsStore(organizationId, options);
  const published = await priceBook.publish({
    expectedDraftRevision: "0",
    expectedActiveSequence: 0,
    expectedAvailabilityRevision: "0",
    createdItems: [],
    deletedItems: [],
    label: String(row.label),
    note: String(row.note),
    book: row.book,
    changeSummary: [],
    audit: {
      session: {
        sessionTokenHash: sha256Hex(sessionValue),
        idleLifetimeSeconds: IDLE_LIFETIME_SECONDS_BY_ROLE,
      },
      entry: { action: "price-published", detail: { provisional: true } },
    },
  });
  if (published.kind !== "ok") throw new Error(`seed: ${published.kind}`);
  return {
    versionId: published.versionId,
    prices: {
      priceBook: stampedWithItsVersionId(priceBook),
      availability,
      defaults,
      usage: defaults,
      notices: new FakePriceNoticeStore(organizationId, {
        priceBook,
        availability,
      }),
    },
  };
}

function staffStoresOf(
  organizationId: OrganizationId,
  { sessions }: OrganizationStores,
) {
  const readerTables = new FakeStaffKitchenReaderTables();
  const kitchens = new FakeStaffKitchenReader(organizationId, {}, readerTables);
  const audit = new FakeStaffAuditStore(
    organizationId,
    {
      sessions,
      now: () => new Date(),
      directory: {
        accountOf: () => undefined,
        presetOf: () => undefined,
        designOf: (designId) => {
          const held = readerTables.kitchens.get(designId)?.held;
          return held === undefined
            ? undefined
            : {
                name: held.name,
                ownerAccountId: null,
                isDeletedByClient: held.isDeletedByClient,
                isSent: held.sentAt !== null,
              };
        },
      },
    },
    new FakeStaffAuditTables(),
  );
  const presets = new FakeStaffPresetStore({ organizationId, sessions, audit });
  const plantSentKitchen = () => {
    const id = aDesignId();
    const kitchen: PlantedStaffKitchen = {
      id,
      name: null,
      design: aDesign(),
      accountId: null,
      sentAt: new Date(Date.now() - HOUR_MS),
      updatedAt: new Date(Date.now() - HOUR_MS),
      isHidden: false,
      isDeletedByClient: false,
    };
    kitchens.plantKitchen(kitchen);
    return kitchen;
  };
  return { kitchens, audit, presets, plantSentKitchen };
}

// ---------------------------------------------------------------------------------------------------------------------
// `vi.mock(id, () => ...Module())`: each getter answers for the new organization and throws for any other.

function onlyFor(organization: OrganizationId): FreshOrganizationWorld {
  const world = currentFreshOrganization();
  if (organization !== world.organizationId) {
    throw new Error(
      `A store was asked for organization ${String(organization)}, not the new ${String(world.organizationId)}`,
    );
  }
  return world;
}

export function freshPriceStoresModule() {
  return {
    getPriceStores: (organization: OrganizationId) =>
      Promise.resolve(onlyFor(organization).prices),
  };
}

export function freshTranslationStoresModule() {
  return {
    getTranslationStore: (organization: OrganizationId) =>
      onlyFor(organization).translations,
  };
}

export function freshStaffKitchenReaderModule() {
  return {
    getStaffKitchenReader: (organization: OrganizationId) =>
      onlyFor(organization).kitchens,
  };
}

export function freshStaffAuditStoreModule() {
  return {
    getStaffAuditStore: (organization: OrganizationId) =>
      onlyFor(organization).audit,
  };
}

export function freshStaffPresetStoreModule() {
  return {
    getStaffPresetStore: (organization: OrganizationId) =>
      onlyFor(organization).presets,
  };
}
