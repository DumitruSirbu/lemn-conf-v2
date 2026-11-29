import { afterEach, describe, expect, it } from "vitest";

import {
  clearStaffPresetStore,
  registerStaffPresetStore,
  registeredStaffPresetStore,
  staffPresetStoreOf,
} from "./staff-preset-store-registry";

afterEach(clearStaffPresetStore);

describe("the staff preset store a test registers", () => {
  it("answers nothing until one is registered, and again after it is cleared", () => {
    expect(registeredStaffPresetStore()).toBeUndefined();

    registerStaffPresetStore(() => staffPresetStoreOf({}));
    expect(registeredStaffPresetStore()).toBeDefined();

    clearStaffPresetStore();
    expect(registeredStaffPresetStore()).toBeUndefined();
  });

  it("runs the methods it was given and throws, naming the method, for any other", async () => {
    const store = staffPresetStoreOf({
      recordPresetFromKitchen: () => Promise.resolve({ id: "made" }),
    });

    await expect(store.recordPresetFromKitchen({} as never)).resolves.toEqual({
      id: "made",
    });
    expect(() => store.listLive()).toThrow(
      "unregistered staff preset store method: listLive",
    );
  });
});
