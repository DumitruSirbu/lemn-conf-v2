import { isSubdomainShape } from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { judgeTenantSubdomainHost } from "@/lib/server/organization/tenant-subdomain-host";

import { readSource, sourceFilesMatching } from "../server-source-support";

// The miss path's host predicate (parent plan 5.4 step 3): a host the snapshot does not hold is looked up only when it has
// exactly one label before the tenant apex and that label passes `isSubdomainShape`. Anything else costs no query.

const APEX = "sirbu.xyz";

function judge(host: unknown, apex = APEX) {
  return judgeTenantSubdomainHost(host, apex);
}

function withoutComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

describe("judgeTenantSubdomainHost", () => {
  it.each([
    ["acme.sirbu.xyz", "acme"],
    ["a-b-c.sirbu.xyz", "a-b-c"],
    ["abc.sirbu.xyz", "abc"],
    ["a1b2.sirbu.xyz", "a1b2"],
    [`${"a".repeat(40)}.sirbu.xyz`, "a".repeat(40)],
  ])("takes %s as a candidate named by its one label", (host, label) => {
    expect(judge(host)).toEqual({ kind: "candidate", label });
  });

  it.each([
    ["admin.sirbu.xyz", "admin"],
    ["www.sirbu.xyz", "www"],
    ["signup.sirbu.xyz", "signup"],
    ["lemnaria.sirbu.xyz", "lemnaria"],
  ])(
    "still takes the reserved word %s as a candidate: a reserved name may have been mapped by the owner, and the predicate is not judgeSubdomain",
    (host, label) => {
      expect(judge(host)).toEqual({ kind: "candidate", label });
    },
  );

  it.each([
    ["the apex itself", "sirbu.xyz"],
    ["a host of another domain", "acme.other.example"],
    ["a host that only ends in the apex's letters", "acmesirbu.xyz"],
    ["a host that only ends in the apex", "acme.notsirbu.xyz"],
    ["a trailing dot", "acme.sirbu.xyz."],
    ["a port", "acme.sirbu.xyz:3000"],
    ["upper case in the apex", "acme.SIRBU.xyz"],
    ["a path", "acme.sirbu.xyz/x"],
    ["the empty string", ""],
  ])("costs no query for %s: outside the apex", (_name, host) => {
    expect(judge(host)).toEqual({
      kind: "not-a-candidate",
      reason: "outside-the-apex",
    });
  });

  it.each([
    ["two labels", "abc.other.sirbu.xyz"],
    ["three labels", "a.b.c.sirbu.xyz"],
    ["an empty label", ".sirbu.xyz"],
    ["an empty label before one", "a..sirbu.xyz"],
    ["the apex repeated", "sirbu.xyz.sirbu.xyz"],
  ])("costs no query for %s: not one label before the apex", (_name, host) => {
    expect(judge(host)).toEqual({
      kind: "not-a-candidate",
      reason: "not-one-label",
    });
  });

  it.each([
    ["two characters", "ab.sirbu.xyz"],
    ["41 characters", `${"a".repeat(41)}.sirbu.xyz`],
    ["upper case", "Acme.sirbu.xyz"],
    ["a leading hyphen", "-acme.sirbu.xyz"],
    ["a trailing hyphen", "acme-.sirbu.xyz"],
    ["an underscore", "ac_me.sirbu.xyz"],
    ["a Unicode letter", "bücher.sirbu.xyz"],
    [
      "punycode, hyphens in the third and fourth place",
      "xn--bcher-kva.sirbu.xyz",
    ],
    ["a space", "ac me.sirbu.xyz"],
    ["a scheme in front", "https://acme.sirbu.xyz"],
    ["a newline", "acme\n.sirbu.xyz"],
  ])(
    "costs no query for a label with %s: not a subdomain shape",
    (_name, host) => {
      expect(judge(host)).toEqual({
        kind: "not-a-candidate",
        reason: "not-a-subdomain-shape",
      });
    },
  );

  it("refuses what is not a string", () => {
    for (const host of [undefined, null, 7, {}, ["acme.sirbu.xyz"]]) {
      expect(judge(host).kind).toBe("not-a-candidate");
    }
  });

  it("works under a one-label apex, which a browser check on `*.localhost` uses", () => {
    expect(judge("acme.localhost", "localhost")).toEqual({
      kind: "candidate",
      label: "acme",
    });
    expect(judge("abc.other.localhost", "localhost").kind).toBe(
      "not-a-candidate",
    );
  });

  it("is a candidate exactly for `<label>.<apex>` with one label that passes isSubdomainShape, over any text", () => {
    const hostLike = fc.oneof(
      fc.stringMatching(/^[a-z0-9.-]{0,20}$/).map((text) => `${text}.${APEX}`),
      fc.string({ maxLength: 30 }).map((text) => `${text}.${APEX}`),
      fc.string({ maxLength: 40 }),
    );

    fc.assert(
      fc.property(hostLike, (host) => {
        const suffix = `.${APEX}`;
        const label = host.endsWith(suffix)
          ? host.slice(0, host.length - suffix.length)
          : undefined;
        const isExpected =
          label !== undefined &&
          !label.includes(".") &&
          isSubdomainShape(label);

        const answer = judge(host);

        expect(answer.kind === "candidate").toBe(isExpected);
        if (answer.kind === "candidate") expect(answer.label).toBe(label);
      }),
      { seed: 23_052_103, numRuns: 3_000 },
    );
  });

  it("names the label and never the slug rules of judgeSubdomain: the module does not import them", () => {
    const source = withoutComments(
      readSource("lib/server/organization/tenant-subdomain-host.ts"),
    );

    expect(source).not.toMatch(/judgeSubdomain|RESERVED_SUBDOMAINS/);
    expect(source).toContain("isSubdomainShape");
  });

  it("is imported by the miss path's gate alone (M23 W4b-S3), so no other behaviour moves until the wave takes it", () => {
    expect(
      sourceFilesMatching(
        /from "@\/lib\/server\/organization\/tenant-subdomain-host"/,
      ),
    ).toEqual(["lib/server/organization/host-miss-allowance.ts"]);
  });
});
