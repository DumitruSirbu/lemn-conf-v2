import { readFileSync } from "node:fs";

// The Romanian words the sign-up pages show, read from the file the app reads, so that a reworded sentence is not a
// typo here. Only sentences with no placeholder are taken from it; a sentence with one is built by the spec.

interface SignUpMessages {
  readonly title: string;
  readonly companyName: { readonly label: string };
  readonly subdomain: { readonly label: string };
  readonly email: { readonly label: string };
  readonly languages: { readonly legend: string };
  readonly submit: string;
  readonly startAgain: string;
  readonly outcomeUnknown: { readonly title: string; readonly body: string };
  readonly errors: Readonly<Record<string, string>>;
  readonly availability: Readonly<Record<string, string>>;
  readonly confirmation: {
    readonly title: string;
    readonly consent: { readonly label: string };
    readonly submit: string;
    readonly expiredBody: string;
    readonly reopenBody: string;
    readonly takenTitle: string;
    readonly errors: Readonly<Record<string, string>>;
  };
  readonly notFound: { readonly body: string };
}

interface MessageFile {
  readonly signUp: SignUpMessages;
  readonly accountReset: { readonly linkInvalidTitle: string };
  readonly accountNotFound: { readonly title: string; readonly body: string };
  readonly accountForm: Readonly<Record<string, string>>;
  readonly designLoadError: {
    readonly suspendedTitle: string;
    readonly suspendedBody: string;
  };
}

export const romanianMessages = JSON.parse(
  readFileSync(
    new URL("../../../src/messages/ro.json", import.meta.url),
    "utf8",
  ),
) as MessageFile;

export const signUpCopy = romanianMessages.signUp;

/** The heading of the screen that says a link is gone: the account forms' own sentence. */
export const linkGoneTitle = romanianMessages.accountReset.linkInvalidTitle;
