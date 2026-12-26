import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * M18 W3, the S6 amendment (plan section 7, W3): every absolute URL a message carries (magic links, password and e-mail
 * tokens, share links, mail) is built from the organization's canonical domain or a configured base URL, never from the
 * request's host, because a forged `Host` resolves to the fallback organization and a link built from it would carry a
 * token to the attacker's host.
 *
 * No existing test says so: the resolver's tests prove which organization a host resolves to, not that nothing downstream
 * reads the host again. This census reads `apps/web/src` for every way server code reaches the request's own address, and
 * lists the files that do with why each is not a link builder. A new file that reads the request's address turns it red
 * until someone decides which kind it is.
 */
const SOURCE_ROOT = join(import.meta.dirname, "../src");

const READS_OF_THE_REQUESTS_OWN_ADDRESS: readonly RegExp[] = [
  /\bnextUrl\.(?:origin|host|hostname|href|protocol)\b/,
  /\b(?:request|req)\.url\b/,
  /\bnew URL\([^)]*\b(?:request|req)\b/,
  /\bNextResponse\.redirect\(/,
  /["']x-forwarded-(?:host|proto|port)["']/i,
  /\.get\(\s*["']host["']\s*\)/i,
];

/** File (relative to `src`, `/`-separated) to why it reads the address and builds no link from it. */
const ALLOWED_READERS: Readonly<Record<string, string>> = {
  "lib/server/cross-site-request.ts":
    "compares the Origin header with the request's own origin to refuse a cross-site write; builds nothing",
  "app/api/csp-reports/route.ts":
    "classifies a report's document-uri as own or foreign by the origin the report arrived at; builds nothing",
  "proxy.ts":
    "deletes the client's x-forwarded-host from the forwarded request, so nothing behind it can build one",
  "lib/server/organization/organization-locale-rule.ts":
    "the proxy's redirect, which only changes the language of the visitor's own address, for that visitor; builds nothing another person receives",
};

function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\s\/\/ .*$/gm, "");
}

function sourceFilesUnder(directory: string): string[] {
  return (readdirSync(directory, { recursive: true }) as string[])
    .filter((path) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path))
    .map((path) => path.split("\\").join("/"))
    .sort();
}

function readersIn(
  directory: string,
  files: readonly string[] = sourceFilesUnder(directory),
): string[] {
  return files.filter((file) => {
    const code = withoutComments(readFileSync(join(directory, file), "utf8"));
    return READS_OF_THE_REQUESTS_OWN_ADDRESS.some((read) => read.test(code));
  });
}

describe("no server code builds an absolute URL from the request it is serving (W1 review S6)", () => {
  it("finds the readers there are, so the scan reads real code", () => {
    expect(readersIn(SOURCE_ROOT)).toContain(
      "lib/server/cross-site-request.ts",
    );
  });

  it("finds no file reading the request's own address outside the ones listed, each of which builds no link", () => {
    const unlisted = readersIn(SOURCE_ROOT).filter(
      (file) => !Object.hasOwn(ALLOWED_READERS, file),
    );

    expect(unlisted).toEqual([]);
  });

  it("finds no listed file that stopped reading it, so the list does not outlive its reasons", () => {
    const readers = new Set(readersIn(SOURCE_ROOT));
    const stale = Object.keys(ALLOWED_READERS).filter(
      (file) => !readers.has(file),
    );

    expect(stale).toEqual([]);
  });

  it("finds a planted link builder, and not a comment that names one", () => {
    const planted = [
      "const link = `${request.nextUrl.origin}/reset?t=${token}`;",
      "const link = new URL('/reset', request.url).href;",
      "const host = headers.get('X-Forwarded-Host');",
      'const host = requestHeaders.get("host");',
      "return NextResponse.redirect(target);",
    ];
    const isRead = (code: string): boolean =>
      READS_OF_THE_REQUESTS_OWN_ADDRESS.some((read) =>
        read.test(withoutComments(code)),
      );

    expect(planted.filter(isRead)).toEqual(planted);
    expect(isRead("// request.url in a comment\n/* nextUrl.origin */")).toBe(
      false,
    );
  });
});
