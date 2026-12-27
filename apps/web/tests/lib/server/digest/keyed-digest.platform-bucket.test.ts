import { describe, expect, it } from "vitest";

import {
  DIGEST_KEY_BYTES,
  DigestFieldsError,
  DigestPartError,
  encodeDigestInput,
  keyedDigest,
  type DigestInput,
} from "@/lib/server/digest/keyed-digest";

/** A key nobody would deploy: the bytes 0 to 31. */
const FAKE_KEY = Uint8Array.from({ length: DIGEST_KEY_BYTES }, (_, i) => i);

function platformBucket(
  policyName: string,
  subjectKind: string,
  subject: string,
): DigestInput {
  return {
    purpose: "platform-rate-limit-bucket",
    fields: { policyName, subjectKind, subject },
  };
}

describe("the platform ceiling's bucket, a purpose with no organization (D3)", () => {
  // Each digest below is from a second tool, over the encoding written beside it:
  // printf '%s' '<encoding>' | openssl dgst -sha256 -mac HMAC -macopt hexkey:<the key's 64 hex characters>
  // (OpenSSL; the same two values come from Python's hmac module.)
  it.each([
    [
      platformBucket(
        "platform-signup-submit-by-block-per-chisinau-day",
        "ipv4-block",
        "192.0.2",
      ),
      "26:platform-rate-limit-bucket,48:platform-signup-submit-by-block-per-chisinau-day,10:ipv4-block,7:192.0.2,",
      "c7c1bcb7fd74980d6121707381eecc1bdfa6e6d04fdd17f9e5aa3b62f122774a",
    ],
    [
      platformBucket(
        "platform-mail-sent-per-1440-utc-minutes",
        "whole-platform",
        "platform",
      ),
      "26:platform-rate-limit-bucket,39:platform-mail-sent-per-1440-utc-minutes,14:whole-platform,8:platform,",
      "b4bb78c85652691c8dabd5b8478d249411558bec63614fc6c30389d40833e8b0",
    ],
  ])(
    "encodes the purpose and its three fields and no other, and digests as the second tool does",
    (input, encoding, digest) => {
      expect(encodeDigestInput(input)).toBe(encoding);
      expect(keyedDigest(FAKE_KEY, input)).toBe(digest);
    },
  );

  it("refuses an organizationId field, so a ceiling's key cannot hold an organization even by mistake", () => {
    const withOrganization = {
      purpose: "platform-rate-limit-bucket",
      fields: {
        organizationId: "2",
        policyName: "p",
        subjectKind: "k",
        subject: "s",
      },
    } as unknown as DigestInput;

    expect(() => keyedDigest(FAKE_KEY, withOrganization)).toThrow(
      DigestFieldsError,
    );
    expect(() => encodeDigestInput(withOrganization)).toThrow(
      DigestFieldsError,
    );
  });

  it.each([
    ["a field short", { policyName: "p", subjectKind: "k" }],
    ["no fields", {}],
    [
      "a member beyond them",
      { policyName: "p", subjectKind: "k", subject: "s", extra: "x" },
    ],
    [
      "a symbol member beyond them",
      { policyName: "p", subjectKind: "k", subject: "s", [Symbol("x")]: "x" },
    ],
  ])("refuses fields with %s", (_label, fields) => {
    expect(() =>
      keyedDigest(FAKE_KEY, {
        purpose: "platform-rate-limit-bucket",
        fields,
      } as unknown as DigestInput),
    ).toThrow(DigestFieldsError);
  });

  it("refuses a field that is not text, naming the field and not its value", () => {
    const input = {
      purpose: "platform-rate-limit-bucket",
      fields: { policyName: "p", subjectKind: "k", subject: 7 },
    } as unknown as DigestInput;

    expect(() => keyedDigest(FAKE_KEY, input)).toThrow(
      new DigestPartError("subject"),
    );
  });

  it("is not the digest of an organization's bucket over the same three texts, whatever organization that is", () => {
    const platform = keyedDigest(FAKE_KEY, platformBucket("p", "k", "s"));

    for (const organizationId of ["1", "2", "3", ""]) {
      expect(
        keyedDigest(FAKE_KEY, {
          purpose: "rate-limit-bucket",
          fields: {
            organizationId,
            policyName: "p",
            subjectKind: "k",
            subject: "s",
          },
        }),
      ).not.toBe(platform);
    }
  });

  it("writes the fields in the purpose's order, whatever order the object lists them", () => {
    const reordered: DigestInput = {
      purpose: "platform-rate-limit-bucket",
      fields: { subject: "s", policyName: "p", subjectKind: "k" },
    };

    expect(keyedDigest(FAKE_KEY, reordered)).toBe(
      keyedDigest(FAKE_KEY, platformBucket("p", "k", "s")),
    );
  });

  it("keeps two ceilings, two kinds and two subjects apart, as each part carries its own length", () => {
    const digests = [
      platformBucket("ab", "c", "d"),
      platformBucket("a", "bc", "d"),
      platformBucket("a", "b", "cd"),
      platformBucket("a", "b", "c"),
    ].map((input) => keyedDigest(FAKE_KEY, input));

    expect(new Set(digests).size).toBe(digests.length);
  });
});
