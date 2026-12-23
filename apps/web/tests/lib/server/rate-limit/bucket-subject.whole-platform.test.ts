import { describe, expect, it } from "vitest";

import {
  isMadeSubject,
  subjectOfAccountId,
  subjectOfAddress,
  subjectOfNetworkBlock,
  subjectOfWholePlatform,
  subjectOfWriteCredentialHash,
  WHOLE_PLATFORM_KIND,
} from "@/lib/server/rate-limit/bucket-subject";

describe("subjectOfWholePlatform, the subject of what every organization shares", () => {
  it("is a subject a constructor made, of its own kind and one fixed text, taking no text at all", () => {
    const subject = subjectOfWholePlatform();

    expect(isMadeSubject(subject)).toBe(true);
    expect(subject.kind).toBe(WHOLE_PLATFORM_KIND);
    expect(subject.subject).toBe("platform");
    expect(subjectOfWholePlatform.length).toBe(0);
  });

  it("is frozen, and a copy of it is no subject", () => {
    const subject = subjectOfWholePlatform();

    expect(Object.isFrozen(subject)).toBe(true);
    expect(isMadeSubject({ ...subject })).toBe(false);
  });

  it("is the same bucket every time it is asked for: equal kind and text", () => {
    expect(subjectOfWholePlatform()).toEqual(subjectOfWholePlatform());
  });

  it("has a kind no other constructor makes, so the platform's text can never be another subject's key", () => {
    const others = [
      subjectOfNetworkBlock({ kind: "shared", subject: "" }),
      subjectOfNetworkBlock({ kind: "ipv4-block", subject: "192.0.2" }),
      subjectOfWriteCredentialHash("ab".repeat(32)),
      subjectOfAddress("a@x.md"),
      subjectOfAccountId("A".repeat(21)),
    ];

    expect(others.map(({ kind }) => kind)).not.toContain(WHOLE_PLATFORM_KIND);
  });
});
