// Tests for the M18 test-database assertion. `node --test`: no database, no network.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  M18_TEST_DATABASE,
  WrongDatabaseError,
  reachedDatabaseLine,
} from "./assert-m18-test-database.mjs";

const SCRIPT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "assert-m18-test-database.mjs",
);
const PASSWORD = "FAKE-PASSWORD-9d41";
const urlNaming = (database, query = "") =>
  `postgresql://some-owner:${PASSWORD}@ep-fake-host.invalid/${database}${query}`;

function runWith(value) {
  const env = { PATH: process.env.PATH };
  if (value !== undefined) env.TEST_DATABASE_URL = value;
  return spawnSync(process.execPath, [SCRIPT], { env, encoding: "utf8" });
}

test("a URL naming M18's test database passes and prints exactly the evidence line", () => {
  const result = runWith(urlNaming(M18_TEST_DATABASE, "?sslmode=require"));

  assert.equal(result.status, 0);
  assert.equal(
    result.stdout,
    `TEST_DATABASE_URL names "${M18_TEST_DATABASE}"\n`,
  );
  assert.equal(result.stderr, "");
});

test("the shared staging database, the application database and M18's dev database fail", () => {
  for (const database of [
    "lemn-conf-v2-staging",
    "lemn-conf-v2",
    "lemn_conf_m18_dev",
    `${M18_TEST_DATABASE}_other`,
    "",
  ]) {
    const result = runWith(urlNaming(database));

    assert.equal(result.status, 1, database);
    assert.equal(result.stdout, "", database);
  }
});

test("a dbname query parameter cannot redirect a URL that names the right path, and the refusal says so", () => {
  assert.throws(
    () =>
      reachedDatabaseLine(
        urlNaming(M18_TEST_DATABASE, "?dbname=lemn-conf-v2-staging"),
      ),
    (error) =>
      error instanceof WrongDatabaseError &&
      error.name === "WrongDatabaseError" &&
      /dbname parameter/.test(error.message) &&
      !error.message.includes(PASSWORD),
  );
});

test("an unset, empty or unparseable value fails", () => {
  for (const value of [undefined, "", "   ", "not a url"]) {
    const result = runWith(value);

    assert.equal(result.status, 1, String(value));
    assert.equal(result.stdout, "", String(value));
  }
});

test("no output of any run holds the URL, its password or its host", () => {
  for (const value of [
    urlNaming(M18_TEST_DATABASE),
    urlNaming("lemn-conf-v2-staging"),
    `not a url ${PASSWORD}`,
  ]) {
    const result = runWith(value);
    const output = result.stdout + result.stderr;

    assert.ok(!output.includes(PASSWORD));
    assert.ok(!output.includes("ep-fake-host"));
    assert.ok(!output.includes("some-owner"));
    assert.ok(!output.includes("lemn-conf-v2-staging"));
  }
});
