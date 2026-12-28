"use client";

import { useSyncExternalStore } from "react";

import {
  documentCaptureState,
  subscribeDocumentCapture,
  type DocumentCaptureState,
} from "./document-capture-registry";

/** Whether a capturable canvas is mounted and whether its frames can be read yet; the button's "preparing" state. */
export function useDocumentCaptureState(): DocumentCaptureState {
  return useSyncExternalStore(
    subscribeDocumentCapture,
    documentCaptureState,
    () => "absent",
  );
}
