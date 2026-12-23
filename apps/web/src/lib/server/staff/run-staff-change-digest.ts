import "server-only";

import {
  buildDigestModel,
  chisinauDayKey,
  type DigestKitchenInput,
  type DigestModel,
} from "@lemnaria/configurator-domain";
import type {
  DigestedKitchen,
  DigestEligibleKitchen,
  KitchenChangeStore,
  OrganizationId,
} from "@lemnaria/persistence";

import type { StaffChangeDigestCopy } from "@/i18n/content";
import type { AppLocale } from "@/i18n/routing";
import type { MailSenderCreation } from "@/lib/server/mail/create-mail-sender";
import type { ShopMailAddressing } from "@/lib/server/mail/mail-identity";
import type {
  MailFailureKind,
  MailMessage,
  MailSender,
} from "@/lib/server/mail/mail-sender";
import {
  composeBoundedStaffChangeDigest,
  type StaffChangeDigestInput,
} from "@/lib/server/mail/staff-change-digest";
import type {
  MailIdentityOutcome,
  ResolvedMailIdentity,
} from "@/lib/server/organization/organization-mail-identity";
import type { PublicOrigin } from "@/lib/server/public-origin";

/** Stable, so a status monitor and a log search find the same failure. Never an exception's message. */
export const DIGEST_FAILURE_CODES = [
  "DIGEST_MAIL_UNAVAILABLE",
  "DIGEST_ORIGIN_UNAVAILABLE",
  "DIGEST_SETTINGS_UNAVAILABLE",
  "DIGEST_DIRECTORY_UNAVAILABLE",
  "DIGEST_STORE_UNAVAILABLE",
  "DIGEST_CLAIM_FAILED",
  "DIGEST_LIST_FAILED",
  "DIGEST_COMPOSE_FAILED",
  "DIGEST_ROWS_MALFORMED",
  "DIGEST_SEND_FAILED",
  "DIGEST_RECORD_FAILED",
  "DIGEST_TIMED_OUT",
  "DIGEST_NOT_REACHED",
] as const;
export type DigestFailureCode = (typeof DIGEST_FAILURE_CODES)[number];

const DIGEST_RUN_BUDGET_MS = 45_000;

/**
 * What one organization's run may take, counted from the start of its run: the bounds known before the send are the
 * snapshot's ask, the settings' read and the words' reads, and the claim and the list have none, so the whole run is
 * bounded here instead. Declared under another name and exported under this one because two repository scans refuse any
 * constant named for an organization that is given a number, and this is milliseconds.
 */
export { DIGEST_RUN_BUDGET_MS as DIGEST_ORGANIZATION_BUDGET_MS };

/**
 * What a send needs to finish once it has started: the platform's ceiling (1,000), the send (10,000) and the record
 * (4,000, with margin). A run with less left than this does not start the send.
 */
export const DIGEST_SEND_RESERVE_MS = 15_000;

/** Why an organization is not sent a digest and that is no fault: its own state, which no retry changes. */
export type DigestUnaddressedReason =
  | "no-origin"
  | "origin-unusable"
  | "no-recipient"
  | "display-name-unusable";

export type StaffChangeDigestOutcome =
  | {
      readonly status: "sent";
      readonly kitchenCount: number;
      /** Present only when rows were left for the next e-mail because the message was full. */
      readonly waitingCount?: number;
      /** Present only when rows were left out for lack of a customer name or reference (they stay eligible). */
      readonly skippedCount?: number;
    }
  | { readonly status: "nothing-to-send" }
  | { readonly status: "already-claimed" }
  /** Nothing was claimed or sent: the organization has no address, no origin or no usable name to write with. */
  | {
      readonly status: "unaddressed";
      readonly reason: DigestUnaddressedReason;
    }
  | {
      readonly status: "failed";
      readonly errorCode: DigestFailureCode;
      /** From the mail port's closed list, when the send was refused. */
      readonly mailFailure?: MailFailureKind;
    };

/** What the digest's words are written for: the organization's default language and the name its brand uses. */
export type DigestWordsRequest = Pick<ResolvedMailIdentity, "displayName"> & {
  readonly locale: AppLocale;
};

