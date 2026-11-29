import "server-only";

import type { StaffPresetStore } from "@lemnaria/persistence";
import { NeonStaffPresetStore } from "@lemnaria/persistence";

let staffPresetStore: StaffPresetStore | undefined;

/**
 * The staff preset store's one instance, made on first use and never at import or build, so no connection is opened
 * where no preset is read. A module of its own, beside the kitchen reader's and the audit store's, so a test that fakes
 * one does not take the others along.
 */
export function getStaffPresetStore(): StaffPresetStore {
  staffPresetStore ??= new NeonStaffPresetStore();
  return staffPresetStore;
}
