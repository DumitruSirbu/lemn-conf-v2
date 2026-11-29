"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Whether the screen has gone, for an answer that arrives after it did: such an answer does nothing at all (no
 * reload, line or session sheet). The effect also sets the flag back, so a screen that mounts again starts as present.
 */
export function useHasScreenLeft(): () => boolean {
  const hasLeftRef = useRef(false);
  useEffect(() => {
    hasLeftRef.current = false;
    return () => {
      hasLeftRef.current = true;
    };
  }, []);
  return useCallback(() => hasLeftRef.current, []);
}