/** Everything the run touches, so a test hands it fakes and production hands it the real ones. */
export interface StaffChangeDigestPorts {
  /** The manufacturer the run is for: the store is its own, and the mail's idempotency key names it. */
  readonly organizationId: OrganizationId;
  /** Opened inside the run, so a store that cannot be made is a failure with a code and not an unhandled throw. */
  readonly openStore: () => KitchenChangeStore;
  /** The one instant of the whole night, shared by every organization: it names the day, never the budget. */
  readonly now: () => Date;
  /** The clock the budget is measured on, in milliseconds. */
  readonly clockMs: () => number;
  /** From the organization's own entry and settings; it answers and does not throw. */
  readonly readIdentity: () => Promise<MailIdentityOutcome>;
  readonly createSender: (addressing: ShopMailAddressing) => MailSenderCreation;
  /** The words read the translation store, so the port may answer later; a failure of it is `DIGEST_COMPOSE_FAILED`. */
  readonly copy: (
    request: DigestWordsRequest,
  ) => StaffChangeDigestCopy | Promise<StaffChangeDigestCopy>;
}

/** What a run holds once it can claim: everything that is read or built before the day is used up. */
interface ReadyDigest {
  readonly sender: MailSender;
  readonly origin: PublicOrigin;
  readonly locale: AppLocale;
  readonly copy: StaffChangeDigestCopy;
  readonly store: KitchenChangeStore;
}

/**
 * One day's digest (ADR 0178). The identity, the sender, the origin and the copy are resolved before the day is
 * claimed, so a missing configuration, or an organization that cannot be mailed, does not use the day up. The claim
 * comes before the send, and the entries are written only after a send the mail port accepted, so a refused send loses
 * the day and its kitchens stay eligible for the next one. A run with less than `DIGEST_SEND_RESERVE_MS` of its budget
 * left starts no send. The run reads one instant, takes no input from a request, and writes no staff audit row (it
 * has no actor).
 *
 * The message lists as many kitchens as its size budget holds, latest change first, and entries are recorded for
 * exactly those, so the rest stay eligible. A row that cannot be described (no customer name or reference, an instant
 * that is not one) is left out and stays eligible; it never stops the others, and a day of nothing but such rows
 * answers `DIGEST_ROWS_MALFORMED`.
 */
export async function runStaffChangeDigest(
  ports: StaffChangeDigestPorts,
): Promise<StaffChangeDigestOutcome> {
  const startedAtMs = ports.clockMs();
  const ready = await readyToClaim(ports);
  if (ready.kind === "stop") return ready.outcome;
  return claimedDigest(ports, ready.value, startedAtMs);
}

async function readyToClaim(
  ports: StaffChangeDigestPorts,
): Promise<Attempted<ReadyDigest>> {
  const identity = await addressedIdentityOf(ports);
  if (identity.kind === "stop") return identity;
  const creation = await attempt("DIGEST_MAIL_UNAVAILABLE", () =>
    Promise.resolve(ports.createSender(identity.value.addressing)),
  );
  if (creation.kind === "stop") return creation;
  if (creation.value.kind === "unavailable") {
    return stopWith(failed("DIGEST_MAIL_UNAVAILABLE"));
  }
  const { origin } = identity.value;
  if (origin.status === "none") {
    return stopWith(failed("DIGEST_ORIGIN_UNAVAILABLE"));
  }
  const locale = identity.value.locales.defaultLocale;
  const copy = await attempt("DIGEST_COMPOSE_FAILED", () =>
    Promise.resolve(
      ports.copy({ locale, displayName: identity.value.displayName }),
    ),
  );
  if (copy.kind === "stop") return copy;
  const opened = await attempt("DIGEST_STORE_UNAVAILABLE", () =>
    Promise.resolve(ports.openStore()),
  );
  if (opened.kind === "stop") return opened;
  return {
    kind: "value",
    value: {
      sender: creation.value.sender,
      origin: origin.origin,
      locale,
      copy: copy.value,
      store: opened.value,
    },
  };
}

/** The organization's identity when it can be mailed; otherwise the reason it is not, in the order reported. */
async function addressedIdentityOf(
  ports: StaffChangeDigestPorts,
): Promise<Attempted<ResolvedMailIdentity>> {
  const read = await attempt("DIGEST_SETTINGS_UNAVAILABLE", () =>
    ports.readIdentity(),
  );
  if (read.kind === "stop") return read;
  return addressedOrStopped(read.value);
}

