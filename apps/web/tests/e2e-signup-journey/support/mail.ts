import { createHash } from "node:crypto";

import { MAIL_CONTROL_URL } from "../servers";
import type { DrawnToken } from "../../e2e-signup/support/sign-up-rows";

// What the mail double was sent, read through its loopback door. A message holds a sign-up's link, so nothing here
// prints one: a spec asserts on the facts these functions answer (a count, an address, a host, whether a link has the
// shape of a link), and the link itself goes only to the browser.

export interface DoubleMessage {
  readonly login: string | undefined;
  readonly envelopeFrom: string | undefined;
  readonly recipients: readonly string[];
  readonly headers: Readonly<Record<string, readonly string[]>>;
  readonly text: string;
  readonly html: string;
}

export async function messagesInTheDouble(): Promise<DoubleMessage[]> {
  const answer = await fetch(`${MAIL_CONTROL_URL}/messages`);
  if (!answer.ok) {
    throw new Error(`the mail double answered ${String(answer.status)}`);
  }
  return (await answer.json()) as DoubleMessage[];
}

const MESSAGE_WAIT_MS = 30_000;
const MESSAGE_POLL_MS = 250;

/** Waits until the double holds at least `count` messages, then answers all of them. */
export async function waitForMessages(count: number): Promise<DoubleMessage[]> {
  const deadline = Date.now() + MESSAGE_WAIT_MS;
  for (;;) {
    const messages = await messagesInTheDouble();
    if (messages.length >= count || Date.now() > deadline) return messages;
    await new Promise((resolve) => setTimeout(resolve, MESSAGE_POLL_MS));
  }
}

export interface SenderName {
  readonly name: string;
  readonly address: string;
}

/** `Name <address>`, quoted or not, as the From header carries it. */
export function senderOf(header: string | undefined): SenderName | undefined {
  const match = /^"?([^"<]*?)"?\s*<([^>]+)>$/.exec(header?.trim() ?? "");
  return match === null
    ? undefined
    : { name: match[1] ?? "", address: match[2] ?? "" };
}

const LINK_PATTERN = /https:\/\/[^\s"'<>)]+/g;

export function linksIn(message: DoubleMessage): URL[] {
  const found = `${message.text}\n${message.html}`.match(LINK_PATTERN) ?? [];
  return [...new Set(found)].map((link) => new URL(link));
}

export interface VerifyLink {
  readonly url: string;
  readonly token: DrawnToken;
}

const TOKEN_FRAGMENT = /^#t=([A-Za-z0-9_-]{43})$/;

/** The one link of the message that carries a sign-up token, with the token as the table keeps it (its SHA-256). */
export function verifyLinkOf(message: DoubleMessage): VerifyLink | undefined {
  const carrying = linksIn(message).filter((link) =>
    TOKEN_FRAGMENT.test(link.hash),
  );
  const [only] = carrying;
  const value = TOKEN_FRAGMENT.exec(only?.hash ?? "")?.[1];
  if (carrying.length !== 1 || only === undefined || value === undefined) {
    return undefined;
  }
  return {
    url: only.href,
    token: {
      value,
      hash: createHash("sha256").update(value, "utf8").digest("hex"),
    },
  };
}
