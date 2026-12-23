import {
  isUsableMailDisplayName,
  type UsableMailDisplayName,
} from "@/lib/server/mail/mail-identity";

/** A name that passes the sender's rule, as the type a loader asks for; a name that does not is the test's own mistake. */
export function usableNameForTest(text: string): UsableMailDisplayName {
  if (!isUsableMailDisplayName(text)) {
    throw new Error(
      `The test's name ${JSON.stringify(text)} is not a usable sender name.`,
    );
  }
  return text;
}

/**
 * Any text as the type a loader asks for, for a test of what the loader does with a text, whatever the text holds (ICU
 * syntax, a line break, a lone surrogate). It judges nothing: the sender's rule is tested where it lives.
 */
export function unjudgedNameForTest(text: string): UsableMailDisplayName {
  return text as UsableMailDisplayName;
}
