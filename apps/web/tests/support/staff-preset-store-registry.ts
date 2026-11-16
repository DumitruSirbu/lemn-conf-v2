import type { StaffPresetStore } from "@lemnaria/persistence";

// The staff preset store a test world registers for the whole test file, so a route test that reaches
// `getStaffPresetStore` needs no `vi.mock` of its own (`vitest.setup.ts` answers with it). The key is on `globalThis`
// and not in this module's state: the setup file and the test's own imports may hold two copies of this module.

const STAFF_PRESET_STORE_KEY: unique symbol = Symbol.for(
  "lemnaria.test.staff-preset-store",
);

interface Holder {
  [STAFF_PRESET_STORE_KEY]?: () => StaffPresetStore;
}

function holder(): Holder {
  return globalThis as Holder;
}

export function registerStaffPresetStore(make: () => StaffPresetStore): void {
  holder()[STAFF_PRESET_STORE_KEY] = make;
}

export function clearStaffPresetStore(): void {
  Reflect.deleteProperty(globalThis, STAFF_PRESET_STORE_KEY);
}

/** The registered store, or nothing: the setup then answers with the module's own. */
export function registeredStaffPresetStore(): StaffPresetStore | undefined {
  return holder()[STAFF_PRESET_STORE_KEY]?.();
}

/**
 * A store that implements only the methods it is given. Any other method throws `unregistered staff preset store
 * method: NAME`, so a route that starts to call one the test's world does not stand for fails loudly instead of
 * reading `undefined`.
 */
export function staffPresetStoreOf(
  methods: Partial<StaffPresetStore>,
): StaffPresetStore {
  return new Proxy(methods, {
    get(target, name) {
      const method = Reflect.get(target, name) as unknown;
      if (method === undefined) {
        throw new Error(
          `unregistered staff preset store method: ${String(name)}`,
        );
      }
      return method;
    },
  }) as StaffPresetStore;
}
