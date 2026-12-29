// Points one CI job at its own test database: the shared connection string with only the database
// name swapped, so CI holds one secret for all of them.
import { appendFileSync } from "node:fs";
import { URL } from "node:url";

const databaseName = process.argv[2] ?? "";
const sharedUrl = process.env.SHARED_TEST_DATABASE_URL ?? "";
const environmentFile = process.env.GITHUB_ENV ?? "";

if (!/^lemn_conf_ci_(exclusive|shard)_\d$/.test(databaseName))
  fail("expected a CI job's database name as the only argument");
if (sharedUrl === "")
  fail(
    "TEST_DATABASE_URL is not set. Add it as a repository secret under Settings > Secrets and variables > Actions",
  );
if (environmentFile === "")
  fail("GITHUB_ENV is not set; this runs only in GitHub Actions");

const jobUrl = withDatabaseName(sharedUrl, databaseName);
// GitHub masks the secret itself, not a string derived from it.
console.log(`::add-mask::${jobUrl}`);
appendFileSync(environmentFile, `TEST_DATABASE_URL=${jobUrl}\n`);
console.log(`This job uses the database ${databaseName}.`);

function withDatabaseName(connectionUrl, name) {
  // A parse error quotes its input, so it is replaced rather than rethrown.
  if (!URL.canParse(connectionUrl)) fail("TEST_DATABASE_URL is not a URL");
  const url = new URL(connectionUrl);
  url.pathname = `/${name}`;
  return url.toString();
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
