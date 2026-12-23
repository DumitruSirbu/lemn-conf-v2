import { describe, expect, expectTypeOf, it } from "vitest";

import {
  isRetryableMailFailure,
  isSendableMailMessage,
  sendableCopyOf,
  MAIL_ACCEPTED,
  MAIL_FAILURE_KINDS,
  MAIL_REFUSED_UNSENT,
  REFUSING_MAIL_SENDER,
  type MailFailureKind,
  type MailMessage,
} from "@/lib/server/mail/mail-sender";

import {
  PROCESS_ENV_OR_BUILD_MODE,
  readMailModuleSource,
} from "./mail-test-support";

describe("the mail port's failure kinds", () => {
  it("are exactly the seven the port promises, so a caller's switch stays exhaustive", () => {
    expect([...MAIL_FAILURE_KINDS].sort()).toEqual(
      [
        "busy",
        "payload-mismatch",
        "quota-spent",
        "refused",
        "timed-out",
        "unreachable",
        "unreadable-answer",
      ].sort(),
    );
  });
});

describe("isRetryableMailFailure", () => {
  const expectedRetryability: Record<MailFailureKind, boolean> = {
    "unreadable-answer": true,
    busy: true,
    unreachable: true,
    "timed-out": true,
    "payload-mismatch": false,
    "quota-spent": false,
    refused: false,
  };

  it.each(MAIL_FAILURE_KINDS)("answers for %s as the port promises", (kind) => {
    expect(isRetryableMailFailure(kind)).toBe(expectedRetryability[kind]);
  });

  it("never retries a request the provider will refuse again, or one whose bytes changed", () => {
    expect(isRetryableMailFailure("refused")).toBe(false);
    expect(isRetryableMailFailure("payload-mismatch")).toBe(false);
  });

  it("does not retry a spent quota automatically", () => {
    expect(isRetryableMailFailure("quota-spent")).toBe(false);
  });
});

describe("MAIL_ACCEPTED", () => {
  it("is a success value that a caller cannot alter for the next reader", () => {
    expect(MAIL_ACCEPTED).toEqual({ ok: true });
    expect(Object.isFrozen(MAIL_ACCEPTED)).toBe(true);
  });
});

describe("MAIL_REFUSED_UNSENT", () => {
  it("is a refusal of ours with no status, since no request was made", () => {
    expect(MAIL_REFUSED_UNSENT).toEqual({ ok: false, kind: "refused" });
    expect(Object.isFrozen(MAIL_REFUSED_UNSENT)).toBe(true);
  });
});

describe("REFUSING_MAIL_SENDER", () => {
  it("refuses every message unsent, with the one refusal of ours, and cannot be changed by a holder", async () => {
    const outcome = await REFUSING_MAIL_SENDER.send({
      key: "k/1",
      subject: "s",
      text: "t",
    });

    expect(outcome).toBe(MAIL_REFUSED_UNSENT);
    expect(Object.isFrozen(REFUSING_MAIL_SENDER)).toBe(true);
  });

  it("is the value a recipient of none is given, so no factory writes a sender of its own for it", () => {
    const code = readMailModuleSource("create-mail-sender.ts");

    expect(code).toContain("REFUSING_MAIL_SENDER");
    expect(code).not.toMatch(/function refusingSender/);
  });
});

const SENDABLE: MailMessage = {
  key: "lead-notification/req-1",
  subject: "Cerere din configurator LM-ABCD2345",
  text: "line one\nline two\n",
};

function messageWith(change: Partial<MailMessage>): MailMessage {
  return { ...SENDABLE, ...change };
}