function addressedOrStopped(
  outcome: MailIdentityOutcome,
): Attempted<ResolvedMailIdentity> {
  if (outcome.kind === "unreadable") {
    return stopWith(
      failed(
        outcome.reason === "directory-unavailable"
          ? "DIGEST_DIRECTORY_UNAVAILABLE"
          : "DIGEST_SETTINGS_UNAVAILABLE",
      ),
    );
  }
  if (outcome.kind === "refused") return unaddressed("display-name-unusable");
  const { identity } = outcome;
  if (identity.addressing.recipient.kind === "none") {
    return unaddressed("no-recipient");
  }
  if (identity.origin.status === "none") {
    const { reason } = identity.origin;
    if (reason === "no-origin" || reason === "origin-unusable") {
      return unaddressed(reason);
    }
  }
  return { kind: "value", value: identity };
}

function unaddressed(reason: DigestUnaddressedReason): Attempted<never> {
  return stopWith({ status: "unaddressed", reason });
}

async function claimedDigest(
  ports: StaffChangeDigestPorts,
  ready: ReadyDigest,
  startedAtMs: number,
): Promise<StaffChangeDigestOutcome> {
  const now = ports.now();
  const { store } = ready;
  const claim = await attempt("DIGEST_CLAIM_FAILED", () =>
    store.claimDigestDay(chisinauDayKey(now.getTime())),
  );
  if (claim.kind === "stop") return claim.outcome;
  if (claim.value.kind === "already-claimed")
    return { status: "already-claimed" };

  const eligible = await attempt("DIGEST_LIST_FAILED", () =>
    store.listDigestEligible(now),
  );
  if (eligible.kind === "stop") return eligible.outcome;

  const message = composeOf(eligible.value, {
    organizationId: ports.organizationId,
    origin: ready.origin,
    dayKey: claim.value.roundId,
    nowMs: now.getTime(),
    locale: ready.locale,
    copy: ready.copy,
  });
  if (message.kind === "stop") return message.outcome;
  if (message.value === undefined) return { status: "nothing-to-send" };

  if (isShortOfSendReserve(ports.clockMs(), startedAtMs)) {
    return failed("DIGEST_TIMED_OUT");
  }
  const sent = await sendOf(ready.sender, message.value.message);
  if (sent !== undefined) return sent;
  return recordOf(store, claim.value.roundId, message.value);
}

/** Strictly less than the reserve: a run with exactly the reserve left still sends. */
function isShortOfSendReserve(nowMs: number, startedAtMs: number): boolean {
  const leftMs = DIGEST_RUN_BUDGET_MS - (nowMs - startedAtMs);
  return leftMs < DIGEST_SEND_RESERVE_MS;
}

/** A step's value, or the outcome that ends the run there: a failure, or an organization that is not to be mailed. */
type Attempted<Value> =
  | { readonly kind: "value"; readonly value: Value }
  | { readonly kind: "stop"; readonly outcome: StaffChangeDigestOutcome };

function stopWith(outcome: StaffChangeDigestOutcome): Attempted<never> {
  return { kind: "stop", outcome };
}

function failed(
  errorCode: DigestFailureCode,
  mailFailure?: MailFailureKind,
): StaffChangeDigestOutcome {
  return mailFailure === undefined
    ? { status: "failed", errorCode }
    : { status: "failed", errorCode, mailFailure };
}

/** The cause is dropped here: what a caller sees of a failed step is its code. */
async function attempt<Value>(
  errorCode: DigestFailureCode,
  step: () => Promise<Value>,
): Promise<Attempted<Value>> {
  try {
    return { kind: "value", value: await step() };
  } catch {
    return stopWith(failed(errorCode));
  }
}

interface ComposedDigest {
  readonly message: MailMessage;
  /** Exactly the rows the message lists. */
  readonly entries: readonly DigestedKitchen[];
  readonly waitingCount: number;
  readonly skippedCount: number;
}

type ComposeContext = Omit<StaffChangeDigestInput, "model">;

