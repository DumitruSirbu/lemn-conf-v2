import { beforeEach, vi } from "vitest";

import type { SignUpServices } from "@/lib/server/signup/signup-services";

import { currentSignUpWorld, freshSignUpWorld } from "./signup-store";

// The sign-up's store is the persistence package's own fake, fresh for each test, so no test reaches a database. A test
// of the wiring module itself unmocks it. The module-level `let` in the support file is the one state this keeps, and
// it is test code.
vi.mock("@/lib/server/signup/signup-services", () => ({
  getSignUpServices: (): SignUpServices => ({
    signUps: currentSignUpWorld().store,
  }),
}));

beforeEach(freshSignUpWorld);
