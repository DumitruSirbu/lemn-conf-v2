// M21 W5 S9: a save answered 422 with exactly PREMIUM_CABINET_LOCKED is its own terminal failure. The body is read once and
// the code compared exactly; a 422 with another code, or none, is the terminal failure it always was, and the same code
// under another status or on the mint is not this.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PREMIUM_CABINET_LOCKED_CODE as SERVER_CODE,
  PREMIUM_CABINET_LOCKED_STATUS as SERVER_STATUS,
} from "@/lib/server/entitlement/entitlement-responses";

import {
  PREMIUM_CABINET_LOCKED_CODE,
  PREMIUM_CABINET_LOCKED_STATUS,
  PremiumCabinetLockedError,
  WriteConflictError,
  WriteNotAuthorizedError,
  WriteNotRetryableError,
} from "../../src/persistence/design-request-errors";
import { FetchConfigurationRepository } from "../../src/persistence/fetch-configuration-repository";

const BODY_MARKER = "QA-BODY-2be580";

let answers: Response[];

beforeEach(() => {
  answers = [];
  vi.stubGlobal("fetch", () => {
    const next = answers.shift();
    if (next === undefined) throw new Error("unscripted request");
    return Promise.resolve(next);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function failureOf(action: () => Promise<unknown>): Promise<unknown> {
  try {
    await action();
  } catch (error) {
    return error;
  }
  throw new Error("expected a failure");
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

function mintFailure(): Promise<unknown> {
  return failureOf(() =>
    new FetchConfigurationRepository().save({
      id: null,
      design: KITCHEN_L_DESIGN,
      expectedRevision: null,
    }),
  );
}

describe("a save refused for a cabinet type the account may not use", () => {
  it("compares the status and code the server answers with", () => {
    expect(PREMIUM_CABINET_LOCKED_STATUS).toBe(SERVER_STATUS);
    expect(PREMIUM_CABINET_LOCKED_CODE).toBe(SERVER_CODE);
  });

  it("is its own terminal failure, which is neither the lost credential nor a conflict, and keeps none of the body", async () => {
    answers.push(
      new Response(
        JSON.stringify({
          code: PREMIUM_CABINET_LOCKED_CODE,
          error: BODY_MARKER,
        }),
        {
          status: 422,
        },
      ),
    );

    const failure = await saveFailure();

    expect(failure).toBeInstanceOf(PremiumCabinetLockedError);
    expect(failure).toBeInstanceOf(WriteNotRetryableError);
    expect(failure).not.toBeInstanceOf(WriteNotAuthorizedError);
    expect(failure).not.toBeInstanceOf(WriteConflictError);
    expect(
      JSON.stringify(failure, Object.getOwnPropertyNames(failure)),
    ).not.toContain(BODY_MARKER);
  });

  it("reads the body once", async () => {
    const response = new Response(
      JSON.stringify({ code: PREMIUM_CABINET_LOCKED_CODE }),
      {
        status: 422,
      },
    );
    const read = vi.spyOn(response, "json");
    answers.push(response);

    const failure = await saveFailure();

    expect(read).toHaveBeenCalledTimes(1);
    expect(failure).toBeInstanceOf(PremiumCabinetLockedError);
  });
});

describe("a 422 that is not that refusal", () => {
  it.each([
    ["no code", JSON.stringify({ error: BODY_MARKER })],
    ["another code", JSON.stringify({ code: "SOMETHING_ELSE" })],
    [
      "the code in lower case",
      JSON.stringify({ code: PREMIUM_CABINET_LOCKED_CODE.toLowerCase() }),
    ],
    [
      "the code with a space after it",
      JSON.stringify({ code: `${PREMIUM_CABINET_LOCKED_CODE} ` }),
    ],
    [
      "the code inside a list",
      JSON.stringify({ code: [PREMIUM_CABINET_LOCKED_CODE] }),
    ],
    [
      "the code one level down",
      JSON.stringify({ data: { code: PREMIUM_CABINET_LOCKED_CODE } }),
    ],
    [
      "a list holding the right body",
      JSON.stringify([{ code: PREMIUM_CABINET_LOCKED_CODE }]),
    ],
    ["text that is not JSON", "unprocessable"],
    ["an empty body", ""],
  ])("is the terminal failure it always was, for %s", async (_label, text) => {
    answers.push(new Response(text, { status: 422 }));

    const failure = await saveFailure();

    expect(failure).toBeInstanceOf(WriteNotRetryableError);
    expect(failure).not.toBeInstanceOf(PremiumCabinetLockedError);
  });

  it.each([400, 403, 409, 413, 429, 500])(
    "is not taken from the code alone under status %i",
    async (status) => {
      answers.push(
        new Response(JSON.stringify({ code: PREMIUM_CABINET_LOCKED_CODE }), {
          status,
        }),
      );

      expect(await saveFailure()).not.toBeInstanceOf(PremiumCabinetLockedError);
    },
  );

  it("is not taken on the mint, which no save's code can describe", async () => {
    answers.push(
      new Response(JSON.stringify({ code: PREMIUM_CABINET_LOCKED_CODE }), {
        status: 422,
      }),
    );

    const failure = await mintFailure();

    expect(failure).toBeInstanceOf(WriteNotRetryableError);
    expect(failure).not.toBeInstanceOf(PremiumCabinetLockedError);
  });
});
