import { fc } from "@fast-check/vitest";
import type { OrganizationId } from "@lemnaria/persistence";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  encodeDigestInput,
  keyedDigest,
  type DigestInput,
} from "@/lib/server/digest/keyed-digest";
import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";
import { judgeCspReport } from "@/lib/server/csp/judge-csp-report";
import {
  judgeAccountBlock,
  judgeAccountSubject,
} from "@/lib/server/rate-limit/judge-account-request";
import { judgeMintRequest } from "@/lib/server/rate-limit/judge-mint-request";
import { judgePresetCreation } from "@/lib/server/rate-limit/judge-preset-creation";
import {
  judgeChangedCountRequest,
  judgePresetReadRequest,
  judgeReadRequest,
} from "@/lib/server/rate-limit/judge-read-request";
import { judgeSaveRequest } from "@/lib/server/rate-limit/judge-save-request";
import { judgeShareWrite } from "@/lib/server/rate-limit/judge-share-write";
import { refusalOfPageRead } from "@/lib/server/rate-limit/page-limit-response";

import { worldState } from "../../../support/request-world-state";

/**
 * M18 W1b, QA. Two claims about a bucket's key and about the organization behind it:
 * - the digest's encoding cannot confuse one `(organization, policy, kind, subject)` with another, wherever a field's
 *   text ends and the next one's begins (the organization is the first field, written as decimal text, so a value moved
 *   across that boundary is the collision to hunt);
 * - an organization that is not a positive safe integer is counted by no judge at all, whichever door it comes in by.
 */

const SEED = 20_261_212;
const HEADERS = new Headers({ "x-forwarded-for": "192.0.2.10" });
const ACCOUNT_ID = "A".repeat(21);

type Fields = DigestInput["fields"] & {
  readonly organizationId: string;
  readonly policyName: string;
  readonly subjectKind: string;
  readonly subject: string;
};

function bucketInputOf(fields: Fields): DigestInput {
  return { purpose: "rate-limit-bucket", fields };
}

const DIGITS = fc.stringMatching(/^[0-9]{0,8}$/);
const TEXT = fc.oneof(
  fc.string({ maxLength: 12 }),
  fc.stringMatching(/^[0-9:,]{0,12}$/),
);
const FIELDS = fc.record({
  organizationId: DIGITS,
  policyName: TEXT,
  subjectKind: TEXT,
  subject: TEXT,
});

function isSameFields(first: Fields, second: Fields): boolean {
  return (
    first.organizationId === second.organizationId &&
    first.policyName === second.policyName &&
    first.subjectKind === second.subjectKind &&
    first.subject === second.subject
  );
}

describe("the bucket digest's encoding cannot be confused across fields", () => {
  it("is equal for two field sets only when every field is equal, for arbitrary text including digits, colons and commas", () => {
    fc.assert(
      fc.property(FIELDS, FIELDS, (first, second) => {
        const same =
          encodeDigestInput(bucketInputOf(first)) ===
          encodeDigestInput(bucketInputOf(second));

        expect(same).toBe(isSameFields(first, second));
      }),
      { seed: SEED, numRuns: 2000 },
    );
  });

  it("differs when a boundary between two neighbouring fields moves by any number of characters", () => {
    const boundaryMoves = fc.tuple(FIELDS, fc.nat({ max: 12 }));
    fc.assert(
      fc.property(boundaryMoves, ([fields, cut]) => {
        const moved: Fields = {
          ...fields,
          organizationId:
            fields.organizationId + fields.policyName.slice(0, cut),
          policyName: fields.policyName.slice(cut),
        };
        fc.pre(!isSameFields(fields, moved));

        expect(encodeDigestInput(bucketInputOf(moved))).not.toBe(
          encodeDigestInput(bucketInputOf(fields)),
        );
      }),
      { seed: SEED, numRuns: 1000 },
    );
  });

  it("differs when the organization and the policy name swap values, and when the kind and the subject do", () => {
    fc.assert(
      fc.property(FIELDS, (fields) => {
        const organizationAndPolicySwapped: Fields = {
          ...fields,
          organizationId: fields.policyName,
          policyName: fields.organizationId,
        };
        const kindAndSubjectSwapped: Fields = {
          ...fields,
          subjectKind: fields.subject,
          subject: fields.subjectKind,
        };

        for (const swapped of [
          organizationAndPolicySwapped,
          kindAndSubjectSwapped,
        ]) {
          fc.pre(!isSameFields(fields, swapped));
          expect(encodeDigestInput(bucketInputOf(swapped))).not.toBe(
            encodeDigestInput(bucketInputOf(fields)),
          );
        }
      }),
      { seed: SEED, numRuns: 1000 },
    );
  });

  it("encodes the fields in the declared order, organization first, as a literal that does not go through the field list", () => {
    const encoded = encodeDigestInput({
      purpose: "rate-limit-bucket",
      fields: {
        organizationId: "2",
        policyName: "p",
        subjectKind: "k",
        subject: "s",
      },
    });

    expect(encoded).toBe("17:rate-limit-bucket,1:2,1:p,1:k,1:s,");
  });

  it("is the same digest whichever order the fields were written in, and the digest of the declared order", () => {
    const key = Uint8Array.from({ length: 32 }, (_, index) => index);
    fc.assert(
      fc.property(FIELDS, (fields) => {
        const reversed = {
          subject: fields.subject,
          subjectKind: fields.subjectKind,
          policyName: fields.policyName,
          organizationId: fields.organizationId,
        };

        expect(keyedDigest(key, bucketInputOf(reversed))).toBe(
          keyedDigest(key, bucketInputOf(fields)),
        );
      }),
      { seed: SEED, numRuns: 200 },
    );
  });

  it("separates the organization '1' with a policy that begins '2' from the organization '12' with the rest of that policy", () => {
    const joinedByDigits = bucketInputOf({
      organizationId: "1",
      policyName: "2read",
      subjectKind: "k",
      subject: "s",
    });
    const sameTextWithAnotherCut = bucketInputOf({
      organizationId: "12",
      policyName: "read",
      subjectKind: "k",
      subject: "s",
    });

    expect(encodeDigestInput(joinedByDigits)).not.toBe(
      encodeDigestInput(sameTextWithAnotherCut),
    );
  });
});

