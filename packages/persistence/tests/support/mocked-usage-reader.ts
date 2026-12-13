import { NeonKitchenUsageReader } from "../../src/neon-kitchen-usage-reader.js";
import { parseOrganizationId } from "../../src/organization-directory.js";
import { ScopedExecutor } from "../../src/scoped-executor.js";
import { mockedScopedDriver } from "./mocked-neon-query-driver.js";
import { asNeonExecutor } from "./recording-scoped-executor.js";

/** The organization the usage reader's mocked-driver suites run as: a test organization, never Lemnaria's. */
export const MOCKED_USAGE_ORGANIZATION = parseOrganizationId(5);

/**
 * A reader over the recording driver, through a real scoped executor: each of its calls is one recorded transaction.
 * The executor is built over the driver itself, so no connection is opened.
 */
export function newMockedUsageReader(): NeonKitchenUsageReader {
  return new NeonKitchenUsageReader(
    asNeonExecutor(
      new ScopedExecutor(MOCKED_USAGE_ORGANIZATION, mockedScopedDriver),
    ),
  );
}
