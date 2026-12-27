import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";

import { writeFirstOrganizationLine } from "@/lib/server/organization/organization-first-line";

import { readSource } from "../server-source-support";
import { ACME, BETA } from "./directory-for-tests";

// The one writer of the lines that say an organization's settings or mail identity cannot be used: once for an
// organization and a reason in each set, and every line names the organization.

let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const LINE = { event: "an-event", organizationId: ACME.id } as const;

describe("writeFirstOrganizationLine", () => {
  it("names the organization it was written for, with the fields it was given and nothing else", () => {
    const withCause = { ...LINE, cause: "a-reason" };

    writeFirstOrganizationLine(new Set(), "a-reason", withCause);

    expect(warn).toHaveBeenCalledExactlyOnceWith("[organization]", {
      event: "an-event",
      organizationId: ACME.id,
      cause: "a-reason",
    });
  });

  it("writes a reason once for an organization in one set, however often it is asked", () => {
    const written = new Set<string>();

    for (let at = 0; at < 5; at += 1) {
      writeFirstOrganizationLine(written, "a-reason", LINE);
    }

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("writes again for another organization, and for another reason of the same one", () => {
    const written = new Set<string>();

    writeFirstOrganizationLine(written, "a-reason", LINE);
    writeFirstOrganizationLine(written, "a-reason", {
      ...LINE,
      organizationId: BETA.id,
    });
    writeFirstOrganizationLine(written, "another-reason", LINE);
    writeFirstOrganizationLine(written, "another-reason", LINE);

    expect(warn).toHaveBeenCalledTimes(3);
  });

  it("keeps two sets apart: one module's line never hides the other's", () => {
    writeFirstOrganizationLine(new Set(), "a-reason", LINE);
    writeFirstOrganizationLine(new Set(), "a-reason", LINE);

    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("is the only place the settings reader and the identity module reach console", () => {
    for (const path of [
      "lib/server/organization/organization-settings-reader.ts",
      "lib/server/organization/organization-mail-identity.ts",
    ]) {
      expect(readSource(path)).not.toMatch(/\bconsole\b/);
    }
  });
});
