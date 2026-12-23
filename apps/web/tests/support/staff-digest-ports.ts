import type { KitchenChangeStore, OrganizationId } from "@lemnaria/persistence";

import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";
import {
  isUsableMailDisplayName,
  type UsableMailDisplayName,
} from "@/mail/usable-mail-display-name";
import type { MailSender } from "@/lib/server/mail/mail-sender";
import { staffChangeDigestCopy } from "@/lib/server/mail/staff-change-digest";
import type {
  MailIdentityOutcome,
  ResolvedMailIdentity,
} from "@/lib/server/organization/organization-mail-identity";
import type { PublicOrigin } from "@/lib/server/public-origin";
import type { StaffChangeDigestPorts } from "@/lib/server/staff/run-staff-change-digest";
import { loadEffectiveMessages } from "@/lib/server/translations/effective-messages";

export const DIGEST_TEST_ORIGIN = "https://lemnaria.example" as PublicOrigin;

export function usableNameOf(name: string): UsableMailDisplayName {
  if (!isUsableMailDisplayName(name)) {
    throw new Error(`The test's name is not a usable display name: ${name}`);
  }
  return name;
}

/** Lemnaria's identity as its flags give it: the deployment's origin, inbox and sender, Romanian and Russian offered. */
export function lemnariaIdentity(
  overrides: Partial<ResolvedMailIdentity> = {},
): ResolvedMailIdentity {
  return {
    origin: { status: "origin", origin: DIGEST_TEST_ORIGIN },
    addressing: DEPLOYMENT_SHOP_ADDRESSING,
    locales: { locales: ["ro", "ru"], defaultLocale: "ro" },
    displayName: usableNameOf("Lemnaria"),
    ...overrides,
  };
}

export function resolvedOutcomeOf(
  identity: ResolvedMailIdentity = lemnariaIdentity(),
): MailIdentityOutcome {
  return { kind: "resolved", identity };
}

export interface DigestPortsParts {
  readonly organizationId: OrganizationId;
  readonly openStore: () => KitchenChangeStore;
  readonly now: () => Date;
  readonly sender: MailSender;
}

/**
 * The ports of a night that goes right: Lemnaria's identity, the files' words in the language the identity's default
 * names, the real clock, and the sender the test holds. A test overrides the one port it is about.
 */
export function digestPortsOf(
  parts: DigestPortsParts,
  overrides: Partial<StaffChangeDigestPorts> = {},
): StaffChangeDigestPorts {
  const { organizationId, openStore, now, sender } = parts;
  return {
    organizationId,
    openStore,
    now,
    clockMs: () => Date.now(),
    readIdentity: () => Promise.resolve(resolvedOutcomeOf()),
    createSender: () => ({ kind: "sender", sender }),
    copy: ({ locale }) =>
      staffChangeDigestCopy(organizationId, locale, loadEffectiveMessages),
    ...overrides,
  };
}
