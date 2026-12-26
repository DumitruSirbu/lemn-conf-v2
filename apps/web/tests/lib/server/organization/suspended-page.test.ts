import { describe, expect, it, vi } from "vitest";

import { suspendedPageHtml } from "@/lib/server/organization/suspended-page";

// The page a suspended organization's visitor reads: two sentences from the files, in the path's language, as text.

vi.mock("@/messages/ro.json", () => ({
  default: {
    designLoadError: {
      suspendedTitle: `<script>alert(1)</script> & "quoted" 'single'`,
      suspendedBody: `<a href="//example.com">x</a>`,
    },
  },
}));

describe("the page of a suspended organization, for words that hold markup", () => {
  it("writes both sentences as text, so the page has no script and no link", () => {
    const html = suspendedPageHtml("/ro");

    expect(html).not.toMatch(/<script|<a\b/i);
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&amp; &quot;quoted&quot; &#39;single&#39;");
    expect(html).toContain(
      "&lt;a href=&quot;//example.com&quot;&gt;x&lt;/a&gt;",
    );
  });

  it("keeps the title in the head and the heading, and the body in the one paragraph", () => {
    const html = suspendedPageHtml("/ro");

    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html.match(/<h1>/g)).toHaveLength(1);
    expect(html.match(/<p>/g)).toHaveLength(1);
    expect(html.startsWith('<!doctype html><html lang="ro">')).toBe(true);
  });

  it("says the same for a path that names no language as for the default one", () => {
    expect(suspendedPageHtml("/nonsense/page")).toBe(
      suspendedPageHtml("/ro/page"),
    );
  });

  it("is the same page for two requests, whatever their path below the language", () => {
    expect(suspendedPageHtml("/ro/d/abc")).toBe(suspendedPageHtml("/ro"));
  });
});
