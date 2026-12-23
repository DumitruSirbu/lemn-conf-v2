import type { OrganizationId } from "@lemnaria/persistence";
import { beforeEach, vi } from "vitest";

import {
  resetSettingsWorld,
  settingsStoreOfTest,
} from "./organization-settings-world";

// The settings store of every organization is the persistence package's own fake, fresh for each test, so no test reads
// a database and none sees another's rows or another's cached reading. A test of the instance itself unmocks it.
vi.mock("@/lib/server/organization/organization-settings-instance", () => ({
  getOrganizationSettingsStore: (organization: OrganizationId) =>
    settingsStoreOfTest(organization),
}));

beforeEach(resetSettingsWorld);
