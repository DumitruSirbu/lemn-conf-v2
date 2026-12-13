import {
  CURRENT_SCHEMA_VERSION,
  KITCHEN_L_DESIGN,
} from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { parseOrganizationId } from "../src/organization-directory.js";
import {
  NeonSentKitchenViewRepository,
  SentKitchenViewRepositoryError,
} from "../src/sent-kitchen-view-repository.js";
import {
  loadViewStatement,
  recordViewStatement,
} from "../src/sent-kitchen-view-statements.js";
import { openScopedExecutor } from "../src/scoped-executor.js";
import {
  FAKE_MARKERS,
  WELL_FORMED_UNREACHABLE_VALUE,
  markersFoundOn,
} from "./support/leaked-connection-markers.js";
import {
  answerQueryWith,
  failQueryWith,
  queryDriver,
  resetQueryDriver,
} from "./support/mocked-neon-query-driver.js";
import type { SentQuery } from "./support/mocked-neon-query-driver.js";
import { statementsBuiltUnder } from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";
import {
  REFUSED_VIEWS,
  aViewOf,
} from "./support/sent-kitchen-view-repository-contract.js";

vi.mock("@neondatabase/serverless", async (importOriginal) =>
  (await import("./support/mocked-neon-query-driver.js")).withMockedQueryDriver(
    await importOriginal<object>(),
  ),
);

/**
 * `NeonSentKitchenViewRepository` over the real executor and a replaced driver: what it sends is held to the statements
 * its own module builds (no copied text), and what it does with a reply or a failure is held to the port's answers.
 */
const ORGANIZATION = parseOrganizationId(3);
const CLIENT_REQUEST_ID = "driver-view-request-0001";
const TOKEN_HASH = "a".repeat(64);
const STORED_ROW = {
  schema_version: CURRENT_SCHEMA_VERSION,
  design_document: KITCHEN_L_DESIGN,
};
const EMPTY_REPLY = new SyntaxError("Unexpected end of JSON input");

function aRepository(): NeonSentKitchenViewRepository {
  return new NeonSentKitchenViewRepository(
    openScopedExecutor(ORGANIZATION, WELL_FORMED_UNREACHABLE_VALUE),
  );
}

/** The statement a call sent after the executor's context statement, in its one transaction. */
function loneStatement(transactionIndex = 0): SentQuery {
  expect(queryDriver.statements).toHaveLength(0);
  const [context, statement, ...rest] =
    queryDriver.transactions[transactionIndex]?.statements ?? [];
  expect(context?.values).toEqual([ORGANIZATION]);
  if (statement === undefined || rest.length > 0) {
    throw new Error("the transaction did not hold a context and one statement");
  }
  return statement;
}

function aLeakingDriverError(code: string): Error {
  const planted = `postgres://${FAKE_MARKERS.join("/")}`;
  return Object.assign(new Error(planted), {
    code,
    detail: planted,
    hint: planted,
    where: planted,
    constraint: planted,
  });
}

beforeEach(resetQueryDriver);
afterEach(resetQueryDriver);