describe("isSendableMailMessage", () => {
  it("accepts a key, a one-line subject and a multi-line text", () => {
    expect(isSendableMailMessage(SENDABLE)).toBe(true);
  });

  it.each([
    ["a key of 1 character", "k"],
    ["a key of 256 characters", "k".repeat(256)],
    ["the lowest visible ASCII", "!"],
    ["the highest visible ASCII", "~"],
  ])("accepts %s", (_label, key) => {
    expect(isSendableMailMessage(messageWith({ key }))).toBe(true);
  });

  it.each([
    ["an empty key", ""],
    ["a key of 257 characters", "k".repeat(257)],
    ["a space", "a b"],
    ["a line feed", "a\nb"],
    ["a carriage return", "a\rb"],
    ["a tab", "a\tb"],
    ["a NUL", "a\u0000b"],
    ["DEL", "a\u007fb"],
    ["a non-ASCII letter", "kéy"],
    ["a line separator", "a\u2028b"],
  ])("refuses %s in the key", (_label, key) => {
    expect(isSendableMailMessage(messageWith({ key }))).toBe(false);
  });

  it.each([
    ["empty", ""],
    ["a line feed", "a\nb"],
    ["a carriage return", "a\rb"],
    ["a tab", "a\tb"],
    ["a NUL", "a\u0000b"],
    ["a C1 control", "a\u0085b"],
    ["a line separator", "a\u2028b"],
    ["a paragraph separator", "a\u2029b"],
  ])("refuses a subject that is %s", (_label, subject) => {
    expect(isSendableMailMessage(messageWith({ subject }))).toBe(false);
  });

  it("refuses an empty text, and accepts a text of one character", () => {
    expect(isSendableMailMessage(messageWith({ text: "" }))).toBe(false);
    expect(isSendableMailMessage(messageWith({ text: "t" }))).toBe(true);
  });

  it("accepts a subject with non-ASCII letters", () => {
    expect(isSendableMailMessage(messageWith({ subject: "Cerere ж" }))).toBe(
      true,
    );
  });

  it("refuses members that are not text, without throwing", () => {
    for (const member of ["key", "subject", "text"]) {
      const message = { ...SENDABLE, [member]: 42 } as unknown as MailMessage;

      expect(isSendableMailMessage(message)).toBe(false);
    }
  });

  it("decides the key's every character across the 16-bit range", () => {
    const wronglyDecided: number[] = [];
    for (let code = 0; code <= 0xffff; code += 1) {
      const key = `k${String.fromCharCode(code)}k`;
      const isVisibleAscii = code >= 0x21 && code <= 0x7e;
      if (isSendableMailMessage(messageWith({ key })) !== isVisibleAscii) {
        wronglyDecided.push(code);
      }
    }

    expect(wronglyDecided).toEqual([]);
  });
});

function countingMessage(): { message: MailMessage; reads: () => number } {
  let reads = 0;
  const member = <T>(value: T) => ({
    get: () => {
      reads += 1;
      return value;
    },
    enumerable: true,
  });
  const message = Object.defineProperties(
    {},
    {
      key: member(SENDABLE.key),
      subject: member(SENDABLE.subject),
      text: member(SENDABLE.text),
    },
  ) as MailMessage;
  return { message, reads: () => reads };
}

describe("sendableCopyOf", () => {
  it("answers a frozen copy of the three members and nothing else", () => {
    const withExtras = { ...SENDABLE, to: "a@example.com" } as MailMessage;

    const copy = sendableCopyOf(withExtras);

    expect(copy).toEqual(SENDABLE);
    expect(Object.keys(copy ?? {})).toEqual(["key", "subject", "text"]);
    expect(Object.isFrozen(copy)).toBe(true);
    expect(copy).not.toBe(withExtras);
  });

  it("reads each member once", () => {
    const { message, reads } = countingMessage();

    sendableCopyOf(message);

    expect(reads()).toBe(3);
  });

  it("answers the value read at that one reading, whatever the message answers afterwards", () => {
    let reads = 0;
    const message = {
      get key() {
        reads += 1;
        return reads === 1 ? SENDABLE.key : "after\r\nBcc: x";
      },
      subject: SENDABLE.subject,
      text: SENDABLE.text,
    };

    expect(sendableCopyOf(message)?.key).toBe(SENDABLE.key);
  });

  it("answers nothing for a message that may not be sent, and for one that cannot be read", () => {
    const unreadable = {
      get key(): string {
        throw new Error("no key");
      },
      subject: "s",
      text: "t",
    };

    expect(sendableCopyOf(messageWith({ key: "has space" }))).toBeUndefined();
    expect(sendableCopyOf(unreadable)).toBeUndefined();
    expect(sendableCopyOf(null as unknown as MailMessage)).toBeUndefined();
  });
});

describe("MailMessage", () => {
  it("holds a key, a subject, a text and an html alternative and nothing else, so no recipient or sender can be set", () => {
    expectTypeOf<keyof MailMessage>().toEqualTypeOf<
      "key" | "subject" | "text" | "html"
    >();
  });

  // The guard is the compiler's: this file is typechecked, and the directive fails it if the literal is legal.
  it("rejects a recipient written into a message literal at typecheck", () => {
    const message: MailMessage = {
      key: "k",
      subject: "s",
      text: "t",
      // @ts-expect-error a message names no recipient; the adapter fills the configured inbox
      to: "customer@example.com",
    };

    expect(message.key).toBe("k");
  });
});

describe("mail-sender.ts", () => {
  it("reads source: names neither the process environment nor the build mode", () => {
    expect(readMailModuleSource("mail-sender.ts")).not.toMatch(
      PROCESS_ENV_OR_BUILD_MODE,
    );
  });

  it("reads source: names no provider", () => {
    expect(readMailModuleSource("mail-sender.ts")).not.toMatch(/resend/i);
  });
});
