import { domainToASCII } from "node:url";

import { describe, expect, it } from "vitest";

import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";

import { readMailModuleSource } from "./mail-test-support";

describe("asciiMailboxOf: the one predicate for an address a mail goes to or is answered at", () => {
  it.each([
    ["a plain mailbox", "shop@acme.example", "shop@acme.example"],
    [
      "a mailbox with a Unicode domain, written with the ASCII one",
      "shop@bücher.example",
      "shop@xn--bcher-kva.example",
    ],
    [
      "a mailbox with a tag",
      "shop+kitchens@acme.example",
      "shop+kitchens@acme.example",
    ],
  ])(
    "answers %s as the form the transport writes",
    (_name, address, written) => {
      expect(asciiMailboxOf(address)).toBe(written);
    },
  );

  it.each([
    ["several mailboxes", "a@b.example, c@d.example"],
    ["a display name", "Shop <shop@acme.example>"],
    ["a trailing newline", "shop@acme.example\n"],
    ["no domain", "shop@"],
    ["no at sign", "shop.acme.example"],
    ["an empty string", ""],
  ])("answers nothing for %s", (_name, address) => {
    expect(asciiMailboxOf(address)).toBeUndefined();
  });

  it("answers nothing for a value that is not a string", () => {
    for (const value of [undefined, null, 7, {}, ["a@b.example"]]) {
      expect(asciiMailboxOf(value)).toBeUndefined();
    }
  });

  it("judges the length on the written form: 214 characters as stored and over 254 in ASCII is no address", () => {
    const label = (offset: number) =>
      Array.from({ length: 20 }, (_, at) =>
        String.fromCharCode(0x4e00 + offset * 500 + at * 7),
      ).join("");
    const domain = `${[0, 1, 2, 3, 4].map(label).join(".")}.example`;
    const address = `${"a".repeat(64)}@${domain}`;
    const written = `${"a".repeat(64)}@${domainToASCII(domain)}`;
    expect(address.length).toBeLessThanOrEqual(254);
    expect(written.length).toBeGreaterThan(254);

    expect(asciiMailboxOf(address)).toBeUndefined();
  });

  it("takes 254 characters and refuses 255, the longest SMTP carries", () => {
    const domainOf = (last: number) =>
      `${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(last)}`;
    const longest = `${"a".repeat(64)}@${domainOf(61)}`;
    const oneOver = `${"a".repeat(64)}@${domainOf(62)}`;
    expect(longest).toHaveLength(254);
    expect(oneOver).toHaveLength(255);

    expect(asciiMailboxOf(longest)).toBe(longest);
    expect(asciiMailboxOf(oneOver)).toBeUndefined();
  });

  it("is the only definition: customer-mail and the adapters import it and define none", () => {
    for (const module of [
      "customer-mail.ts",
      "gmail-mail-sender.ts",
      "smtp-mail-sender.ts",
    ]) {
      expect(readMailModuleSource(module)).not.toMatch(
        /function asciiMailboxOf|MAX_MAILBOX_LENGTH/,
      );
    }
  });
});
