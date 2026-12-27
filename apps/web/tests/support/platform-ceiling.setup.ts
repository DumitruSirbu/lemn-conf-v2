import { beforeEach, vi } from "vitest";

import {
  currentPlatformCeilingStore,
  freshPlatformCeilingStore,
} from "./platform-ceiling-store";

// The platform's counter is the persistence package's own fake, fresh for each test, so no test counts in a database
// and none sees another's hits. A test of the instance itself unmocks it. The module-level `let` in the support file is
// the one state this keeps, and it is test code.
vi.mock("@/lib/server/rate-limit/platform-rate-limit-store-instance", () => ({
  getPlatformRateLimitStore: () => currentPlatformCeilingStore(),
}));

beforeEach(freshPlatformCeilingStore);