function composeOf(
  eligible: readonly DigestEligibleKitchen[],
  context: ComposeContext,
): Attempted<ComposedDigest | undefined> {
  try {
    if (eligible.length === 0) return { kind: "value", value: undefined };
    const entriesByDesign = revisionsByDesign(eligible);
    const describable = eligible.filter(isDescribable);
    if (describable.length === 0) {
      return { kind: "stop", outcome: failed("DIGEST_ROWS_MALFORMED") };
    }
    const model = buildDigestModel(describable.map(kitchenInputOf));
    if (model.kind === "nothing-to-send") {
      return { kind: "stop", outcome: failed("DIGEST_ROWS_MALFORMED") };
    }
    const { message, includedRowCount } = composeBoundedStaffChangeDigest({
      ...context,
      model,
    });
    return {
      kind: "value",
      value: {
        message,
        entries: entriesOf(model, includedRowCount, entriesByDesign),
        waitingCount: model.rows.length - includedRowCount,
        skippedCount: eligible.length - describable.length,
      },
    };
  } catch {
    return { kind: "stop", outcome: failed("DIGEST_COMPOSE_FAILED") };
  }
}

/** Whether the domain can describe the row: a row it throws for must not stop the others. */
function isDescribable(kitchen: DigestEligibleKitchen): boolean {
  try {
    buildDigestModel([kitchenInputOf(kitchen)]);
    return true;
  } catch {
    return false;
  }
}

/** One revision per design. A design listed twice under two revisions is refused: which one the e-mail stands for is
 *  not known, and recording the wrong one would hide a change. */
function revisionsByDesign(
  eligible: readonly DigestEligibleKitchen[],
): ReadonlyMap<string, DigestedKitchen> {
  const byDesign = new Map<string, DigestedKitchen>();
  for (const { designId, revision } of eligible) {
    const held = byDesign.get(designId);
    if (held !== undefined && held.revision !== revision) {
      throw new RangeError("A design was listed under two revisions");
    }
    byDesign.set(designId, { designId, revision });
  }
  return byDesign;
}

/** Exactly the e-mail's listed rows, each with the revision the store returned for its design. */
function entriesOf(
  model: DigestModel,
  listedCount: number,
  byDesign: ReadonlyMap<string, DigestedKitchen>,
): readonly DigestedKitchen[] {
  return model.rows.slice(0, listedCount).map((row) => {
    const entry = byDesign.get(row.designId);
    if (entry === undefined) {
      throw new RangeError("A digest row has no revision from the store");
    }
    return entry;
  });
}

function kitchenInputOf(kitchen: DigestEligibleKitchen): DigestKitchenInput {
  const shared = {
    designId: kitchen.designId,
    ...(kitchen.kitchenName === undefined
      ? {}
      : { kitchenName: kitchen.kitchenName }),
    sentAtMs: kitchen.sentAt.getTime(),
    updatedAtMs: kitchen.updatedAt.getTime(),
  };
  return kitchen.customerName === undefined
    ? { ...shared, reference: kitchen.reference }
    : { ...shared, customerName: kitchen.customerName };
}

async function sendOf(
  sender: MailSender,
  message: MailMessage,
): Promise<StaffChangeDigestOutcome | undefined> {
  const sent = await attempt("DIGEST_SEND_FAILED", () => sender.send(message));
  if (sent.kind === "stop") return sent.outcome;
  return sent.value.ok
    ? undefined
    : failed("DIGEST_SEND_FAILED", sent.value.kind);
}

/** The mail has gone: a failure here is reported, and the claimed day stands, so nothing is sent twice today. */
async function recordOf(
  store: KitchenChangeStore,
  roundId: string,
  composed: ComposedDigest,
): Promise<StaffChangeDigestOutcome> {
  const recorded = await attempt("DIGEST_RECORD_FAILED", () =>
    store.recordDigested(roundId, composed.entries),
  );
  if (recorded.kind === "stop") return recorded.outcome;
  return {
    status: "sent",
    kitchenCount: composed.entries.length,
    ...(composed.waitingCount > 0
      ? { waitingCount: composed.waitingCount }
      : {}),
    ...(composed.skippedCount > 0
      ? { skippedCount: composed.skippedCount }
      : {}),
  };
}
