import type { OrganizationId } from "@lemnaria/persistence";
import { describe, expect, it, vi } from "vitest";

import { perOrganization } from "@/lib/server/organization/per-organization";

const FIRST = 2 as OrganizationId;
const SECOND = 3 as OrganizationId;

describe("perOrganization", () => {
  it("makes nothing until an organization is asked for", () => {
    const make = vi.fn(() => ({}));

    perOrganization(make);

    expect(make).not.toHaveBeenCalled();
  });

  it("answers the same value for the same organization and makes it once", () => {
    const make = vi.fn(() => ({}));
    const get = perOrganization(make);

    const first = get(FIRST);
    const again = get(FIRST);

    expect(again).toBe(first);
    expect(make).toHaveBeenCalledTimes(1);
    expect(make).toHaveBeenCalledWith(FIRST);
  });

  it("answers another value for another organization", () => {
    const get = perOrganization(() => ({}));

    expect(get(SECOND)).not.toBe(get(FIRST));
  });

  it("keeps a value that is falsy, making it once", () => {
    const make = vi.fn(() => 0);
    const get = perOrganization(make);

    get(FIRST);
    get(FIRST);

    expect(make).toHaveBeenCalledTimes(1);
  });

  it("keeps each getter's values to itself", () => {
    const getOne = perOrganization(() => ({}));
    const getOther = perOrganization(() => ({}));

    expect(getOne(FIRST)).not.toBe(getOther(FIRST));
  });
});
