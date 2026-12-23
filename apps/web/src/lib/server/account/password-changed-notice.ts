import "server-only";

import { after } from "next/server";

import { judgeAccountEmail } from "@lemnaria/configurator-domain";
import type { OrganizationId, StoredAccount } from "@lemnaria/persistence";

import { reportAccountEvent } from "@/lib/server/account/account-log";
import {
  prepareAccountMail,
  queueAccountMail,
} from "@/lib/server/account/queue-account-mail";

// The "your password was changed" notice, sent after the response of a reset or of a signed-in change. Both are
// earned, not asked for: a reset needs a live link that the reset request's own bucket bounds, and a change needs the
// current password that the password-check bucket bounds, so the notice counts no bucket of its own (ADR 0172
// Amendment B, item 2).

/**
 * A thrown value reaches the framework's log and a driver error can quote an address, so nothing is thrown out. The
 * organization is the caller's own and is held by the job from here: nothing inside `after()` resolves one.
 */
export function schedulePasswordChangedNotice(
  organization: OrganizationId,
  account: Pick<StoredAccount, "email" | "locale">,
): void {
  try {
    after(() => sendPasswordChangedNotice(organization, account));
  } catch {
    reportAccountEvent({
      organizationId: organization,
      event: "mail",
      outcome: "unavailable",
    });
  }
}

/** A stored address that the policy no longer accepts, an unavailable mailer or a failed send drops the notice and
 *  changes no answer; each is written down, without the address. */
async function sendPasswordChangedNotice(
  organization: OrganizationId,
  account: Pick<StoredAccount, "email" | "locale">,
): Promise<void> {
  try {
    if (!judgeAccountEmail(account.email).ok) {
      reportAccountEvent({
        organizationId: organization,
        event: "mail",
        outcome: "refused",
      });
      return;
    }
    const mail = await prepareAccountMail(organization);
    if (mail.kind === "unavailable") return;
    queueAccountMail(mail.readiness, {
      kind: "password-changed",
      recipient: account.email,
      locale: account.locale,
    });
  } catch {
    reportAccountEvent({
      organizationId: organization,
      event: "mail",
      outcome: "unavailable",
    });
  }
}
