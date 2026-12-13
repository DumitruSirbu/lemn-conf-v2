import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  admitStaff,
  admitStaffWithoutKeepAlive,
} from "@/lib/server/staff/staff-admission";

import {
  accountRequest,
  captureConsole,
  freshAccountWorld,
} from "../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../support/lemnaria-organization";
import { signedInAs } from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);

/** An admitted staff request carries the organization the admission itself resolved, so no caller asks the host again. */

beforeEach(() => {
  freshAccountWorld();
  captureConsole();
});

const ADMISSIONS = [
  ["admitStaff", admitStaff],
  ["admitStaffWithoutKeepAlive", admitStaffWithoutKeepAlive],
] as const;

describe.each(ADMISSIONS)("%s", (_name, admit) => {
  it("names the organization the request's host resolves when it admits", async () => {
    const { session } = await signedInAs({ role: "operator" });
    const { cookies } = accountRequest("/api/staff/kitchens", {
      cookie: session.cookie,
    });

    const admission = await admit({
      cookies,
      event: "staff-kitchens",
      capability: "design.read.any",
    });

    expect(admission.kind).toBe("admitted");
    if (admission.kind === "admitted") {
      expect(admission.organization).toBe(LEMNARIA_ORGANIZATION_ID);
    }
  });
});
