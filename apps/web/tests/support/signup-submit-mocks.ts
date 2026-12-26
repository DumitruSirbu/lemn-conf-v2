import type {
  FakeMailSender,
  createFakeMailSender,
} from "@/lib/server/mail/fake-mail-sender";
import type { MailOutcome } from "@/lib/server/mail/mail-sender";
import type { mintEmailToken } from "@/lib/server/account/email-token";

import { drainAfterTasks, nextServerModule } from "./after-queue";

// What the `vi.mock` factories of the submit route's tests are made of: the fake sender the factory makes (observed
// through the instances it makes), a scheduler for `after()` that can refuse, and a count of the tokens that were
// minted. A module of its own with no import of `next/server`, because the mock of `next/server` is built from it.

/** What happened in the running test, in order, as the mocks of the token and the sender saw it; a test adds the rest. */
export const order: string[] = [];

/** Every fake the factory made in the running test, and the outcomes the next one is scripted with. */
export const senders = {
  made: [] as FakeMailSender[],
  scriptedOutcomes: [] as MailOutcome[],
};

export function forgetSenders(): void {
  order.length = 0;
  senders.made.length = 0;
  senders.scriptedOutcomes.length = 0;
}

/** The mails the fakes were handed, in order: the recipient is in each fake's addressing, never in the message. */
export function sentMails() {
  return senders.made.flatMap((fake) =>
    fake.sent.map((message) => ({ message, addressing: fake.addressing })),
  );
}

/** The `fake-mail-sender` module with the fake the factory makes recorded and scripted: a mock factory's body. */
export function fakeMailSenderModule(
  actual: typeof import("@/lib/server/mail/fake-mail-sender"),
) {
  return {
    ...actual,
    createFakeMailSender: (
      outcomes: Parameters<typeof createFakeMailSender>[0],
      addressing: Parameters<typeof createFakeMailSender>[1],
    ) => {
      const fake = actual.createFakeMailSender(
        senders.scriptedOutcomes.length > 0
          ? senders.scriptedOutcomes
          : outcomes,
        addressing,
      );
      senders.made.push(fake);
      order.push("sender");
      return fake;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// `after()`, which can refuse to schedule, and the tokens that were minted

export const scheduling = { isRefused: false };

/** `next/server` with `after` collected, as `nextServerModule` does, and refusing while `scheduling.isRefused`. */
export function nextServerWithRefusableAfter<Module extends object>(
  original: Module,
) {
  const collecting = nextServerModule(original);
  return {
    ...collecting,
    after: (task: () => unknown) => {
      if (scheduling.isRefused) throw new Error("after() has no request scope");
      collecting.after(task);
    },
  };
}

export { drainAfterTasks };

/** The tokens `mintEmailToken` made, so a test can look for each in every place it must not be. */
export const mintedTokens: string[] = [];

export function emailTokenModule(
  actual: typeof import("@/lib/server/account/email-token"),
) {
  return {
    ...actual,
    mintEmailToken: (): ReturnType<typeof mintEmailToken> => {
      const minted = actual.mintEmailToken();
      mintedTokens.push(minted.value);
      order.push("mint");
      return minted;
    },
  };
}

export function forgetMintedTokens(): void {
  mintedTokens.length = 0;
}
