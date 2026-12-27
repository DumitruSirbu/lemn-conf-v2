import {
  judgeSubdomain,
  SUBDOMAIN_MAX_LENGTH,
  SUBDOMAIN_MIN_LENGTH,
} from "@lemnaria/configurator-domain";

import type { SignUpCopy } from "@/i18n/content";

import type { SignUpAvailability } from "./signup-availability-answer";

// What is known of the address in the field, and how each state is told. No React here.

/** How long the person pauses typing the address before the form asks whether it is free. Leaving the field asks at
 *  once. The availability route allows 60 questions an hour, so a name is asked about once. */
export const AVAILABILITY_PAUSE_MS = 400;

export type NameStatus = "checking" | SignUpAvailability["kind"];

export interface NameAnswer {
  readonly name: string;
  readonly status: NameStatus;
}

/** A name the form's own rules turn down is told at once, with the rule's word. */
export function refusedLocally(
  name: string,
): "reserved" | "invalid" | undefined {
  const judgement = judgeSubdomain(name);
  return judgement.ok ? undefined : judgement.code;
}

/** An answer that is a fact about the name. A failure to ask is not one, so the next leaving of the field asks again. */
export type SettledStatus = Exclude<NameStatus, "checking" | "unanswerable">;

/** How many names' answers the page keeps: a person tries a few names, and a name past these is asked about again. */
export const MAX_REMEMBERED_NAMES = 16;

/** Keeps `status` as the answer for `name`, newest last, and lets go of the oldest name past the bound. */
export function rememberAnswer(
  answers: Map<string, SettledStatus>,
  name: string,
  status: SettledStatus,
): void {
  answers.delete(name);
  answers.set(name, status);
  for (const oldest of answers.keys()) {
    if (answers.size <= MAX_REMEMBERED_NAMES) return;
    answers.delete(oldest);
  }
}

/** Whether `status` is one a name keeps. */
export function isSettled(status: NameStatus): status is SettledStatus {
  return status !== "checking" && status !== "unanswerable";
}

export function availabilityTextOf(
  copy: SignUpCopy,
  status: NameStatus,
): string {
  switch (status) {
    case "checking":
      return copy.availability.checking;
    case "available":
      return copy.availability.available;
    case "taken":
      return copy.availability.taken;
    case "reserved":
      return copy.availability.reserved;
    case "invalid":
      return copy.availability.invalid(
        SUBDOMAIN_MIN_LENGTH,
        SUBDOMAIN_MAX_LENGTH,
      );
    case "unanswerable":
      return copy.availability.unanswerable;
  }
}

export function toneOfStatus(
  status: NameStatus,
): "available" | "refused" | "quiet" {
  if (status === "available") return "available";
  return status === "checking" || status === "unanswerable"
    ? "quiet"
    : "refused";
}

/** What is known of the name now in the field: an answer for another name says nothing of this one. */
export function statusShownFor(
  shown: NameAnswer | undefined,
  name: string,
): NameStatus | undefined {
  return shown?.name === name ? shown.status : undefined;
}
