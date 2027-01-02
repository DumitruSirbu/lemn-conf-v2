// @vitest-environment happy-dom
//
// The copy hook when two writes are out at once: an answer to the earlier press says nothing about the later one. Read
// from the hook itself, since a screen that shows the failure first would hide a wrongly raised "copied".
import { act } from "react";
import { afterEach, describe, expect, it } from "vitest";

import { useCopyText } from "@/done/use-copy-text";

import { flushPromises, renderHook } from "../support/render-hook";

interface HeldWrite {
  readonly accept: () => void;
  readonly refuse: () => void;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
});

/** A clipboard that answers no write until the test says so. */
function holdClipboardWrites(): HeldWrite[] {
  const writes: HeldWrite[] = [];
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: () =>
        new Promise<void>((resolve, reject) => {
          writes.push({
            accept: resolve,
            refuse: () => {
              reject(new Error("denied"));
            },
          });
        }),
    },
  });
  return writes;
}

describe("two writes out at once", () => {
  it("shows no copied state when the first is accepted after the second was refused", async () => {
    const writes = holdClipboardWrites();
    const hook = renderHook(() => useCopyText("https://example.test/ro"));
    act(() => {
      hook.result.current.copy();
    });
    act(() => {
      hook.result.current.copy();
    });
    expect(writes).toHaveLength(2);

    writes[1]?.refuse();
    await flushPromises();
    writes[0]?.accept();
    await flushPromises();

    expect(hook.result.current.isCopied).toBe(false);
    expect(hook.result.current.hasCopyFailed).toBe(true);
    hook.unmount();
  });
});
