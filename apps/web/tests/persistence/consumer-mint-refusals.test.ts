// M21 W5 S9: what the browser makes of a mint a consumer organization refuses. Each refusal is named by its exact status
// and its body's own `code`, read once; a status alone decides none of them, so the cross-site 403 of the request guard,
// a gateway's 401 and a firewall's 429 are what they were before.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  SIGN_IN_REQUIRED_CODE as SERVER_SIGN_IN_REQUIRED_CODE,
  SIGN_IN_REQUIRED_STATUS as SERVER_SIGN_IN_REQUIRED_STATUS,
  VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE as SERVER_CLIENT_ACCOUNT_CODE,
  VERIFIED_CLIENT_ACCOUNT_REQUIRED_STATUS as SERVER_CLIENT_ACCOUNT_STATUS,
} from "@/lib/server/entitlement/entitlement-responses";

import {
  ClientAccountRequiredError,
  DailyAllowanceReachedError,
  DAILY_ALLOWANCE_REACHED_CODE,
  DesignRequestFailedError,
  MINT_LIMIT_REACHED_CODE,
  MintLimitReachedError,
  SIGN_IN_REQUIRED_CODE,
  SIGN_IN_REQUIRED_STATUS,
  SignInRequiredError,
  VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE,
  VERIFIED_CLIENT_ACCOUNT_REQUIRED_STATUS,
  WriteNotAuthorizedError,
  WriteNotRetryableError,
} from "../../src/persistence/design-request-errors";
import { FetchConfigurationRepository } from "../../src/persistence/fetch-configuration-repository";

const BODY_MARKER = "QA-BODY-9c41e7";

let requests: string[];
let answers: Response[];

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

function answerWith(status: number, body: unknown): Response {
  const response = new Response(JSON.stringify(body), { status });
  answers.push(response);
  return response;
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
      id: "design-1",
      design: KITCHEN_L_DESIGN,
      expectedRevision: "1",
    }),
  );
}

const REFUSALS = [
  [
    "429 DAILY_ALLOWANCE_REACHED",
    429,
    DAILY_ALLOWANCE_REACHED_CODE,
    DailyAllowanceReachedError,
  ],
  [
    "429 MINT_LIMIT_REACHED",
    429,
    MINT_LIMIT_REACHED_CODE,
    MintLimitReachedError,
  ],
  [
    "401 SIGN_IN_REQUIRED",
    SIGN_IN_REQUIRED_STATUS,
    SIGN_IN_REQUIRED_CODE,
    SignInRequiredError,
  ],
  [
    "403 VERIFIED_CLIENT_ACCOUNT_REQUIRED",
    VERIFIED_CLIENT_ACCOUNT_REQUIRED_STATUS,
    VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE,
    ClientAccountRequiredError,
  ],
] as const;

describe("the codes the browser compares", () => {
  it("are the ones the server answers with, so a drift is red here and not in a customer's room", () => {
    expect(SIGN_IN_REQUIRED_CODE).toBe(SERVER_SIGN_IN_REQUIRED_CODE);
    expect(SIGN_IN_REQUIRED_STATUS).toBe(SERVER_SIGN_IN_REQUIRED_STATUS);
    expect(VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE).toBe(
      SERVER_CLIENT_ACCOUNT_CODE,
    );
    expect(VERIFIED_CLIENT_ACCOUNT_REQUIRED_STATUS).toBe(
      SERVER_CLIENT_ACCOUNT_STATUS,
    );
  });
});

describe("a mint refused with its status and its exact code", () => {
  it.each(REFUSALS)(
    "is its own failure for %s, sent once, with none of the body kept",
    async (_label, status, code, expected) => {
      answerWith(status, { code, error: BODY_MARKER });

      const failure = await mintFailure();

      expect(failure).toBeInstanceOf(expected);
      expect(failure).toBeInstanceOf(WriteNotRetryableError);
      expect(
        JSON.stringify(failure, Object.getOwnPropertyNames(failure)),
      ).not.toContain(BODY_MARKER);
      expect(requests).toEqual(["POST"]);
    },
  );

  it("keeps the allowance a subtype of the day's limit, so every existing instanceof still holds", async () => {
    answerWith(429, { code: DAILY_ALLOWANCE_REACHED_CODE });

    const failure = await mintFailure();

    expect(failure).toBeInstanceOf(DailyAllowanceReachedError);
    expect(failure).toBeInstanceOf(MintLimitReachedError);
  });

  it("does not take the day's limit for the allowance, which is a subtype and not the other way round", async () => {
    answerWith(429, { code: MINT_LIMIT_REACHED_CODE });

    expect(await mintFailure()).not.toBeInstanceOf(DailyAllowanceReachedError);
  });

  it("does not take the sign-in or client-account refusals for a limit, or for a lost write token", async () => {
    answerWith(401, { code: SIGN_IN_REQUIRED_CODE });
    answerWith(403, { code: VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE });

    for (const failure of [await mintFailure(), await mintFailure()]) {
      expect(failure).not.toBeInstanceOf(MintLimitReachedError);
      expect(failure).not.toBeInstanceOf(WriteNotAuthorizedError);
    }
  });
});

