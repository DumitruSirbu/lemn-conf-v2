import { randomBytes } from "node:crypto";

import type { DesignId } from "@lemnaria/configurator-domain";
import type { OrganizationId } from "@lemnaria/persistence";

import {
  SESSION_COOKIE_NAME,
  mintSessionValue,
} from "@/lib/server/account/session-cookie";
import {
  createFakeCustomerMailSender,
  type FakeCustomerMailSender,
} from "@/lib/server/mail/fake-mail-sender";

import {
  ACME,
  ACME_HOST,
  BETA,
  BETA_HOST,
} from "../../../lib/server/organization/directory-for-tests";
import {
  DEFAULT_PASSWORD,
  aDesign,
  aDesignId,
  freshOrganizationAwareAccountWorld,
  hashOf,
  sha256Hex,
  type OrganizationAwareAccountWorld,
  type OrganizationStores,
} from "../../../support/account-world";

// Two organizations on one fake database, A planted as `ACME` and B as `BETA`, each reachable on its own host. A test
// plants rows in B through B's stores, sends a request to A's host, and reads B's rows back through B's stores. Real
// argon2 hashes are planted, so a flow that verifies a password reaches its answer instead of a hashing failure.

export const ORGANIZATION_A = ACME;
export const ORGANIZATION_B = BETA;
export const HOST_OF_A = ACME_HOST;
export const HOST_OF_B = BETA_HOST;

const MILLISECONDS_PER_DAY = 86_400_000;
const SESSION_DAYS = 30;
const KITCHEN_SENT_AT = new Date(Date.UTC(2026, 9, 18, 9));

/** The mailbox the mocked `create-customer-mail-sender` hands to every flow: what it holds was sent. */
export const mailbox: { sender: FakeCustomerMailSender } = {
  sender: createFakeCustomerMailSender(),
};

export function emptyTheMailbox(): void {
  mailbox.sender = createFakeCustomerMailSender();
}

export function customerMailSenderOfMailbox() {
  return {
    createCustomerMailSender: () => ({
      kind: "sender" as const,
      sender: mailbox.sender,
    }),
  };
}

export function worldOfAAndB(): OrganizationAwareAccountWorld {
  return freshOrganizationAwareAccountWorld([
    ORGANIZATION_A.id,
    ORGANIZATION_B.id,
  ]);
}

export interface PlantedClient {
  readonly organization: OrganizationId;
  readonly accountId: string;
  readonly email: string;
  readonly passwordHash: string;
  /** The `Cookie` header value of its live session. */
  readonly cookie: string;
}

/** A verified client of `organization` with a live session, made through that organization's stores alone. */
export async function plantClient(
  world: OrganizationAwareAccountWorld,
  organization: OrganizationId,
  email: string,
): Promise<PlantedClient> {
  const { accounts, sessions } = world.storesOf(organization);
  const passwordHash = await hashOf(DEFAULT_PASSWORD);
  const created = await accounts.createUnverified({
    email,
    emailNormalForm: email.toLowerCase(),
    phone: undefined,
    locale: "ro",
    privacyNoticeVersion: "placeholder",
    passwordHash,
  });
  if (created.kind !== "created") throw new Error("plant: address taken");
  const verifyHash = sha256Hex(`verify-${created.accountId}`);
  await accounts.issueToken({
    accountId: created.accountId,
    purpose: "verify-email",
    tokenHash: verifyHash,
    expiresAt: new Date(world.now().getTime() + MILLISECONDS_PER_DAY),
  });
  await accounts.confirmEmail({
    tokenHash: verifyHash,
    accountId: created.accountId,
    verifiedPasswordHash: passwordHash,
  });
  const value = mintSessionValue();
  const session = await sessions.create({
    tokenHash: sha256Hex(value),
    accountId: created.accountId,
    expectedPasswordHash: passwordHash,
    absoluteExpiresAt: new Date(
      world.now().getTime() + SESSION_DAYS * MILLISECONDS_PER_DAY,
    ),
  });
  if (session.kind !== "created") throw new Error("plant: session refused");
  return {
    organization,
    accountId: created.accountId,
    email,
    passwordHash,
    cookie: `${SESSION_COOKIE_NAME}=${value}`,
  };
}

export function aTokenValue(): string {
  return randomBytes(32).toString("base64url");
}

/** A live e-mail-change token of the client, as the request flow writes one; returns the value the link carries. */
export async function plantPendingEmailChange(
  world: OrganizationAwareAccountWorld,
  client: PlantedClient,
  newEmail: string,
): Promise<string> {
  const value = aTokenValue();
  const issued = await world
    .storesOf(client.organization)
    .accounts.issueEmailChangeToken({
      accountId: client.accountId,
      verifiedPasswordHash: client.passwordHash,
      newEmail,
      newEmailNormalForm: newEmail.toLowerCase(),
      tokenHash: sha256Hex(value),
      expiresAt: new Date(world.now().getTime() + MILLISECONDS_PER_DAY),
    });
  if (issued.kind !== "issued") throw new Error("plant: change not issued");
  return value;
}

export interface PlantedUndoLink {
  readonly value: string;
  readonly hash: string;
}

/** The client moves off its address by a confirmed change; returns the undo link the old address was mailed. */
export async function plantUndoLink(
  world: OrganizationAwareAccountWorld,
  client: PlantedClient,
  newEmail: string,
): Promise<PlantedUndoLink> {
  const changeValue = await plantPendingEmailChange(world, client, newEmail);
  const value = aTokenValue();
  const hash = sha256Hex(value);
  const confirmed = await world
    .storesOf(client.organization)
    .accounts.confirmEmailChange({
      tokenHash: sha256Hex(changeValue),
      revertTokenHash: hash,
      revertExpiresAt: new Date(world.now().getTime() + MILLISECONDS_PER_DAY),
    });
  if (confirmed.kind !== "changed") throw new Error("plant: not confirmed");
  world.advance(1_000);
  return { value, hash };
}

/** Plants a kitchen the client owns; `isSent` stamps it as sent, which hiding needs. */
export function plantKitchen(
  stores: OrganizationStores,
  client: PlantedClient,
  { isSent }: { isSent: boolean },
): DesignId {
  const id = aDesignId();
  stores.kitchens.seed({
    id,
    accountId: client.accountId,
    design: aDesign(id.slice(0, 4)),
    ...(isSent ? { sentAt: KITCHEN_SENT_AT } : {}),
  });
  return id;
}

/** What an organization's accounts, tokens and sessions hold, as text: "byte-identical" compares two of these. */
export function accountRowsOf(stores: OrganizationStores): string {
  return JSON.stringify({
    accounts: stores.accounts.heldAccounts(),
    tokens: stores.accounts.heldTokens(),
    sessions: stores.sessions.heldSessions(),
  });
}

export function kitchenRowOf(
  stores: OrganizationStores,
  designId: DesignId,
): string {
  return JSON.stringify(stores.kitchens.held(designId) ?? null);
}
