// A payment run's server is given the application role's connection and no other: checked here, as the runs themselves
// need a database.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OWNER_URL = "postgres://owner:pw@db.test.invalid/lemnaria_test";
const ROLE_URL = "postgres://app:pw@db.test.invalid/lemnaria_test";
const BLANKED = {
  TEST_DATABASE_URL: "",
  MIGRATION_DATABASE_URL: "",
  PROVISIONING_DATABASE_URL: "",
};

interface ServerConfig {
  readonly env: Record<string, string>;
}
interface RunConfig {
  readonly webServer: ServerConfig | readonly ServerConfig[];
}

async function serversOf(config: string): Promise<readonly ServerConfig[]> {
  const loaded = (await import(config)) as { default: RunConfig };
  return [loaded.default.webServer].flat();
}

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.stubEnv("TEST_DATABASE_URL", OWNER_URL);
  vi.stubEnv("DATABASE_URL", "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe.each([
  "../../../playwright.payments.config",
  "../../../playwright.payments-production.config",
])("%s", (config) => {
  it("refuses to start without the application role's connection", async () => {
    vi.stubEnv("E2E_SERVER_DATABASE_URL", "");

    await expect(serversOf(config)).rejects.toThrow(
      "E2E_SERVER_DATABASE_URL is not set",
    );
  });

  it("gives every server that connection and blanks the others", async () => {
    vi.stubEnv("E2E_SERVER_DATABASE_URL", ROLE_URL);

    const servers = await serversOf(config);

    expect(servers.length).toBeGreaterThan(0);
    for (const { env } of servers) {
      expect(env).toMatchObject({ ...BLANKED, DATABASE_URL: ROLE_URL });
    }
  });
});