describe("NeonSentKitchenViewRepository with the driver replaced", () => {
  describe("record", () => {
    it("sends one statement, the one its statements module builds under the executor's organization", async () => {
      answerQueryWith([{ is_recorded: true }]);
      const view = aViewOf(CLIENT_REQUEST_ID);
      const [built] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
        recordViewStatement(scope, view),
      ]);

      await aRepository().record(view);

      expect(queryDriver.transactions).toHaveLength(1);
      expect(loneStatement().text).toBe(built?.text);
      expect(loneStatement().values).toEqual(built?.values);
    });

    it("sends the organization, then the hash, the request, the version and the document text as handed in, then the read-back's", async () => {
      answerQueryWith([{ is_recorded: true }]);
      const view = aViewOf(CLIENT_REQUEST_ID);

      await aRepository().record(view);

      expect(loneStatement().values).toEqual([
        ORGANIZATION,
        view.tokenHash,
        view.clientRequestId,
        view.schemaVersion,
        view.document,
        ORGANIZATION,
        view.tokenHash,
        view.clientRequestId,
      ]);
    });

    it.each([
      [true, "recorded"],
      [false, "taken"],
    ])("answers is_recorded %s as %s", async (isRecorded, outcome) => {
      answerQueryWith([{ is_recorded: isRecorded }]);

      expect(await aRepository().record(aViewOf(CLIENT_REQUEST_ID))).toBe(
        outcome,
      );
    });

    it.each(REFUSED_VIEWS)(
      "refuses %s before any statement is sent",
      async (_label, change) => {
        await rejectionOf(
          aRepository().record({
            ...aViewOf(CLIENT_REQUEST_ID),
            ...change,
          } as Parameters<NeonSentKitchenViewRepository["record"]>[0]),
        );

        expect(queryDriver.transactions).toEqual([]);
        expect(queryDriver.statements).toEqual([]);
      },
    );

    it.each([
      ["no row", []],
      ["two rows", [{ is_recorded: true }, { is_recorded: true }]],
      ["not a list", { is_recorded: true }],
      ["a null row", [null]],
      ["a row with another key", [{ is_recorded: true, token_hash: "x" }]],
      ["a flag that is not a boolean", [{ is_recorded: "true" }]],
    ])("is the repository error for a reply of %s", async (_label, reply) => {
      answerQueryWith(reply);

      const failure = await rejectionOf(
        aRepository().record(aViewOf(CLIENT_REQUEST_ID)),
      );

      expect(failure).toBeInstanceOf(SentKitchenViewRepositoryError);
      expect((failure as SentKitchenViewRepositoryError).operation).toBe(
        "record a sent kitchen view",
      );
    });

    it("repeats the statement after an empty reply, and answers the repeat's row", async () => {
      failQueryWith(EMPTY_REPLY);
      answerQueryWith([{ is_recorded: true }]);

      expect(await aRepository().record(aViewOf(CLIENT_REQUEST_ID))).toBe(
        "recorded",
      );
      expect(queryDriver.transactions).toHaveLength(2);
      expect(loneStatement(1)).toEqual(loneStatement(0));
    });
  });

  describe("load", () => {
    it("sends one statement, the one its statements module builds, naming the organization and no request", async () => {
      answerQueryWith([]);
      const [built] = await statementsBuiltUnder(ORGANIZATION, (scope) => [
        loadViewStatement(scope, TOKEN_HASH),
      ]);

      await aRepository().load(TOKEN_HASH);

      expect(queryDriver.transactions).toHaveLength(1);
      expect(loneStatement().text).toBe(built?.text);
      expect(loneStatement().values).toEqual([ORGANIZATION, TOKEN_HASH]);
    });

    it("answers none for no row", async () => {
      answerQueryWith([]);

      expect(await aRepository().load(TOKEN_HASH)).toEqual({ kind: "none" });
    });

    it("answers the migrated design for the row", async () => {
      answerQueryWith([STORED_ROW]);

      expect(await aRepository().load(TOKEN_HASH)).toEqual({
        kind: "found",
        design: KITCHEN_L_DESIGN,
      });
    });

    it.each([
      ["two rows", [STORED_ROW, STORED_ROW]],
      ["not a list", STORED_ROW],
      ["a row without the version", [{ design_document: KITCHEN_L_DESIGN }]],
      [
        "a version that is text",
        [{ ...STORED_ROW, schema_version: String(CURRENT_SCHEMA_VERSION) }],
      ],
      ["a document that is text", [{ ...STORED_ROW, design_document: "{}" }]],
      ["a row with another key", [{ ...STORED_ROW, client_request_id: "x" }]],
    ])("is the repository error for a reply of %s", async (_label, reply) => {
      answerQueryWith(reply);

      const failure = await rejectionOf(aRepository().load(TOKEN_HASH));

      expect(failure).toBeInstanceOf(SentKitchenViewRepositoryError);
      expect((failure as SentKitchenViewRepositoryError).operation).toBe(
        "load a sent kitchen view",
      );
    });
  });

  describe("a failure of the database (A-15)", () => {
    it.each([
      ["record", () => aRepository().record(aViewOf(CLIENT_REQUEST_ID))],
      ["load", () => aRepository().load(TOKEN_HASH)],
    ])(
      "leaves %s as the repository error, carrying the driver's type and code and nothing it said",
      async (_operation, run) => {
        failQueryWith(aLeakingDriverError("23503"));

        const failure = (await rejectionOf(
          run(),
        )) as SentKitchenViewRepositoryError;

        expect(failure).toBeInstanceOf(SentKitchenViewRepositoryError);
        expect(failure.cause).toEqual({ name: "Error", code: "23503" });
        expect(markersFoundOn(failure)).toEqual([]);
      },
    );

    it("is not repeated when the server refused the statement", async () => {
      failQueryWith(aLeakingDriverError("23514"));
      answerQueryWith([{ is_recorded: true }]);

      await rejectionOf(aRepository().record(aViewOf(CLIENT_REQUEST_ID)));

      expect(queryDriver.transactions).toHaveLength(1);
    });

    it("includes a driver that throws before it returns a promise", async () => {
      queryDriver.replies.push(() => {
        throw new Error(FAKE_MARKERS.join(" "));
      });

      const failure = await rejectionOf(aRepository().load(TOKEN_HASH));

      expect(failure).toBeInstanceOf(SentKitchenViewRepositoryError);
      expect(markersFoundOn(failure)).toEqual([]);
    });

    it("includes a reply whose row throws when it is read", async () => {
      answerQueryWith([
        new Proxy(
          {},
          {
            ownKeys: () => {
              throw new Error(FAKE_MARKERS.join(" "));
            },
          },
        ),
      ]);

      const failure = await rejectionOf(aRepository().load(TOKEN_HASH));

      expect(failure).toBeInstanceOf(SentKitchenViewRepositoryError);
      expect(markersFoundOn(failure)).toEqual([]);
    });
  });

  it("destroys nothing and writes nowhere but its own table", async () => {
    answerQueryWith([{ is_recorded: true }]);
    answerQueryWith([]);

    await aRepository().record(aViewOf(CLIENT_REQUEST_ID));
    await aRepository().load(TOKEN_HASH);

    const everything = [0, 1]
      .map((index) => loneStatement(index).text.replace(/\s+/g, " "))
      .join(" ");
    expect(everything).not.toMatch(/\b(delete|truncate|drop|update)\b/);
    expect(everything).not.toMatch(/\b(designs|design_share_links)\b/);
    expect(everything).not.toMatch(/\bcontact_submissions\b/);
  });
});
