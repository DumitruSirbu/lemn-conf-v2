// @vitest-environment happy-dom
//
// M21 W5 S10: a premium-locked save is not a lost session. Where a refused save while a client is signed in makes the editor
// ask the session route and may open the session-expired sheet (`unauthorized`), `premium-locked` asks nothing and opens
// nothing.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ refresh: vi.fn() }));

vi.mock("@/account/session/use-account-session", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/account/session/use-account-session")
  >()),
  useAccountSession: () => ({ kind: "client", email: "a@example.test" }),
  refreshSession: session.refresh,
}));

import { useSessionExpiry } from "@/account/session/use-session-expiry";
import type { SaveStatus } from "@/persistence/save-coalescer";
import { useConfiguratorStore } from "@/store/configurator-store";

let container: HTMLDivElement;
let root: Root;

function Probe() {
  useSessionExpiry();
  return null;
}

beforeEach(() => {
  session.refresh.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  useConfiguratorStore.getState().setSaveStatus("idle");
});

function mountWithSaveStatus(status: SaveStatus): void {
  act(() => {
    root.render(createElement(Probe));
  });
  act(() => {
    useConfiguratorStore.getState().setSaveStatus(status);
  });
}

describe("the session check after a refused save", () => {
  it("is made for an unauthorized save by a signed-in client, which is the control", () => {
    mountWithSaveStatus("unauthorized");

    expect(session.refresh).toHaveBeenCalledTimes(1);
  });

  it.each(["premium-locked", "stopped", "conflict", "error"] as const)(
    "is not made for a %s save, so no session-expired sheet can follow",
    (status) => {
      mountWithSaveStatus(status);

      expect(session.refresh).not.toHaveBeenCalled();
    },
  );
});
