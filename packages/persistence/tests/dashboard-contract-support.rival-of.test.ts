import { describe, expect, it } from "vitest";
import type { TestContext } from "vitest";

import { rivalOf } from "./support/dashboard-contract-support.js";

/**
 * `rivalOf` (W8a-18): a contract arm that supplies no second organization is a defect, not a case to skip, because a
 * skipped isolation case reads as a pass.
 */
function contextNamed(name: string): TestContext {
  return { task: { name } } as TestContext;
}

describe("rivalOf", () => {
  it("throws, naming the case, when the arm supplies no rival, and does not skip it", () => {
    let skipped = false;
    const context = {
      ...contextNamed("shows A none of the versions B publishes"),
      skip: () => {
        skipped = true;
      },
    } as unknown as TestContext;

    expect(() => rivalOf({}, context)).toThrow(
      /"shows A none of the versions B publishes" needs the world of a second organization/,
    );
    expect(skipped).toBe(false);
  });

  it("answers the world the arm's rival makes", async () => {
    const rival = { name: "organization B" };

    const answered = await rivalOf(
      { rival: () => Promise.resolve(rival) },
      contextNamed("any case"),
    );

    expect(answered).toBe(rival);
  });
});
