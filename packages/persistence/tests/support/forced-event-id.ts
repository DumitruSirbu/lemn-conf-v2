/** The id the next `nanoid()` call answers instead of a fresh one; a test sets it just before the call it targets. */
export const forcedEventId: { next: string | undefined } = { next: undefined };

/**
 * `nanoid` with every id passed through, except the one a test asked for next. A test file installs it with
 * `vi.mock("nanoid", async (importOriginal) => (await import("./support/forced-event-id.js")).passingThrough(
 * await importOriginal<typeof import("nanoid")>()))`, because a `vi.mock` factory cannot close over an import.
 */
export function passingThrough<
  Module extends { nanoid: (size?: number) => string },
>(original: Module): Module {
  return {
    ...original,
    nanoid: (size?: number) => {
      const forced = forcedEventId.next;
      forcedEventId.next = undefined;
      return forced ?? original.nanoid(size);
    },
  };
}
