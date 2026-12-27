import { beforeEach, vi } from "vitest";

import type { SignUpServices } from "@/lib/server/signup/signup-services";

import { currentSignUpWorld, freshSignUpWorld } from "./signup-store";

// The sign-up's stores are the persistence package's own fakes, fresh for each test, so no test reaches a database. The
// surface's reading is the module's own, so a test of a route sees the real conditions; a test of the wiring module
// itself unmocks the whole module. No test has a provisioning store until it brings one: reading it says so. The
// module-level `let` in the support file is the one state this keeps, and it is test code.
vi.mock("@/lib/server/signup/signup-services", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getSignUpServices: (): SignUpServices => ({
    signUps: currentSignUpWorld().store,
    liveNames: currentSignUpWorld().liveNames,
    get provisioning() {
      const { provisioning } = currentSignUpWorld();
      if (provisioning === undefined) {
        throw new Error("This test has no provisioning store.");
      }
      return provisioning;
    },
  }),
}));

beforeEach(freshSignUpWorld);
