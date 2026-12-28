// Which answers the client takes for the account's daily allowance of new kitchens (M21 W4, S2): a mint's 429 whose
// body's own top-level `code` is exactly DAILY_ALLOWANCE_REACHED reads as the day's limit, once, from one read of the
// body. Near misses, other statuses and requests that are not the mint keep the retry they had.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DAILY_ALLOWANCE_REACHED_CODE,
  DesignRequestFailedError,
  MINT_LIMIT_REACHED_CODE,
  MintLimitReachedError,
  SaveLimitReachedError,
  WriteNotAuthorizedError,
  WriteNotRetryableError,
} from "../../src/persistence/design-request-errors";
import { FetchConfigurationRepository } from "../../src/persistence/fetch-configuration-repository";

const LIMIT_STATUS = 429;
const BODY_MARKER = "QA-BODY-77c3a2";

let requests: string[];
let answers: Response[];

function answer(body: unknown, status = LIMIT_STATUS): void {
  answers.push(new Response(JSON.stringify(body), { status }));
}

async function failureOf(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error("expected a failure");
}

function mintFailure(): Promise<unknown> {
  return failureOf(() =>
    new FetchConfigurationRepository().save({
      id: null,
      design: KITCHEN_L_DESIGN,
      expectedRevision: null,
    }),
  );
}

function saveFailure(): Promise<unknown> {
  return failureOf(() =>
    new FetchConfigurationRepository().save({
      id: "qa-design-1",
      design: KITCHEN_L_DESIGN,
      expectedRevision: "1",
    }),
  );
}

function expectAThrottleThatKeepsItsRetry(failure: unknown): void {
  expect(failure).toBeInstanceOf(DesignRequestFailedError);
  expect(failure).not.toBeInstanceOf(WriteNotRetryableError);
  expect(failure).not.toBeInstanceOf(MintLimitReachedError);
  expect((failure as Error).message).not.toContain(BODY_MARKER);
}

beforeEach(() => {
  requests = [];
  answers = [];
  vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
    requests.push(init.method ?? "GET");
    const next = answers.shift();
    if (next === undefined) throw new Error("unscripted request");
    return Promise.resolve(next);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the allowance's code, said exactly", () => {
  it("is the day's limit for a mint's 429, as a terminal failure that no retry repeats, with none of the body kept", async () => {
    answer({
      error: BODY_MARKER,
      code: DAILY_ALLOWANCE_REACHED_CODE,
    });

    const failure = await mintFailure();

    expect(failure).toBeInstanceOf(MintLimitReachedError);
    expect(failure).toBeInstanceOf(WriteNotRetryableError);
    expect(
      JSON.stringify(failure, Object.getOwnPropertyNames(failure)),
    ).not.toContain(BODY_MARKER);
    expect(requests).toEqual(["POST"]);
  });

  it("still takes the per-network limit's code for the day's limit", async () => {
    answer({ code: MINT_LIMIT_REACHED_CODE });

    expect(await mintFailure()).toBeInstanceOf(MintLimitReachedError);
  });

  it("reads the body of the answer once, whichever of the two codes it holds", async () => {
    for (const code of [
      MINT_LIMIT_REACHED_CODE,
      DAILY_ALLOWANCE_REACHED_CODE,
    ]) {
      const response = new Response(JSON.stringify({ code }), {
        status: LIMIT_STATUS,
      });
      const read = vi.spyOn(response, "json");
      answers.push(response);

      expect(await mintFailure()).toBeInstanceOf(MintLimitReachedError);
      expect(read).toHaveBeenCalledTimes(1);
    }
  });
});

describe("a mint's 429 whose body nearly says the allowance's code", () => {
  const NEAR_MISSES: readonly [string, unknown][] = [
    [
      "the code in lower case",
      { code: DAILY_ALLOWANCE_REACHED_CODE.toLowerCase() },
    ],
    [
      "the code with a space after it",
      { code: `${DAILY_ALLOWANCE_REACHED_CODE} ` },
    ],
    [
      "the code with a character more",
      { code: `${DAILY_ALLOWANCE_REACHED_CODE}S` },
    ],
    ["the code inside a list", { code: [DAILY_ALLOWANCE_REACHED_CODE] }],
    [
      "the code inside an object",
      { code: { code: DAILY_ALLOWANCE_REACHED_CODE } },
    ],
    ["a code that is a number", { code: LIMIT_STATUS }],
    ["a code that is null", { code: null }],
    [
      "the code under a capitalised key",
      { Code: DAILY_ALLOWANCE_REACHED_CODE },
    ],
    ["the code as the error's text", { error: DAILY_ALLOWANCE_REACHED_CODE }],
    [
      "the code one level down",
      { data: { code: DAILY_ALLOWANCE_REACHED_CODE } },
    ],
    ["a list holding the right body", [{ code: DAILY_ALLOWANCE_REACHED_CODE }]],
  ];

  it.each(NEAR_MISSES)(
    "is a throttle that keeps its retry, for %s",
    async (_label, body) => {
      answer(
        Array.isArray(body)
          ? body
          : { ...(body as object), error: BODY_MARKER },
      );

      expectAThrottleThatKeepsItsRetry(await mintFailure());
      expect(requests).toEqual(["POST"]);
    },
  );
});

describe("the allowance's code where the day's limit cannot be", () => {
  it.each([503, 500])(
    "is a failure that is not the limit on a mint answered %i",
    async (status) => {
      answer(
        { code: DAILY_ALLOWANCE_REACHED_CODE, error: BODY_MARKER },
        status,
      );

      expectAThrottleThatKeepsItsRetry(await mintFailure());
    },
  );

  it.each([401, 403])(
    "is a terminal failure that is not the day's limit and not a refused write on a mint answered %i",
    async (status) => {
      answer(
        { code: DAILY_ALLOWANCE_REACHED_CODE, error: BODY_MARKER },
        status,
      );

      const failure = await mintFailure();

      expect(failure).toBeInstanceOf(WriteNotRetryableError);
      expect(failure).not.toBeInstanceOf(MintLimitReachedError);
      expect(failure).not.toBeInstanceOf(WriteNotAuthorizedError);
    },
  );

  it("is a throttle that keeps its retry on a save answered 429, which is not a mint", async () => {
    answer({ code: DAILY_ALLOWANCE_REACHED_CODE, error: BODY_MARKER });

    const failure = await saveFailure();

    expectAThrottleThatKeepsItsRetry(failure);
    expect(failure).not.toBeInstanceOf(SaveLimitReachedError);
    expect(requests).toEqual(["PUT"]);
  });
});
