import { fc } from "@fast-check/vitest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createGmailMailSender } from "@/lib/server/mail/gmail-mail-sender";
import type { MailConfiguration } from "@/lib/server/mail/mail-configuration";
import { DEPLOYMENT_SHOP_ADDRESSING } from "@/lib/server/mail/mail-identity";
import { isUsableMailDisplayName } from "@/mail/usable-mail-display-name";

import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "./mail-test-support";
import {
  capturingMaker,
  headersOf,
  mailboxOf,
  present,
  valueOf,
} from "./qa-m23-w2b-s3a-support";

/**
 * M23 W2b S3b, adversarial: an encoded word that the rule cannot see in the name, formed only after the library has
 * quoted, folded, joined or itself encoded it. A reader that decodes the header once must show the name as it was
 * given, whatever the library wrote around it; if the library's output decoded to anything else, the rule would have
 * judged a text no reader shows.
 */
const CONFIGURATION: MailConfiguration = {
  senderAddress: "orders@mail.example.com",
  appPassword: "ZxQ8vK3pWmRt5Yn2",
  notificationAddress: "inbox@example.com",
};

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
});
afterEach(() => {
  releaseFetch();
  releaseNetwork();
});

const PIECES = [
  "=?",
  "?=",
  "?",
  "=",
  "utf-8",
  "UTF-8",
  "Q",
  "B",
  " ",
  "  ",
  "\u00e9",
  "\u0414",
  "\u65e5",
  "\u{1f600}",
  "x".repeat(30),
  "\u0414".repeat(25),
  '"',
  "\\",
  "=3D",
  "=0D=0A",
] as const;

async function fromHeaderNameOf(name: string): Promise<string> {
  const maker = capturingMaker();
  await createGmailMailSender(
    CONFIGURATION,
    {
      recipient: DEPLOYMENT_SHOP_ADDRESSING.recipient,
      identity: { kind: "organization", displayName: name },
    },
    maker.makeTransport,
  ).send({ key: "k/1", subject: "s", text: "t" });
  const { headers } = headersOf(present(maker.composed[0]).raw);
  return mailboxOf(valueOf(headers, "from")).name ?? "";
}

describe("a name the rule accepts, written by the library", () => {
  it("reads, after one decoding of the header, as the name that was given, whatever the library quoted, folded or encoded", async () => {
    const tally = { checked: 0, quoted: 0, encoded: 0, folded: 0 };

    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...PIECES), { minLength: 1, maxLength: 14 }),
        async (pieces) => {
          const name = pieces.join("");
          fc.pre(isUsableMailDisplayName(name));

          const shown = await fromHeaderNameOf(name);

          expect(shown.replace(/\s+/g, " ").trim()).toBe(
            name.replace(/\s+/g, " ").trim(),
          );
          tally.checked += 1;
          if (/\P{ASCII}/u.test(name)) tally.encoded += 1;
          else tally.quoted += 1;
          if (name.length > 60) tally.folded += 1;
        },
      ),
      { seed: 23_091_301, numRuns: 600 },
    );

    expect(tally.checked).toBeGreaterThan(200);
    expect(tally.quoted).toBeGreaterThan(40);
    expect(tally.encoded).toBeGreaterThan(40);
    expect(tally.folded).toBeGreaterThan(20);
  });

  it.each([
    [
      "an opener, a space and a closer that a fold could join",
      "=?utf-8?Q?x y?=",
    ],
    ["an opener cut by a long ASCII run", `=?utf-8?Q?${"x".repeat(80)}`],
    ["a closer that follows a library-encoded word", "\u00e9 ?="],
    ["an opener that precedes a library-encoded word", "=?utf-8?Q? \u00e9"],
    ["an encoded word split across non-ASCII text", "=?utf-8?Q?\u00e9?="],
  ])("shows %s as written", async (_label, name) => {
    if (!isUsableMailDisplayName(name)) {
      expect(isUsableMailDisplayName(name)).toBe(false);
      return;
    }
    const shown = await fromHeaderNameOf(name);

    expect(shown.replace(/\s+/g, " ").trim()).toBe(
      name.replace(/\s+/g, " ").trim(),
    );
  });
});
