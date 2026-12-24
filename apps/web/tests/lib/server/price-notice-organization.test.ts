import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { acknowledgePrices, readPriceNotice } from "@/lib/server/price-notice";

import { LEMNARIA_ORGANIZATION_ID } from "../../support/lemnaria-organization";
import { ACME } from "./organization/directory-for-tests";

// M18 W6a §5.5 (a): the organization a price-notice route holds is the one whose stores the notice reads and writes,
// whatever organization the host of the process would resolve to.

const { getPriceStores } = vi.hoisted(() => ({ getPriceStores: vi.fn() }));
vi.mock("@/lib/server/price-stores", () => ({ getPriceStores }));
vi.mock("@/lib/server/repository", () => ({
  getEditableDesignRepository: () => ({
    loadEditable: () => Promise.resolve({ kind: "found" }),
  }),
}));

const CREDENTIAL = { kind: "write-token" } as never;
const PAIR = { versionId: "version", availabilityRevision: "0" } as never;

beforeEach(() => {
  getPriceStores.mockReset();
  getPriceStores.mockRejectedValue(new Error("the stores are not reachable"));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the price notice's stores", () => {
  it.each([LEMNARIA_ORGANIZATION_ID, ACME.id])(
    "are those of the organization the notice read was asked in (%i)",
    async (organization) => {
      await readPriceNotice({
        organization,
        id: "design",
        credential: CREDENTIAL,
      });

      expect(getPriceStores).toHaveBeenCalledExactlyOnceWith(organization);
    },
  );

  it.each([LEMNARIA_ORGANIZATION_ID, ACME.id])(
    "are those of the organization the acknowledgement was asked in (%i)",
    async (organization) => {
      await acknowledgePrices({
        organization,
        id: "design",
        credential: CREDENTIAL,
        pair: PAIR,
      });

      expect(getPriceStores).toHaveBeenCalledExactlyOnceWith(organization);
    },
  );
});

describe("the line a failed price notice writes", () => {
  it.each([LEMNARIA_ORGANIZATION_ID, ACME.id])(
    "names the organization the notice was asked in, and nothing the failure said (%i)",
    async (organization) => {
      const written = vi.spyOn(console, "error");

      await readPriceNotice({
        organization,
        id: "design",
        credential: CREDENTIAL,
      });

      expect(written.mock.calls).toEqual([
        [
          "[price-notice]",
          {
            event: "failed",
            organizationId: organization,
            errorName: "InfrastructureFailure",
          },
        ],
      ]);
    },
  );
});
