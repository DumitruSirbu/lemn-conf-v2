import fc from "fast-check";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { config, proxy } from "../src/proxy";
import {
  cspResponseHeaderName,
  PRESET_IMAGE_CONTENT_SECURITY_POLICY,
} from "../src/lib/security-headers";

// Every path the framework answers the staff image route on gets the closed policy (M13 P-18). Measured on `next dev`
// 16.4.1: the exact shape and any one-segment id (percent-encoded or not) reach the handler; an encoded static
// segment, a trailing slash and a doubled slash do not; `%2e%2e` is normalised into a 404.

const ENFORCED_POLICY_HEADER = cspResponseHeaderName("enforce");
const ID = "abcdefghijklmnopqrstu";

function answerTo(path: string, method = "GET") {
  const answer = proxy(
    new NextRequest(new URL(path, "https://lemnaria.test"), { method }),
  );
  if (answer instanceof Promise) {
    throw new Error("an image path must never wait for a limiter's judgement");
  }
  return answer;
}

function policyOf(path: string, method = "GET"): string | null {
  return answerTo(path, method).headers.get(ENFORCED_POLICY_HEADER);
}

/** The paths the framework hands to the staff image handler: the exact shape, its id one segment of any content. */
describe("every path the staff image route answers on carries the closed policy", () => {
  it("whatever the id segment holds, percent-encoded or not, and whatever else is on the URL", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.stringMatching(/^[A-Za-z0-9_-]{1,40}$/),
          fc.stringMatching(/^[A-Za-z0-9_.~%-]{1,30}$/),
          fc.constantFrom(
            "a%2Fb",
            "..%2fx",
            "%2F",
            "%252e%252e",
            "%00",
            "é",
            "%E2%80%AE",
          ),
        ),
        fc.constantFrom("", "?x=1", "?/api/other", "?a=b&c=d#frag"),
        fc.constantFrom("GET", "POST", "HEAD", "PUT", "DELETE", "PATCH"),
        (id, tail, method) => {
          fc.pre(id !== "." && id !== ".." && !/^(%2e|\.)+$/i.test(id));

          const path = `/api/staff/presets/${id}/image${tail}`;

          expect(policyOf(path, method), path).toBe(
            PRESET_IMAGE_CONTENT_SECURITY_POLICY,
          );
        },
      ),
      { numRuns: 300 },
    );
  });

  it("sets it alone: no page policy, no report-only copy and no nonce on the answer", () => {
    const answer = answerTo(`/api/staff/presets/${ID}/image`);

    const headerNames = [...answer.headers.keys()].map((name) =>
      name.toLowerCase(),
    );
    expect(answer.headers.get(ENFORCED_POLICY_HEADER)).toBe(
      PRESET_IMAGE_CONTENT_SECURITY_POLICY,
    );
    const enforcedName = ENFORCED_POLICY_HEADER.toLowerCase();
    expect(headerNames.filter((name) => name.startsWith(enforcedName))).toEqual(
      [enforcedName],
    );
    expect(answer.headers.get(ENFORCED_POLICY_HEADER)).not.toMatch(/nonce-/);
  });

  it("is within the interceptor's matcher for every id, so the proxy runs on it at all", () => {
    const [broad] = config.matcher;
    const broadMatcher = new RegExp(`^${String(broad)}$`);
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z0-9_-]{21}$/), (id) => {
        expect(broadMatcher.test(`/api/staff/presets/${id}/image`)).toBe(true);
        expect(broadMatcher.test(`/api/presets/${id}/image`)).toBe(true);
      }),
    );
  });
});

describe("the closed policy is held by the path alone, not by a neighbour's shape", () => {
  const SEGMENT = fc.constantFrom(
    "api",
    "staff",
    "presets",
    "image",
    ID,
    "ro",
    "en",
    "x",
    "kitchens",
  );
  const oracle = (segments: readonly string[]): boolean =>
    (segments.length === 4 &&
      segments[0] === "api" &&
      segments[1] === "presets" &&
      segments[3] === "image") ||
    (segments.length === 5 &&
      segments[0] === "api" &&
      segments[1] === "staff" &&
      segments[2] === "presets" &&
      segments[4] === "image");

  it("is set on exactly the two image shapes over every path made of these segments", () => {
    fc.assert(
      fc.property(
        fc.array(SEGMENT, { minLength: 0, maxLength: 7 }),
        (segments) => {
          const path = `/${segments.join("/")}`;

          const isClosed =
            policyOf(path) === PRESET_IMAGE_CONTENT_SECURITY_POLICY;

          expect(isClosed, path).toBe(oracle(segments));
        },
      ),
      { numRuns: 500 },
    );
  });

  it.each([
    ["the staff list", "/api/staff/presets"],
    ["a staff preset's own address", `/api/staff/presets/${ID}`],
    ["a staff action on a preset", `/api/staff/presets/${ID}/visibility`],
    ["another staff family's image", `/api/staff/kitchens/${ID}/image`],
    ["an image with a segment after it", `/api/staff/presets/${ID}/image/x`],
    ["the staff image behind a locale", `/ro/api/staff/presets/${ID}/image`],
    ["a staff page", "/ro/staff/presets"],
  ])("leaves %s on the page policy", (_label, path) => {
    expect(policyOf(path)).not.toBe(PRESET_IMAGE_CONTENT_SECURITY_POLICY);
  });

  it("never lets an encoded static segment carry the closed policy by decoding it (the framework answers those with 404)", () => {
    for (const path of [
      `/api/staff/presets/${ID}/%69mage`,
      `/api/%73taff/presets/${ID}/image`,
      `/api/staff/presets%2F${ID}/image`,
    ]) {
      expect(policyOf(path), path).not.toBe(
        PRESET_IMAGE_CONTENT_SECURITY_POLICY,
      );
    }
  });
});
