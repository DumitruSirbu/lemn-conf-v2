// M22 W3b-A, adversarial. `payment-intent-store-instance.test.ts` asks two organizations once each, in order; here
// the calls interleave and repeat, and an organization's executor fails to open.
import type { OrganizationId } from "@lemnaria/persistence";
import fc from "fast-check";
import { beforeEach, describe, expect, it, vi } from "vitest";

interface BoundStore {
  readonly boundTo: OrganizationId;
}

const persistence = vi.hoisted(() => ({
  openScopedExecutor: vi.fn((organization: unknown) => ({ organization })),
}));

vi.mock("@lemnaria/persistence", () => ({
  openScopedExecutor: persistence.openScopedExecutor,
  NeonPaymentIntentStore: vi.fn(function Store(
    this: { boundTo: unknown },
    executor: { organization: unknown },
  ) {
    this.boundTo = executor.organization;
  }),
}));

const ORGANIZATIONS = [1, 2, 3, 4] as unknown as readonly OrganizationId[];

async function freshStoreGetter() {
  vi.resetModules();
  const { getPaymentIntentStore } = await import(
    "@/lib/server/payments/payment-intent-store-instance"
  );
  return (organization: OrganizationId): BoundStore =>
    getPaymentIntentStore(organization) as unknown as BoundStore;
}

beforeEach(() => {
  persistence.openScopedExecutor.mockClear();
});

describe("getPaymentIntentStore across organizations", () => {
  it("answers each call with that organization's own store, over any order of calls", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.constantFrom(...ORGANIZATIONS), { maxLength: 30 }),
        async (calls) => {
          persistence.openScopedExecutor.mockClear();
          const storeOf = await freshStoreGetter();
          const first = new Map<OrganizationId, BoundStore>();

          for (const organization of calls) {
            const store = storeOf(organization);
            expect(store.boundTo).toBe(organization);
            expect(store).toBe(first.get(organization) ?? store);
            first.set(organization, store);
          }

          expect(persistence.openScopedExecutor).toHaveBeenCalledTimes(
            new Set(calls).size,
          );
        },
      ),
    );
  });

  it("holds nothing for an organization whose executor failed, and gives it no other's store", async () => {
    const [working, failing] = ORGANIZATIONS as [
      OrganizationId,
      OrganizationId,
    ];
    const storeOf = await freshStoreGetter();
    const held = storeOf(working);
    persistence.openScopedExecutor.mockImplementationOnce(() => {
      throw new Error("no connection");
    });

    expect(() => storeOf(failing)).toThrow("no connection");

    expect(storeOf(failing).boundTo).toBe(failing);
    expect(storeOf(working)).toBe(held);
  });
});
