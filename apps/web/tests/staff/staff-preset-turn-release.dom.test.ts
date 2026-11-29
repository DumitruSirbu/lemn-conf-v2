// @vitest-environment happy-dom
//
// The one write at a time of the presets screen is never left held (M13 W4b): whatever in the chain after a hide, a show or
// a move rejects, the turn comes back and the moving card stops saying it is moving. The write module is a stand-in that
// answers as each test says, since the real one never throws.
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { presetNameFactsOfColumns } from "@lemnaria/configurator-domain";

import {
  sendPresetMove,
  sendPresetVisibility,
  type PresetWriteOutcome,
} from "@/staff/staff-preset-write";
import {
  staffPresetImagePath,
  type StaffPresetWire,
} from "@/staff/staff-preset-wire";
import { useStaffPresetOrder } from "@/staff/use-staff-preset-order";
import {
  NO_NOTICE,
  useStaffPresetVisibility,
  type StaffPresetsReading,
} from "@/staff/use-staff-presets";
import { useOneWriteAtATime } from "@/staff/use-one-write-at-a-time";

import { flushPromises, renderHook } from "../support/render-hook";
import { staffPresetIdOf } from "../support/staff-presets-wire";

vi.mock("@/staff/staff-preset-write", () => ({
  sendPresetMove: vi.fn(),
  sendPresetVisibility: vi.fn(),
}));

const FIRST = staffPresetIdOf(1);
const SECOND = staffPresetIdOf(2);
const ORDER_CHANGED: PresetWriteOutcome = { kind: "order-changed" };
const PRESET_GONE: PresetWriteOutcome = { kind: "not-found" };
const WALLS = { aMm: 3000 };

function presetOf(serial: number): StaffPresetWire {
  const id = staffPresetIdOf(serial);
  return {
    id,
    position: serial,
    status: "published",
    shape: "linear",
    walls: WALLS,
    nameFacts: presetNameFactsOfColumns({
      shape: "linear",
      walls: WALLS,
      finish: undefined,
    }),
    imageUrl: staffPresetImagePath(id),
  };
}

const FIRST_PRESET = presetOf(1);
const SECOND_PRESET = presetOf(2);
const PRESETS = [FIRST_PRESET, SECOND_PRESET];

function mountScreenHooks(reloadInPlace: StaffPresetsReading["reloadInPlace"]) {
  return renderHook(() => {
    const writeTurn = useOneWriteAtATime();
    const reading: StaffPresetsReading = {
      state: { phase: "ready", presets: PRESETS },
      retry: vi.fn(),
      replacePresets: vi.fn(),
      reloadInPlace,
      writeTurn,
      notice: NO_NOTICE,
      announce: vi.fn(),
    };
    return {
      order: useStaffPresetOrder(reading),
      visibility: useStaffPresetVisibility(reading),
    };
  });
}

function rejectingReload(): StaffPresetsReading["reloadInPlace"] {
  return () => Promise.reject(new Error("the read broke"));
}

let mounted: ReturnType<typeof mountScreenHooks>;

beforeEach(() => {
  vi.mocked(sendPresetMove).mockReset();
  vi.mocked(sendPresetVisibility).mockReset();
});

afterEach(() => {
  mounted.unmount();
  document.body.replaceChildren();
});

describe("a write whose chain throws", () => {
  it("releases the turn after a hide whose answer cannot be sent on", async () => {
    vi.mocked(sendPresetVisibility).mockRejectedValue(new Error("no answer"));
    mounted = mountScreenHooks(rejectingReload());

    act(() => {
      mounted.result.current.visibility.toggleVisibility(FIRST_PRESET);
    });
    await flushPromises(4);
    act(() => {
      mounted.result.current.visibility.toggleVisibility(SECOND_PRESET);
    });

    expect(sendPresetVisibility).toHaveBeenCalledTimes(2);
  });

  it("releases the turn after a hide whose list read again throws", async () => {
    vi.mocked(sendPresetVisibility).mockResolvedValue(PRESET_GONE);
    mounted = mountScreenHooks(rejectingReload());

    act(() => {
      mounted.result.current.visibility.toggleVisibility(FIRST_PRESET);
    });
    await flushPromises(4);
    act(() => {
      mounted.result.current.visibility.toggleVisibility(SECOND_PRESET);
    });

    expect(sendPresetVisibility).toHaveBeenCalledTimes(2);
  });

  it("releases the turn and stops saying 'moving' after a move whose list read again throws", async () => {
    vi.mocked(sendPresetMove).mockResolvedValue(ORDER_CHANGED);
    mounted = mountScreenHooks(rejectingReload());

    act(() => {
      mounted.result.current.order.movePreset(FIRST, "down");
    });
    await flushPromises(4);

    expect(mounted.result.current.order.movingId).toBeUndefined();
    act(() => {
      mounted.result.current.order.movePreset(SECOND, "up");
    });
    expect(sendPresetMove).toHaveBeenCalledTimes(2);
  });
});
