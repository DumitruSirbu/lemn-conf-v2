import {
  accountMailLocaleOf,
  buildAccountMail,
  type AccountMailContent,
  type AccountMailRequest,
} from "@/lib/server/mail/account-mail-messages";
import type { DeployedMessages } from "@/lib/server/translations/effective-messages";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

const FILES_OF_LOCALE: Readonly<Record<"ro" | "ru", DeployedMessages>> = {
  ro: roMessages,
  ru: ruMessages as DeployedMessages,
};

/**
 * The mail as the files alone would write it: what `queueAccountMail` sends when the translation store has nothing to
 * add. A test about a mail's wording, structure or links reads it through this, so the pure builder is exercised on the
 * files without a store in the way (`buildAccountMail` takes the catalogue as an argument and does no I/O).
 */
export function buildAccountMailFromFiles(
  request: AccountMailRequest,
): AccountMailContent {
  return buildAccountMail(
    request,
    FILES_OF_LOCALE[accountMailLocaleOf(request.locale)],
  );
}
