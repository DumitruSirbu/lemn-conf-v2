import { NeonKitchenUsageReader } from "../../src/neon-kitchen-usage-reader.js";
import { parseOrganizationId } from "../../src/organization-directory.js";
import { openScopedExecutor } from "../../src/scoped-executor.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./leaked-connection-markers.js";

/** The organization the usage reader's mocked-driver suites run as: a test organization, never Lemnaria's. */
export const MOCKED_USAGE_ORGANIZATION = parseOrganizationId(5);

/** A reader over the mocked driver, through a real scoped executor: each of its calls is one recorded transaction. */
export function newMockedUsageReader(): NeonKitchenUsageReader {
  return new NeonKitchenUsageReader(
    openScopedExecutor(
      MOCKED_USAGE_ORGANIZATION,
      WELL_FORMED_UNREACHABLE_VALUE,
    ),
  );
}
