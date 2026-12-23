import { NeonDbError } from "@neondatabase/serverless";
import { describe, expect, it } from "vitest";

import { NeonOrganizationSettingsStore } from "../src/neon-organization-settings-store.js";
import { OrganizationSettingsStoreError } from "../src/organization-settings.js";
import { ScopedExecutor } from "../src/scoped-executor.js";
import type { ScopedDriver } from "../src/scoped-executor.js";
import {
  FAKE_ORGANIZATION_A,
  FAKE_ORGANIZATION_B,
} from "./support/fake-organizations.js";
import { markersFoundOn } from "./support/leaked-connection-markers.js";
import {
  newModelledSettingsTable,
  rowOf,
} from "./support/modelled-organization-settings.js";
import {
  LEMNARIA_STYLE_SETTINGS,
  describeOrganizationSettingsStoreContract,
} from "./support/organization-settings-store-contract.js";
import { parseOrganizationId } from "../src/organization-directory.js";
import {
  asNeonExecutor,
  recordedStatement,
} from "./support/recording-scoped-executor.js";
import type { RecordedStatement } from "./support/recording-scoped-executor.js";
import { rejectionOf } from "./support/rejection-of.js";

const WITHOUT_ROW = parseOrganizationId(5);

describe("NeonOrganizationSettingsStore over a model of the table", () => {
  describeOrganizationSettingsStoreContract({
    organizations: {
      a: FAKE_ORGANIZATION_A,
      b: FAKE_ORGANIZATION_B,
      withoutRow: WITHOUT_ROW,
    },
    createWorld: () => {
      const table = newModelledSettingsTable();
      return {
        storeOf: (organization) =>
          new NeonOrganizationSettingsStore(table.executorFor(organization)),
        plant: (organization, settings) => {
          table.plant(organization, settings);
        },
      };
    },
  });
});

/** A store whose one statement is answered with `reply`, which stands for what the driver sends back for the read. */
function storeAnswering(reply: unknown): NeonOrganizationSettingsStore {
  const driver: ScopedDriver<RecordedStatement> = {
    sql: recordedStatement,
    transaction: () => Promise.resolve(reply),
  };
  return new NeonOrganizationSettingsStore(
    asNeonExecutor(new ScopedExecutor(FAKE_ORGANIZATION_A, driver)),
  );
}

const GOOD_ROW = rowOf(LEMNARIA_STYLE_SETTINGS);

async function failureOf(reply: unknown) {
  const refusal = await rejectionOf(storeAnswering(reply).read());
  expect(refusal).toBeInstanceOf(OrganizationSettingsStoreError);
  return refusal as OrganizationSettingsStoreError;
}

describe("what the store does with a reply", () => {
  it("reads one well-formed row", async () => {
    expect(await storeAnswering([[], [GOOD_ROW]]).read()).toEqual(
      LEMNARIA_STYLE_SETTINGS,
    );
  });

  it("rejects as no-row, with no cause, when the statement finds no row", async () => {
    const refusal = await failureOf([[], []]);

    expect(refusal.failure).toBe("no-row");
    expect(refusal.cause).toBeUndefined();
  });

  it("rejects as unreadable for two rows, which a primary key cannot hold", async () => {
    expect((await failureOf([[], [GOOD_ROW, GOOD_ROW]])).failure).toBe(
      "unreadable",
    );
  });

  it.each([
    ["empty locales", { locales: [] }],
    ["a null locale", { locales: [null] }],
    ["a locale named twice", { locales: ["ro", "ro"] }],
    ["locales the driver left as text", { locales: "{ro,ru}" }],
    ["a default outside the locales", { default_locale: "xx" }],
    ["a missing default", { default_locale: undefined }],
    ["an empty display name", { display_name: "" }],
    ["an address of two characters", { notification_address: "ab" }],
    ["an undefined address", { notification_address: undefined }],
    ["a flag that is text", { uses_deployment_shop_phone: "true" }],
  ])("rejects as unreadable for a row with %s", async (_name, overrides) => {
    expect(
      (await failureOf([[], [{ ...GOOD_ROW, ...overrides }]])).failure,
    ).toBe("unreadable");
  });

  it.each([
    ["a reply that is not a list", { rows: [] }],
    ["a reply with no result for the read", [[]]],
    ["a result that is not a list of rows", [[], "not rows"]],
    ["a row that is not a record", [[], [null]]],
  ])("rejects as unreadable for %s", async (_name, reply) => {
    expect((await failureOf(reply)).failure).toBe("unreadable");
  });

  it("keeps null for an absent address and does not read it as a missing column", async () => {
    const reply = [[], [{ ...GOOD_ROW, notification_address: null }]];

    expect((await storeAnswering(reply).read()).notificationAddress).toBeNull();
  });
});

