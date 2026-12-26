import { describe, expect, it } from "vitest";

import {
  accountExportFileNameOf,
  accountExportResponse,
} from "@/lib/server/account/account-responses";

/**
 * A mutation hole of the W2 S5 sweep: letting the slug rule take a dot, `[a-z0-9.-]`, left every test green, because
 * the slug generators of the earlier property never produce one and the fixed list has none that is not also unsafe in
 * another way. A slug the table does not hold (a lower-case DNS label, so no dot) is left out of the name, and the
 * file is the one every answer for a download may fall back to. A dot would put `.`, `..` or `a.b` in front of the
 * suffix, a name that reads as an extension or as a dot-file.
 */
const FALLBACK = "account-data.json";

describe("the export file's name, for a slug with a dot or another mark a DNS label has not", () => {
  it.each([
    ["a single dot", "."],
    ["two dots", ".."],
    ["a dot inside", "a.b"],
    ["a leading dot", ".acme"],
    ["a trailing dot", "acme."],
    ["a domain", "acme.example"],
    ["an underscore", "a_b"],
    ["a plus", "a+b"],
    ["an at sign", "a@b"],
    ["a colon", "a:b"],
    ["a percent escape", "a%2fb"],
    ["a space at the end", "acme "],
  ])("names no organization for %s", (_name, slug) => {
    expect(accountExportFileNameOf(slug)).toBe(FALLBACK);
    expect(
      accountExportResponse("{}", slug).headers.get("content-disposition"),
    ).toBe(`attachment; filename="${FALLBACK}"`);
  });

  it.each(["a", "acme", "acme-2", "a-b-c", "0", "-", "a".repeat(63)])(
    "names the organization for the label %s (the control)",
    (slug) => {
      expect(accountExportFileNameOf(slug)).toBe(`${slug}-${FALLBACK}`);
    },
  );
});
