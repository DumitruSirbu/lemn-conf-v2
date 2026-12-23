import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { readSource, sourceFilesMatching } from "./server-source-support";

/**
 * M23 W2b mini-review, re-check. What the new modules (`organization-first-line`, the branded name, the address rule that
 * moved into `plain-mailbox`) did to the module graph: a server-only module that a browser bundle can reach, and an
 * import cycle among the files the mini-review touched. Type-only imports are erased by the compiler and are not edges.
 */
const SOURCE_ROOT = resolve(import.meta.dirname, "../../../src");

function importsOf(file: string): string[] {
  const text = readFileSync(join(SOURCE_ROOT, file), "utf8");
  const edges: string[] = [];
  const statement =
    /(?:^|\n)\s*(?:import|export)\s+(?!type\b)([^;]*?)\s*from\s*["']([^"']+)["']|(?:^|\n)\s*import\s*["']([^"']+)["']/g;
  for (const match of text.matchAll(statement)) {
    const specifiers = match[1] ?? "";
    const isOnlyTypes =
      /^\{[^}]*\}$/.test(specifiers.trim()) &&
      specifiers
        .replace(/[{}]/g, "")
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part !== "")
        .every((part) => part.startsWith("type "));
    const target = match[2] ?? match[3];
    if (target !== undefined && !isOnlyTypes) edges.push(target);
  }
  return edges.map((target) => resolveImport(file, target)).filter(isString);
}

function isString(value: string | undefined): value is string {
  return value !== undefined;
}

function resolveImport(from: string, target: string): string | undefined {
  const base = target.startsWith("@/")
    ? target.slice(2)
    : target.startsWith(".")
      ? join(dirname(from), target)
      : undefined;
  if (base === undefined) return undefined;
  for (const candidate of [
    `${base}.ts`,
    `${base}.tsx`,
    join(base, "index.ts"),
    base,
  ]) {
    const absolute = join(SOURCE_ROOT, candidate);
    if (/\.(?:ts|tsx)$/.test(candidate) && existsSync(absolute)) {
      return candidate;
    }
  }
  return undefined;
}

function closureOf(roots: readonly string[]): Map<string, string> {
  const reached = new Map<string, string>();
  const queue = roots.map((root) => [root, root] as const);
  for (const [file, via] of queue) {
    if (reached.has(file)) continue;
    reached.set(file, via);
    for (const next of importsOf(file)) queue.push([next, file]);
  }
  return reached;
}

describe("what a browser bundle can reach", () => {
  const clientRoots = sourceFilesMatching(/^\s*["']use client["']/m);

  it("finds client modules to start from, or the walk below proves nothing", () => {
    expect(clientRoots.length).toBeGreaterThan(20);
  });

  it("reaches no module that imports `server-only`, from any `use client` module", () => {
    const serverOnly = new Set(
      sourceFilesMatching(/^\s*import\s+["']server-only["']/m),
    );
    const leaks = [...closureOf(clientRoots)].filter(([file]) =>
      serverOnly.has(file),
    );

    expect(leaks).toEqual([]);
  });

  it("keeps `usable-mail-display-name.ts`, which a browser form asks for the name rule, free of any server module and of `server-only`", () => {
    const reached = [
      ...closureOf(["mail/usable-mail-display-name.ts"]).keys(),
    ].filter((file) => file !== "mail/usable-mail-display-name.ts");

    expect(readSource("mail/usable-mail-display-name.ts")).not.toMatch(
      /^\s*import\s+["']server-only["']/m,
    );
    expect(reached.filter((file) => file.startsWith("lib/server/"))).toEqual(
      [],
    );
  });

  it("keeps the first-line writer and the claim it uses off any client module, and the client's name rule off the address rule", () => {
    const clientReach = new Set(closureOf(clientRoots).keys());

    for (const file of [
      "lib/server/organization/organization-first-line.ts",
      "lib/server/organization/organization-settings-reader.ts",
      "lib/server/organization/organization-mail-identity.ts",
      "lib/server/mail/plain-mailbox.ts",
    ]) {
      expect(clientReach.has(file), file).toBe(false);
    }
  });
});

function cycleThrough(
  start: string,
  edgesOf: (file: string) => string[] = importsOf,
): string[] | undefined {
  const path: string[] = [];
  const finished = new Set<string>();
  const visit = (file: string): string[] | undefined => {
    const at = path.indexOf(file);
    if (at !== -1) return [...path.slice(at), file];
    if (finished.has(file)) return undefined;
    path.push(file);
    for (const next of edgesOf(file)) {
      const found = visit(next);
      if (found !== undefined) return found;
    }
    path.pop();
    finished.add(file);
    return undefined;
  };
  return visit(start);
}

describe("an import cycle among the modules the mini-review touched", () => {
  const GRAPH: Record<string, string[]> = {
    a: ["b", "c"],
    b: ["d"],
    c: ["d"],
    d: [],
    x: ["y"],
    y: ["z"],
    z: ["x"],
  };
  const edgesOfGraph = (file: string): string[] => GRAPH[file] ?? [];

  it("finds a cycle in a planted graph, and none in a diamond", () => {
    expect(cycleThrough("x", edgesOfGraph)).toEqual(["x", "y", "z", "x"]);
    expect(cycleThrough("a", edgesOfGraph)).toBeUndefined();
  });

  const TOUCHED = [
    "lib/server/mail/create-mail-sender.ts",
    "lib/server/mail/customer-mail.ts",
    "lib/server/mail/gmail-mail-sender.ts",
    "lib/server/mail/mail-identity.ts",
    "lib/server/mail/mail-sender.ts",
    "lib/server/mail/plain-mailbox.ts",
    "lib/server/mail/smtp-mail-sender.ts",
    "lib/server/organization/organization-first-line.ts",
    "lib/server/organization/organization-mail-identity.ts",
    "lib/server/organization/organization-settings-reader.ts",
    "lib/server/public-origin.ts",
    "lib/server/translations/effective-messages.ts",
  ];

  it.each(TOUCHED)("%s is on no cycle of value imports", (file) => {
    expect(cycleThrough(file)).toBeUndefined();
  });

  it("walks the real graph: the reader's closure holds the first-line writer, the claim and the instance", () => {
    const reached = closureOf([
      "lib/server/organization/organization-settings-reader.ts",
    ]);

    expect([...reached.keys()]).toEqual(
      expect.arrayContaining([
        "lib/server/organization/organization-first-line.ts",
        "lib/server/organization/first-line-claim.ts",
        "lib/server/organization/organization-settings-instance.ts",
      ]),
    );
  });
});