describe("what the store does with a failure of the database", () => {
  function failingWith(failure: unknown): NeonOrganizationSettingsStore {
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction: () => Promise.reject(failure as Error),
    };
    return new NeonOrganizationSettingsStore(
      asNeonExecutor(new ScopedExecutor(FAKE_ORGANIZATION_A, driver)),
    );
  }

  it.each([
    ["a missing grant", { code: "42501" }],
    ["a missing table", { code: "42P01" }],
    ["any other refusal", { code: "XX000" }],
  ])(
    "rejects as unreadable for %s, holding a reduced cause and no driver text",
    async (_name, fields) => {
      const failure = Object.assign(
        new NeonDbError("permission denied for table FAKEPASSWORD_8B"),
        fields,
      );

      const refusal = await rejectionOf(failingWith(failure).read());

      expect(refusal).toBeInstanceOf(OrganizationSettingsStoreError);
      expect((refusal as OrganizationSettingsStoreError).failure).toBe(
        "unreadable",
      );
      expect((refusal as OrganizationSettingsStoreError).cause).toMatchObject({
        name: "NeonDbError",
        code: fields.code,
      });
      expect(markersFoundOn(refusal)).toEqual([]);
    },
  );

  it("rejects as unreadable, with a reduced cause and no message, for an executor that throws at once", async () => {
    const executor = {
      queryOne: () => {
        throw new TypeError("refused for FAKEPASSWORD_8B");
      },
    };
    const store = new NeonOrganizationSettingsStore(executor as never);

    const refusal = await rejectionOf(store.read());

    expect((refusal as OrganizationSettingsStoreError).failure).toBe(
      "unreadable",
    );
    expect((refusal as OrganizationSettingsStoreError).cause).toEqual({
      name: "TypeError",
    });
    expect(markersFoundOn(refusal)).toEqual([]);
  });

  it("rejects as unreadable for a failure that is not an error at all", async () => {
    const refusal = await rejectionOf(failingWith("a string").read());

    expect((refusal as OrganizationSettingsStoreError).failure).toBe(
      "unreadable",
    );
    expect((refusal as OrganizationSettingsStoreError).cause).toMatchObject({
      name: "string",
    });
  });

  it("repeats a read after the empty reply of a cold start, as every read is repeated", async () => {
    let sends = 0;
    const driver: ScopedDriver<RecordedStatement> = {
      sql: recordedStatement,
      transaction: () => {
        sends += 1;
        return sends === 1
          ? Promise.reject(new SyntaxError("Unexpected end of JSON input"))
          : Promise.resolve([[], [GOOD_ROW]]);
      },
    };
    const store = new NeonOrganizationSettingsStore(
      asNeonExecutor(new ScopedExecutor(FAKE_ORGANIZATION_A, driver)),
    );

    expect(await store.read()).toEqual(LEMNARIA_STYLE_SETTINGS);
    expect(sends).toBe(2);
  });
});

describe("what the store sends", () => {
  it("sends the context first and one read, under the organization of its executor", async () => {
    const table = newModelledSettingsTable();
    table.plant(FAKE_ORGANIZATION_B, LEMNARIA_STYLE_SETTINGS);

    await new NeonOrganizationSettingsStore(
      table.executorFor(FAKE_ORGANIZATION_B),
    ).read();

    expect(table.statements.map(({ values }) => values)).toEqual([
      [FAKE_ORGANIZATION_B],
      [FAKE_ORGANIZATION_B],
    ]);
  });
});
