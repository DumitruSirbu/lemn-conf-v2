// M21 W5 QA (W5-5, W5-6: "decided by status AND exact code; an answer with another code behaves as before").
// `consumer-mint-refusals.test.ts` names the near misses one by one. This sweeps the whole matrix instead, so a transition
// nobody thought of is found:
//   - every error status 400..599 against every code the browser knows and against body shapes that are almost a code
//     (case, padding, nesting, arrays, numbers, non-JSON, empty), on the MINT and on the SAVE;
//   - the class that comes out is compared with a table written here from the contract, never read back from the code;
//   - everything that is not in the table must be what the same status with NO code is (the "as before" baseline), and
//     none of the refusal classes;
//   - each request is made once, and the answer's body is read at most once.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ClientAccountRequiredError,
  DailyAllowanceReachedError,
  MintLimitReachedError,
  PremiumCabinetLockedError,
  SaveLimitReachedError,
  SignInRequiredError,
  WriteNotAuthorizedError,
  WriteNotRetryableError,
} from "../../src/persistence/design-request-errors";
import { FetchConfigurationRepository } from "../../src/persistence/fetch-configuration-repository";

const FIRST_ERROR_STATUS = 400;
const LAST_ERROR_STATUS = 599;

const KNOWN_CODES = [
  "MINT_LIMIT_REACHED",
  "DAILY_ALLOWANCE_REACHED",
  "SIGN_IN_REQUIRED",
  "VERIFIED_CLIENT_ACCOUNT_REQUIRED",
  "PREMIUM_CABINET_LOCKED",
  "SAVE_LIMIT_REACHED",
] as const;

/** Written from the contract: (operation, status, code) is a refusal only for these, and answers this class. */
const CONTRACT: readonly {
  readonly operation: "mint" | "save";
  readonly status: number;
  readonly code: (typeof KNOWN_CODES)[number];
  readonly class: new (...args: never[]) => Error;
}[] = [
  {
    operation: "mint",
    status: 429,
    code: "MINT_LIMIT_REACHED",
    class: MintLimitReachedError,
  },
  {
    operation: "mint",
    status: 429,
    code: "DAILY_ALLOWANCE_REACHED",
    class: DailyAllowanceReachedError,
  },
  {
    operation: "mint",
    status: 401,
    code: "SIGN_IN_REQUIRED",
    class: SignInRequiredError,
  },
  {
    operation: "mint",
    status: 403,
    code: "VERIFIED_CLIENT_ACCOUNT_REQUIRED",
    class: ClientAccountRequiredError,
  },
  {
    operation: "save",
    status: 429,
    code: "SAVE_LIMIT_REACHED",
    class: SaveLimitReachedError,
  },
  {
    operation: "save",
    status: 422,
    code: "PREMIUM_CABINET_LOCKED",
    class: PremiumCabinetLockedError,
  },
];

const REFUSAL_CLASSES = [
  MintLimitReachedError,
  DailyAllowanceReachedError,
  SignInRequiredError,
  ClientAccountRequiredError,
  SaveLimitReachedError,
  PremiumCabinetLockedError,
] as const;

/** Bodies that are not a code, or are one only to a reader that compares loosely. */
const NEAR_MISSES: readonly [string, (code: string) => BodyInit | null][] = [
  ["lower case", (code) => JSON.stringify({ code: code.toLowerCase() })],
  ["padded", (code) => JSON.stringify({ code: ` ${code}` })],
  ["trailing space", (code) => JSON.stringify({ code: `${code} ` })],
  ["prefixed", (code) => JSON.stringify({ code: `X_${code}` })],
  ["suffixed", (code) => JSON.stringify({ code: `${code}_X` })],
  ["nested under error", (code) => JSON.stringify({ error: { code } })],
  ["an array of bodies", (code) => JSON.stringify([{ code }])],
  ["an array code", (code) => JSON.stringify({ code: [code] })],
  ["a numeric code", () => JSON.stringify({ code: 429 })],
  ["a null code", () => JSON.stringify({ code: null })],
  ["the code as the body", (code) => JSON.stringify(code)],
  ["a message only", (code) => JSON.stringify({ message: code })],
  ["the wrong key", (code) => JSON.stringify({ errorCode: code })],
  ["not JSON", (code) => `code=${code}`],
  ["empty", () => ""],
  ["no body", () => null],
];

let requestsMade: number;
let bodyReads: number;

