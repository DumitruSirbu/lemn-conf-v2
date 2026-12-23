import "server-only";

import {
  FAKE_SENDER_WARNING,
  type MailSenderCreation,
} from "@/lib/server/mail/create-mail-sender";
import type { CustomerMailSender } from "@/lib/server/mail/customer-mail";
import { createFakeCustomerMailSender } from "@/lib/server/mail/fake-mail-sender";
import { createGmailCustomerMailSender } from "@/lib/server/mail/gmail-mail-sender";
import {
  readMailConfiguration,
  type MailEnvironment,
} from "@/lib/server/mail/mail-configuration";
import type { MailSenderIdentity } from "@/lib/server/mail/mail-identity";
import { guardedByPlatformMailCeiling } from "@/lib/server/mail/platform-mail-ceiling";
import { selectMailSender } from "@/lib/server/mail/select-mail-sender";

/** A customer sender, or the names of what keeps one from being built; never a value. */
export type CustomerMailSenderCreation =
  | { readonly kind: "sender"; readonly sender: CustomerMailSender }
  | Extract<MailSenderCreation, { readonly kind: "unavailable" }>;

/**
 * As `createMailSender`, with its selection: the same variables, the same flag and the same refusal of the flag beside
 * a mail variable. Like it, the only place that logs: one warning, made of constants, when it builds the fake. Like it,
 * the sender it returns counts each send in the platform's mail ceiling first, which one sender serves for every
 * organization. `identity` is required: there is no default sender name.
 */
export function createCustomerMailSender(
  environment: MailEnvironment,
  identity: MailSenderIdentity,
): CustomerMailSenderCreation {
  const selection = selectMailSender(environment);
  if (selection.kind === "unavailable") return selection;
  if (selection.kind === "fake") return buildFake(environment, identity);
  return buildProvider(environment, identity);
}

function buildFake(
  environment: MailEnvironment,
  identity: MailSenderIdentity,
): CustomerMailSenderCreation {
  console.warn(FAKE_SENDER_WARNING);
  const fake = createFakeCustomerMailSender([], identity);
  return {
    kind: "sender",
    sender: {
      audience: fake.audience,
      send: guardedByPlatformMailCeiling(
        (message) => fake.send(message),
        environment,
      ),
    },
  };
}

function buildProvider(
  environment: MailEnvironment,
  identity: MailSenderIdentity,
): CustomerMailSenderCreation {
  const configured = readMailConfiguration(environment);
  if (configured.status === "unavailable") {
    return { kind: "unavailable", variables: configured.variables };
  }
  const provider = createGmailCustomerMailSender(
    configured.configuration,
    identity,
  );
  return {
    kind: "sender",
    sender: {
      audience: provider.audience,
      send: guardedByPlatformMailCeiling(
        (message) => provider.send(message),
        environment,
      ),
    },
  };
}
