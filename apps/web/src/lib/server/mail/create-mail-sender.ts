import "server-only";

import { createFakeMailSender } from "@/lib/server/mail/fake-mail-sender";
import { createGmailMailSender } from "@/lib/server/mail/gmail-mail-sender";
import {
  readMailConfiguration,
  type MailEnvironment,
  type MailVariableName,
} from "@/lib/server/mail/mail-configuration";
import type {
  DeliverableMailRecipient,
  ShopMailAddressing,
} from "@/lib/server/mail/mail-identity";
import {
  MAIL_REFUSED_UNSENT,
  type MailOutcome,
  type MailSender,
} from "@/lib/server/mail/mail-sender";
import { guardedByPlatformMailCeiling } from "@/lib/server/mail/platform-mail-ceiling";
import {
  FAKE_MAIL_FLAG,
  selectMailSender,
} from "@/lib/server/mail/select-mail-sender";

export const FAKE_SENDER_WARNING = `mail: the fake sender is in use (${FAKE_MAIL_FLAG}); no message leaves this server`;

/** A sender, or the names of what keeps one from being built; never a value. */
export type MailSenderCreation =
  | { readonly kind: "sender"; readonly sender: MailSender }
  | {
      readonly kind: "unavailable";
      readonly variables: readonly (MailVariableName | typeof FAKE_MAIL_FLAG)[];
    };

/**
 * The only module that imports the fake or the adapter, and the only one that logs: one warning, made
 * of constants, when it builds the fake. The password is read here and handed to the adapter, so no value
 * that holds it is returned. Whichever it builds, the sender it returns counts each send in the platform's mail
 * ceiling first (`guardedByPlatformMailCeiling`): that ceiling is the sender's, shared by every organization.
 * `addressing` is required: a recipient of `none` gets a sender that refuses every message and builds neither the
 * fake nor the adapter.
 */
export function createMailSender(
  environment: MailEnvironment,
  addressing: ShopMailAddressing,
): MailSenderCreation {
  const selection = selectMailSender(environment);
  if (selection.kind === "unavailable") return selection;
  if (selection.kind === "fake") return buildFake(environment, addressing);
  return buildProvider(environment, addressing);
}

/** What a recipient with no mailbox gets in place of an adapter or a fake: every message refused, nothing reached. */
function refusingSender(): MailSender {
  const send = (): Promise<MailOutcome> => Promise.resolve(MAIL_REFUSED_UNSENT);
  return { send };
}

function senderFor(
  addressing: ShopMailAddressing,
  buildSender: (
    deliverable: ShopMailAddressing<DeliverableMailRecipient>,
  ) => MailSender,
): MailSender {
  const { recipient, identity } = addressing;
  if (recipient.kind === "none") return refusingSender();
  return buildSender({ recipient, identity });
}

function buildFake(
  environment: MailEnvironment,
  addressing: ShopMailAddressing,
): MailSenderCreation {
  const fake = senderFor(addressing, (deliverable) => {
    console.warn(FAKE_SENDER_WARNING);
    return createFakeMailSender([], deliverable);
  });
  return {
    kind: "sender",
    sender: {
      send: guardedByPlatformMailCeiling(
        (message) => fake.send(message),
        environment,
      ),
    },
  };
}

function buildProvider(
  environment: MailEnvironment,
  addressing: ShopMailAddressing,
): MailSenderCreation {
  const configured = readMailConfiguration(environment);
  if (configured.status === "unavailable") {
    return { kind: "unavailable", variables: configured.variables };
  }
  const provider = senderFor(addressing, (deliverable) =>
    createGmailMailSender(configured.configuration, deliverable),
  );
  return {
    kind: "sender",
    sender: {
      send: guardedByPlatformMailCeiling(
        (message) => provider.send(message),
        environment,
      ),
    },
  };
}
