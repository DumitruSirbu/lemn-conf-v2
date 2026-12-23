import "server-only";

import { readDigester } from "@/lib/server/digest/digest-secret";
import type { MailEnvironment } from "@/lib/server/mail/mail-configuration";
import type { MailOutcome } from "@/lib/server/mail/mail-sender";
import { subjectOfWholePlatform } from "@/lib/server/rate-limit/bucket-subject";
import { enforcePlatformCeiling } from "@/lib/server/rate-limit/enforce-platform-ceiling";
import type { UnavailableCause } from "@/lib/server/rate-limit/enforce-rate-limit";
import { choosePlatformCeiling } from "@/lib/server/rate-limit/limit-policy";
import { getPlatformRateLimitStore } from "@/lib/server/rate-limit/platform-rate-limit-store-instance";

/** How long a mail waits for the platform counter: the bound `submit-contact.ts` already gives the sent mark. Past it
 *  the mail is sent, since a counter that does not answer must not stop it (D8). */
export const PLATFORM_MAIL_CEILING_DEADLINE_MS = 1000;

/** What a mail the ceiling refused is answered with: the sender's own word for a spent quota, given before any request,
 *  so it carries no status. A caller reads it as it reads the provider's, and it is not retried (ADR 0164 decision 8). */
export const MAIL_REFUSED_BY_PLATFORM_CEILING: MailOutcome = Object.freeze({
  ok: false,
  kind: "quota-spent",
});

/** Grepped for in a platform log view, so it is one literal and not assembled. */
const LINE_LABEL = "[platform-ceiling]";

/** The name of the ceiling a line is about, taken from the chosen `PlatformCeiling` and from no other list, or `none`
 *  when no ceiling could be chosen. */
type CeilingName = string;

/**
 * The only two lines the mail ceiling writes. Neither names an organization, a recipient, a key or an error: a ceiling
 * is platform-wide, and `cause` is one of the judge's closed list.
 */
export type PlatformCeilingLine =
  | {
      readonly event: "platform-ceiling-refused";
      readonly ceiling: CeilingName;
    }
  | {
      readonly event: "platform-ceiling-unavailable";
      readonly ceiling: CeilingName;
      readonly cause: UnavailableCause;
    };

/**
 * Counts one hit in the platform's mail bucket before each send, and sends the message unchanged when the count is
 * within the ceiling. Past it the message is not sent and the answer is `quota-spent`. A counter that cannot answer, by
 * a rejection, a deadline, a missing digest secret or a ceiling that cannot be chosen, lets the mail through with one
 * line: Lemnaria's mail must not stop for a missing table (D8). The message and the inner sender's outcome pass
 * through as they are, and the inner sender is never called for a refused mail.
 *
 * It counts attempts and not deliveries: the hit is taken before the inner sender is called, so a message the inner
 * sender cannot send and a send the provider fails spend the day's figure as a delivered mail does.
 */
export function guardedByPlatformMailCeiling<Message>(
  send: (message: Message) => Promise<MailOutcome>,
  environment: MailEnvironment,
): (message: Message) => Promise<MailOutcome> {
  return async (message) => {
    const verdict = await verdictOnOneMail(environment);
    return verdict === "refused"
      ? MAIL_REFUSED_BY_PLATFORM_CEILING
      : send(message);
  };
}

async function verdictOnOneMail(
  environment: MailEnvironment,
): Promise<"allowed" | "refused"> {
  let ceilingName: CeilingName = "none";
  try {
    const choice = choosePlatformCeiling(environment, "mail-sent");
    if (choice.status === "unavailable") {
      return allowedBecauseUnavailable(ceilingName, "policy-misconfigured");
    }
    ceilingName = choice.ceiling.name;
    const decision = await enforcePlatformCeiling({
      subject: subjectOfWholePlatform(),
      digester: readDigester(environment),
      ceiling: choice.ceiling,
      store: getPlatformRateLimitStore(),
      instant: new Date(),
      deadlineMs: PLATFORM_MAIL_CEILING_DEADLINE_MS,
    });
    if (decision.kind === "allow") return "allowed";
    if (decision.kind === "refuse") return refused(ceilingName);
    return allowedBecauseUnavailable(ceilingName, decision.cause);
  } catch {
    return allowedBecauseUnavailable(ceilingName, "judgement-failed");
  }
}

function refused(ceiling: CeilingName): "refused" {
  writeLine({ event: "platform-ceiling-refused", ceiling });
  return "refused";
}

function allowedBecauseUnavailable(
  ceiling: CeilingName,
  cause: UnavailableCause,
): "allowed" {
  writeLine({ event: "platform-ceiling-unavailable", ceiling, cause });
  return "allowed";
}

/** A diagnostic that can fail must not replace what it reports, so a transport that throws is silent. */
function writeLine(line: PlatformCeilingLine): void {
  const write =
    line.event === "platform-ceiling-refused" ? console.warn : console.error;
  try {
    write(LINE_LABEL, line);
  } catch {
    // Nothing is left to report a failed report with.
  }
}
