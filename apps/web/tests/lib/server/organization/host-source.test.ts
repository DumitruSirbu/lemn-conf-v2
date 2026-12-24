import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  selectHostSource,
  TRUSTED_HOST_SOURCE_VARIABLE,
} from "@/lib/server/organization/host-source";

const SWEEP_SEED = 20_261_212;
const SWEEP_RUNS = 400;

const NEAR_MISSES_OF_HOST = [
  "",
  " ",
  "Host",
  "HOST",
  " host",
  "host ",
  "host\n",
  "x-forwarded-host",
  "forwarded",
  "vercel",
  "__proto__",
  "constructor",
  "toString",
];

describe("TRUSTED_HOST_SOURCE selection (W3-4)", () => {
  it("reads no header and picks no source while the variable is absent", () => {
    expect(selectHostSource({})).toEqual({ kind: "none" });
    expect(
      selectHostSource({ [TRUSTED_HOST_SOURCE_VARIABLE]: undefined }),
    ).not.toEqual({ kind: "none" });
  });

  it("is not moved by what an environment inherits from its prototype", () => {
    const inherited = Object.create({
      [TRUSTED_HOST_SOURCE_VARIABLE]: "host",
    }) as Record<string, string>;

    expect(selectHostSource(inherited)).toEqual({ kind: "none" });
  });

  it("names the Host header for the one source it ships", () => {
    expect(
      selectHostSource({ [TRUSTED_HOST_SOURCE_VARIABLE]: "host" }),
    ).toEqual({ kind: "header", header: "host" });
  });

  it("is misconfigured for any string but the source's exact name, the empty string included", () => {
    const anyString = fc.oneof(
      fc.string(),
      fc.constantFrom(...NEAR_MISSES_OF_HOST),
    );

    fc.assert(
      fc.property(anyString, (value) => {
        const source = selectHostSource({
          [TRUSTED_HOST_SOURCE_VARIABLE]: value,
        });

        const expected =
          value === "host"
            ? { kind: "header", header: "host" }
            : { kind: "misconfigured", variable: TRUSTED_HOST_SOURCE_VARIABLE };
        expect(source).toEqual(expected);
      }),
      { seed: SWEEP_SEED, numRuns: SWEEP_RUNS },
    );
  });

  it("treats a variable that is present but undefined as misconfigured, as the network source does", () => {
    expect(
      selectHostSource({ [TRUSTED_HOST_SOURCE_VARIABLE]: undefined }),
    ).toEqual({
      kind: "misconfigured",
      variable: TRUSTED_HOST_SOURCE_VARIABLE,
    });
  });
});