const INVALID_ORGANIZATIONS: readonly [string, unknown][] = [
  ["undefined", undefined],
  ["null", null],
  ["zero", 0],
  ["minus zero", -0],
  ["a negative", -1],
  ["a fraction", 1.5],
  ["numeric text", "2"],
  ["a bigint", 2n],
  ["not a number", Number.NaN],
  ["infinity", Number.POSITIVE_INFINITY],
  ["an unsafe integer", Number.MAX_SAFE_INTEGER + 1],
  ["an object", { id: 2 }],
];

interface WriteJudgeCase {
  readonly name: string;
  readonly judge: (organization: OrganizationId) => Promise<{
    readonly decision: { readonly kind: string };
  }>;
}

const WRITE_JUDGES: readonly WriteJudgeCase[] = [
  { name: "judgeMintRequest", judge: (o) => judgeMintRequest(o, HEADERS) },
  { name: "judgeShareWrite", judge: (o) => judgeShareWrite(o, HEADERS) },
  { name: "judgePresetCreation", judge: (o) => judgePresetCreation(o) },
  { name: "judgeCspReport", judge: (o) => judgeCspReport(o, HEADERS) },
  {
    name: "judgeSaveRequest (by account)",
    judge: (o) =>
      judgeSaveRequest(o, HEADERS, { kind: "account", accountId: ACCOUNT_ID }),
  },
  {
    name: "judgeAccountBlock (login)",
    judge: (o) =>
      judgeAccountBlock({
        organization: o,
        purpose: "login",
        headers: HEADERS,
      }),
  },
  {
    name: "judgeAccountSubject (claim)",
    judge: (o) =>
      judgeAccountSubject({
        organization: o,
        purpose: "claim",
        headers: HEADERS,
        accountId: ACCOUNT_ID,
      }),
  },
];

const READ_JUDGES: readonly [
  string,
  (o: OrganizationId) => Promise<unknown>,
][] = [
  ["judgeReadRequest", (o) => judgeReadRequest(o, HEADERS)],
  ["judgePresetReadRequest", (o) => judgePresetReadRequest(o, HEADERS)],
  ["judgeChangedCountRequest", (o) => judgeChangedCountRequest(o, HEADERS)],
  ["refusalOfPageRead", (o) => refusalOfPageRead(o, HEADERS, "/ro")],
];

function rowsCounted(): number {
  return worldState().rateLimitTables?.windowsByIdentity.size ?? 0;
}

beforeEach(() => {
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each(INVALID_ORGANIZATIONS)(
  "an organization that is %s",
  (_label, organization) => {
    it.each(WRITE_JUDGES)(
      "is unavailable at $name and counts nothing",
      async ({ judge }) => {
        const { decision } = await judge(organization as OrganizationId);

        expect(decision.kind).toBe("unavailable");
        expect(rowsCounted()).toBe(0);
      },
    );

    it.each(READ_JUDGES)("counts nothing at %s", async (_name, judge) => {
      await judge(organization as OrganizationId);

      expect(rowsCounted()).toBe(0);
    });
  },
);

describe("the organizations at the edge of valid", () => {
  it.each([
    ["1, the lowest", 1],
    ["the largest safe integer", Number.MAX_SAFE_INTEGER],
  ])(
    "is counted, in a bucket of its own, when it is %s",
    async (_label, id) => {
      const organization = id as OrganizationId;

      const { decision } = await judgeMintRequest(organization, HEADERS);
      await judgeMintRequest(2 as OrganizationId, HEADERS);

      expect(decision.kind).toBe("allow");
      expect(rowsCounted()).toBe(2);
    },
  );
});