describe("a mint refused with a status and a code that do not belong together", () => {
  it.each([
    [
      "401 with the client-account code",
      401,
      VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE,
    ],
    ["403 with the sign-in code", 403, SIGN_IN_REQUIRED_CODE],
    ["429 with the sign-in code", 429, SIGN_IN_REQUIRED_CODE],
    ["401 with the allowance code", 401, DAILY_ALLOWANCE_REACHED_CODE],
    [
      "500 with the client-account code",
      500,
      VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE,
    ],
    ["422 with the sign-in code", 422, SIGN_IN_REQUIRED_CODE],
  ])("is today's failure, for %s", async (_label, status, code) => {
    answerWith(status, { code, error: BODY_MARKER });

    const failure = await mintFailure();

    expect(failure).toBeInstanceOf(DesignRequestFailedError);
    expect(failure).not.toBeInstanceOf(SignInRequiredError);
    expect(failure).not.toBeInstanceOf(ClientAccountRequiredError);
    expect(failure).not.toBeInstanceOf(MintLimitReachedError);
    expect((failure as Error).message).not.toContain(BODY_MARKER);
  });
});

describe("a 401, a 403 or a 429 on a mint whose body is not the refusal's", () => {
  it.each([401, 403, 429])(
    "keeps the classification its status gave it before, for %i with no code at all",
    async (status) => {
      answerWith(status, { error: BODY_MARKER });

      const failure = await mintFailure();

      expect(failure).toBeInstanceOf(DesignRequestFailedError);
      expect(failure).not.toBeInstanceOf(SignInRequiredError);
      expect(failure).not.toBeInstanceOf(ClientAccountRequiredError);
      expect(failure).not.toBeInstanceOf(MintLimitReachedError);
      // A 429 of any other body is a throttle and keeps its retry; a 401 or 403 never had one.
      expect(failure instanceof WriteNotRetryableError).toBe(status !== 429);
    },
  );

  it("keeps the cross-site guard's 403, whose body names no code, an ordinary terminal failure", async () => {
    answers.push(new Response("Forbidden", { status: 403 }));

    const failure = await mintFailure();

    expect(failure).toBeInstanceOf(WriteNotRetryableError);
    expect(failure).not.toBeInstanceOf(ClientAccountRequiredError);
    expect(failure).not.toBeInstanceOf(WriteNotAuthorizedError);
  });

  it.each([
    ["an empty body", ""],
    ["text that is not JSON", "not json"],
    ["a JSON list", JSON.stringify([{ code: SIGN_IN_REQUIRED_CODE }])],
    [
      "the code one level down",
      JSON.stringify({ data: { code: SIGN_IN_REQUIRED_CODE } }),
    ],
    ["a code that is not a string", JSON.stringify({ code: 401 })],
    [
      "the code in lower case",
      JSON.stringify({ code: SIGN_IN_REQUIRED_CODE.toLowerCase() }),
    ],
  ])("keeps a 401 with %s as it was", async (_label, text) => {
    answers.push(new Response(text, { status: 401 }));

    const failure = await mintFailure();

    expect(failure).toBeInstanceOf(WriteNotRetryableError);
    expect(failure).not.toBeInstanceOf(SignInRequiredError);
  });
});

describe("the body of a refused mint", () => {
  it.each(REFUSALS)(
    "is read once for %s, so a second read that throws changes nothing",
    async (_label, status, code, expected) => {
      const response = answerWith(status, { code });
      const read = vi.spyOn(response, "json");

      const failure = await mintFailure();

      expect(read).toHaveBeenCalledTimes(1);
      expect(failure).toBeInstanceOf(expected);
      await expect(response.json()).rejects.toThrow();
    },
  );

  it("is not read at all for a status no refusal is named under", async () => {
    const response = answerWith(503, { code: SIGN_IN_REQUIRED_CODE });
    const read = vi.spyOn(response, "json");

    await mintFailure();

    expect(read).not.toHaveBeenCalled();
  });
});

describe("the same codes on a save, which is not a mint", () => {
  it.each([
    ["401", 401, SIGN_IN_REQUIRED_CODE],
    ["403", 403, VERIFIED_CLIENT_ACCOUNT_REQUIRED_CODE],
  ])(
    "leave a %s the lost write credential it is",
    async (_label, status, code) => {
      answerWith(status, { code });

      const failure = await saveFailure();

      expect(failure).toBeInstanceOf(WriteNotAuthorizedError);
      expect(failure).not.toBeInstanceOf(SignInRequiredError);
      expect(failure).not.toBeInstanceOf(ClientAccountRequiredError);
    },
  );

  it("leaves a 429 with the allowance's code a throttle that keeps its retry", async () => {
    answerWith(429, { code: DAILY_ALLOWANCE_REACHED_CODE });

    const failure = await saveFailure();

    expect(failure).toBeInstanceOf(DesignRequestFailedError);
    expect(failure).not.toBeInstanceOf(WriteNotRetryableError);
  });
});