beforeEach(() => {
  requestsMade = 0;
  bodyReads = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A response whose body can be read once, counting the reads, as a real one is. */
function answerWith(status: number, body: BodyInit | null): Response {
  const response = new Response(body, { status });
  const read = response.json.bind(response) as () => Promise<unknown>;
  response.json = () => {
    bodyReads += 1;
    return read();
  };
  return response;
}

function serve(status: number, body: BodyInit | null): void {
  vi.stubGlobal("fetch", () => {
    requestsMade += 1;
    return Promise.resolve(answerWith(status, body));
  });
}

async function failureOf(operation: "mint" | "save"): Promise<Error> {
  const repository = new FetchConfigurationRepository();
  try {
    await repository.save({
      id: operation === "mint" ? null : "design-1",
      design: KITCHEN_L_DESIGN,
      expectedRevision: operation === "mint" ? null : "1",
    });
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected a failure");
}

function expectedClassOf(
  operation: "mint" | "save",
  status: number,
  code: string,
): (new (...args: never[]) => Error) | undefined {
  return CONTRACT.find(
    (row) =>
      row.operation === operation && row.status === status && row.code === code,
  )?.class;
}

function isARefusal(error: Error): boolean {
  return REFUSAL_CLASSES.some((refusal) => error instanceof refusal);
}

/** What the same status with no code at all comes to: the behaviour "as before". */
async function baselineOf(
  operation: "mint" | "save",
  status: number,
): Promise<Error> {
  serve(status, JSON.stringify({}));
  return failureOf(operation);
}

function sameKind(left: Error, right: Error): boolean {
  return (
    left.constructor === right.constructor &&
    (left as { status?: number }).status ===
      (right as { status?: number }).status
  );
}

const STATUSES = Array.from(
  { length: LAST_ERROR_STATUS - FIRST_ERROR_STATUS + 1 },
  (_, at) => FIRST_ERROR_STATUS + at,
);

describe.each(["mint", "save"] as const)(
  "a %s answered with an error status",
  (operation) => {
    it("is a refusal exactly where the contract says, for every status and every known code", async () => {
      const wrong: string[] = [];
      for (const status of STATUSES) {
        const baseline = await baselineOf(operation, status);
        for (const code of KNOWN_CODES) {
          serve(status, JSON.stringify({ code }));
          const error = await failureOf(operation);
          const expected = expectedClassOf(operation, status, code);
          const isAsExpected =
            expected === undefined
              ? !isARefusal(error) && sameKind(error, baseline)
              : error.constructor === expected;
          if (!isAsExpected)
            wrong.push(
              `${String(status)} ${code} -> ${error.constructor.name}`,
            );
        }
      }

      expect(wrong).toEqual([]);
    });

    it("is what it was before, for every status, when the body is almost a code", async () => {
      const wrong: string[] = [];
      for (const status of STATUSES) {
        const baseline = await baselineOf(operation, status);
        for (const row of CONTRACT.filter(
          (entry) => entry.operation === operation && entry.status === status,
        )) {
          for (const [shape, body] of NEAR_MISSES) {
            serve(status, body(row.code));
            const error = await failureOf(operation);
            if (isARefusal(error) || !sameKind(error, baseline))
              wrong.push(
                `${String(status)} ${row.code} as ${shape} -> ${error.constructor.name}`,
              );
          }
        }
      }

      expect(wrong).toEqual([]);
    });

    it("asks once and reads the body at most once, whatever the status and the code", async () => {
      for (const status of STATUSES) {
        for (const code of KNOWN_CODES) {
          requestsMade = 0;
          bodyReads = 0;
          serve(status, JSON.stringify({ code }));
          await failureOf(operation);

          expect(requestsMade, `${String(status)} ${code} requests`).toBe(1);
          expect(
            bodyReads,
            `${String(status)} ${code} reads`,
          ).toBeLessThanOrEqual(1);
        }
      }
    });

    it("does not read a body at all for a status no refusal is named under", async () => {
      const named = new Set(
        CONTRACT.filter((row) => row.operation === operation).map(
          (row) => row.status,
        ),
      );
      for (const status of STATUSES.filter(
        (candidate) => !named.has(candidate),
      )) {
        bodyReads = 0;
        serve(status, JSON.stringify({ code: "SIGN_IN_REQUIRED" }));
        await failureOf(operation);

        expect(bodyReads, String(status)).toBe(0);
      }
    });
  },
);

describe("a refusal is terminal and the rest keeps its retry", () => {
  it("makes every refusal a WriteNotRetryableError, and none a lost write token", async () => {
    for (const row of CONTRACT.filter(
      (entry) => entry.class !== SaveLimitReachedError,
    )) {
      serve(row.status, JSON.stringify({ code: row.code }));
      const error = await failureOf(row.operation);

      expect(error, row.code).toBeInstanceOf(WriteNotRetryableError);
      expect(error, row.code).not.toBeInstanceOf(WriteNotAuthorizedError);
    }
  });
});
