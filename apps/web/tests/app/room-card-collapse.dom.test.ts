// @vitest-environment happy-dom
//
// The room card over the desktop scene (`room-card.tsx`, frame C3): the customer can fold it down to a chip with the
// room's picture and name, and open it again from that chip; the phone's sheet has no fold.
import { KITCHEN_L_DESIGN } from "@lemnaria/configurator-domain";
import { NextIntlClientProvider } from "next-intl";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/i18n/navigation", () => ({
  Link: ({
    children,
    ...props
  }: { children: ReactNode } & Record<string, unknown>) =>
    createElement("a", props, children),
}));

import {
  RoomCard,
  RoomCardOverScene,
  type RoomCardActions,
} from "@/app/configurator/configure/room-card";
import ro from "@/messages/ro.json";

const ACTIONS: RoomCardActions = {
  changeHref: "/configurator/room",
  onChange: () => undefined,
  onStartOver: () => undefined,
};

let container: HTMLDivElement;
let root: Root;

function render(element: ReactNode): void {
  act(() => {
    root.render(
      createElement(NextIntlClientProvider, {
        locale: "ro",
        messages: ro,
        timeZone: "Europe/Chisinau",
        children: element,
      }),
    );
  });
}

function byTestId(testId: string): HTMLElement | null {
  return container.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
}

function click(testId: string): void {
  const target = byTestId(testId);
  if (!target) throw new Error(`no ${testId}`);
  act(() => {
    target.click();
  });
}

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

describe("the room card over the scene folds to a chip and opens again", () => {
  it("starts open, with a fold button named for what it does", () => {
    render(
      createElement(RoomCardOverScene, {
        room: KITCHEN_L_DESIGN.room,
        actions: ACTIONS,
      }),
    );
    expect(byTestId("room-card")).not.toBeNull();
    const fold = byTestId("room-card-collapse");
    expect(fold?.getAttribute("aria-label")).toBe(
      ro.configure.roomCard.collapse,
    );
    expect(fold?.getAttribute("aria-expanded")).toBe("true");
  });

  it("folded, shows only the chip — the room's name, no actions — and the chip opens the whole card again", () => {
    render(
      createElement(RoomCardOverScene, {
        room: KITCHEN_L_DESIGN.room,
        actions: ACTIONS,
      }),
    );

    click("room-card-collapse");

    expect(byTestId("room-card")).toBeNull();
    expect(byTestId("room-card-change")).toBeNull();
    const chip = byTestId("room-card-expand");
    expect(chip?.textContent).toBe(ro.configure.roomCard.title.LLeft);
    expect(chip?.getAttribute("aria-expanded")).toBe("false");
    expect(chip?.getAttribute("aria-label")).toBe(ro.configure.roomCard.expand);

    click("room-card-expand");

    expect(byTestId("room-card")).not.toBeNull();
    expect(byTestId("room-card-change")).not.toBeNull();
    expect(byTestId("room-card-expand")).toBeNull();
  });

  it("the phone's sheet card has no fold button", () => {
    render(
      createElement(RoomCard, {
        room: KITCHEN_L_DESIGN.room,
        actions: ACTIONS,
        testId: "room-sheet-card",
      }),
    );
    expect(byTestId("room-sheet-card")).not.toBeNull();
    expect(byTestId("room-card-collapse")).toBeNull();
  });
});
