import "server-only";

import {
  SentKitchenViewRepositoryError,
  type OrganizationId,
  type SentKitchenViewRepository,
  type SentKitchenViewToRecord,
} from "@lemnaria/persistence";

import type { AppLocale } from "@/i18n/routing";
import {
  claimFirstLine,
  type LineOrganization,
} from "@/lib/server/organization/log-organization";
import type { PublicOriginOutcome } from "@/lib/server/public-origin";
import { createShareToken, type ByteSource } from "@/lib/server/share-token";

/** How long the notice waits for the view's row before it is sent without the link: well inside the mail's own bound,
 *  so the link never costs the notice. */
export const KITCHEN_LINK_DEADLINE_MS = 2000;

/** Why a notice carries no kitchen link: a closed list, so the line can never carry a thrown value. `origin-unset`
 *  stands for an origin that is unset or unusable alike, as the reader tells them apart by no value. */
export const KITCHEN_LINK_CAUSES = [
  "origin-unset",
  "record-failed",
  "deadline",
  "unexpected",
] as const;

export type KitchenLinkCause = (typeof KITCHEN_LINK_CAUSES)[number];

export type SentKitchenLink =
  | { readonly kind: "link"; readonly url: string }
  | { readonly kind: "unavailable"; readonly cause: KitchenLinkCause };

/** The kitchen as it is being sent, for the request it is sent for. */
export type SentKitchen = Omit<SentKitchenViewToRecord, "tokenHash">;

export interface SentKitchenLinkPorts {
  /** The organization the notice is sent for: the one the line, if any, is written under. */
  readonly organization: OrganizationId;
  readonly origin: PublicOriginOutcome;
  /** The notice's language: the link's path is under it, and the notice's allow check accepts no other. */
  readonly locale: AppLocale;
  readonly repository: SentKitchenViewRepository;
  /** Defaults to `KITCHEN_LINK_DEADLINE_MS`. */
  readonly deadlineMs?: number;
  /** Defaults to the CSPRNG; a test hands in a fixed sequence to know the token. */
  readonly drawBytes?: ByteSource;
}

/**
 * A fresh view-only link to the kitchen as sent: a new token each call, only its hash stored, and the link answered
 * only when the row is this request's and was recorded in time. Anything else is `unavailable` with its cause, written
 * once per process, organization and cause. It never throws, and nothing of the token, hash, request, origin or document is logged.
 * A deadline stops the wait, not the statement: a row recorded late is held by no notice.
 */
export async function mintSentKitchenLink(
  kitchen: SentKitchen,
  ports: SentKitchenLinkPorts,
): Promise<SentKitchenLink> {
  try {
    if (ports.origin.status !== "configured") {
      return unavailable(ports.organization, "origin-unset");
    }
    const { token, hash } = createShareToken(ports.drawBytes);
    const recording = await beforeDeadline(
      ports.repository.record({ ...kitchen, tokenHash: hash }),
      ports.deadlineMs ?? KITCHEN_LINK_DEADLINE_MS,
    );
    if (recording !== "recorded") {
      return unavailable(ports.organization, "record-failed");
    }
    return {
      kind: "link",
      url: kitchenUrlOf(ports.origin.origin, ports.locale, token),
    };
  } catch (failure) {
    return unavailable(ports.organization, kitchenLinkCauseOf(failure));
  }
}

function kitchenUrlOf(
  origin: string,
  locale: AppLocale,
  token: string,
): string {
  return `${origin}/${locale}/s/${token}`;
}

class RecordDeadlineExceeded extends Error {}

/** The record's own outcome if it comes in time, else a rejection; the timer is cleared whichever side wins. */
export async function beforeDeadline<Answer>(
  pending: Promise<Answer>,
  deadlineMs: number,
): Promise<Answer> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new RecordDeadlineExceeded());
    }, deadlineMs);
  });
  try {
    return await Promise.race([pending, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

/** Whether `beforeDeadline` gave up on its promise, as opposed to the promise itself having failed. */
export function isDeadlineExceeded(failure: unknown): boolean {
  return failure instanceof RecordDeadlineExceeded;
}

/** Never throws: a value that cannot be asked what it is (a proxy whose prototype trap throws) is an unexpected cause. */
function kitchenLinkCauseOf(failure: unknown): KitchenLinkCause {
  try {
    if (failure instanceof RecordDeadlineExceeded) return "deadline";
    if (failure instanceof SentKitchenViewRepositoryError) {
      return "record-failed";
    }
  } catch {
    return "unexpected";
  }
  return "unexpected";
}

function unavailable(
  organization: OrganizationId,
  cause: KitchenLinkCause,
): SentKitchenLink {
  reportKitchenLinkUnavailable(organization, cause);
  return { kind: "unavailable", cause };
}

/** Grepped for in a platform log view, so it is one literal. */
const KITCHEN_LINK_LABEL = "[sent-kitchen-link]";
const UNAVAILABLE_EVENT = "sent-kitchen-link-unavailable";

const causesWritten = new Set<string>();

interface KitchenLinkLine extends LineOrganization {
  readonly event: typeof UNAVAILABLE_EVENT;
  readonly cause: KitchenLinkCause;
}

/** Written once per process, organization and cause, so a flood buys one write and one organization's first never
 *  hides another's. Only this module names a cause, and only from the list. */
function reportKitchenLinkUnavailable(
  organization: OrganizationId,
  cause: KitchenLinkCause,
): void {
  if (!claimFirstLine(causesWritten, organization, cause)) return;
  writeError({ event: UNAVAILABLE_EVENT, organizationId: organization, cause });
}

/** The write may not throw: the notice must still be sent. */
function writeError(line: KitchenLinkLine): void {
  try {
    console.error(KITCHEN_LINK_LABEL, JSON.stringify(line));
  } catch {
    // Nothing to fall back to, and nothing may escape.
  }
}
