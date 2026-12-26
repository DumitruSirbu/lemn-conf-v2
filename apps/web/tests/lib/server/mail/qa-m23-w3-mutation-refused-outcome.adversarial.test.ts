import { describe, expect, it } from "vitest";

import { MAIL_REFUSED_BY_PLATFORM_CEILING } from "@/lib/server/mail/platform-mail-ceiling";

/**
 * A mutation hole of the W3 S3 sweep: leaving the refused outcome a plain object instead of a frozen one left every test
 * green. The ceiling hands this one object, by reference, to every caller of every mail path whenever it refuses, so a
 * caller that wrote to it (a retry marker, a status) would change the answer every later refused mail is given.
 */
describe("the answer a mail the platform ceiling refused is given", () => {
  it("is one quota-spent outcome with no status and no request behind it", () => {
    expect(MAIL_REFUSED_BY_PLATFORM_CEILING).toEqual({
      ok: false,
      kind: "quota-spent",
    });
  });

  it("is frozen, so no caller can change what the next refused mail is answered with", () => {
    expect(Object.isFrozen(MAIL_REFUSED_BY_PLATFORM_CEILING)).toBe(true);
    expect(() => {
      (MAIL_REFUSED_BY_PLATFORM_CEILING as { kind: string }).kind = "sent";
    }).toThrow(TypeError);
    expect(() => {
      (MAIL_REFUSED_BY_PLATFORM_CEILING as Record<string, unknown>).retry =
        true;
    }).toThrow(TypeError);
    expect(MAIL_REFUSED_BY_PLATFORM_CEILING).toEqual({
      ok: false,
      kind: "quota-spent",
    });
  });
});
