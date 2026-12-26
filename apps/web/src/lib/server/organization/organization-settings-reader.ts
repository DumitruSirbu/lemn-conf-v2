import "server-only";

import type {
  OrganizationId,
  OrganizationSettings,
  OrganizationSettingsFailure,
} from "@lemnaria/persistence";

import { localeOfferOf, type LocaleOfferRefusal } from "@/i18n/locale-offer";
import type { LineOrganization } from "@/lib/server/organization/log-organization";
import { writeFirstOrganizationLine } from "@/lib/server/organization/organization-first-line";
import { getOrganizationSettingsStore } from "@/lib/server/organization/organization-settings-instance";

/** A reading younger than this is answered as it is held; as long as the host snapshot's, so a changed list of
 *  languages takes effect within the minute. */
const SETTINGS_LIFETIME_MS = 30_000;

/**
 * What a read waits for the store before the settings count as unreadable, wherever the caller has no deadline of its
 * own. Longer than the proxy's 300 ms, which races the same read and gives up sooner; the read goes on and fills the
 * slot if it answers late.
 */
const SETTINGS_READ_DEADLINE_MS = 1_000;

/**
 * What a mail waits for the store's own answer. A mail that cannot be addressed is not sent, so it waits for a cold
 * database as the host snapshot does (its ask has the same figure), where a page would only wait to show less. The wait
 * is the mail's alone: it joins a read a shorter caller started and does not shorten it.
 */
export const MAIL_SETTINGS_DEADLINE_MS = 5_000;

/**
 * The key the readings are held under, on `globalThis` and not in module scope: the proxy, the pages and the routes
 * load separate copies of this module and see one `globalThis`. Exported for the tests that need an empty slot.
 */
export const ORGANIZATION_SETTINGS_SNAPSHOT_KEY: unique symbol = Symbol.for(
  "lemnaria.organizationSettingsSnapshot",
);

export type SettingsReading =
  | { readonly status: "read"; readonly settings: OrganizationSettings }
  | { readonly status: "unreadable" };

const UNREADABLE: SettingsReading = Object.freeze({ status: "unreadable" });

/**
 * Why settings were not read, for the line that says so: the store's own failure, a row the store holds that this
 * platform cannot serve, or a store that did not answer in time or could not be made or asked.
 */
type UnreadableCause =
  | OrganizationSettingsFailure
  | LocaleOfferRefusal
  | "deadline"
  | "store-unavailable"
  | "slot-unreadable";

const UNREADABLE_EVENT = "organization-settings-unreadable";

/** The organization's id and the cause, and nothing of its host, its name or its notification address. */
interface UnreadableSettingsLine extends LineOrganization {
  readonly event: typeof UNREADABLE_EVENT;
  readonly cause: UnreadableCause;
}

/** Settled plain data only: no promise, no error and no class instance, so any module copy reads it as it is. */
interface HeldSettings {
  readonly settings: OrganizationSettings;
  readonly askedAtMs: number;
}

/** One entry per organization the directory has minted, under the organization's id as text. */
type HeldByOrganization = Readonly<Record<string, HeldSettings>>;

interface HoldsSettings {
  [ORGANIZATION_SETTINGS_SNAPSHOT_KEY]: HeldByOrganization | undefined;
}

/** A wait that is over when `isOver` settles, or never if it is cancelled first. */
interface Deadline {
  readonly isOver: Promise<void>;
  readonly cancel: () => void;
}

function deadlineAfter(waitMs: number): Deadline {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const isOver = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, waitMs);
  });
  return {
    isOver,
    cancel: () => {
      clearTimeout(timer);
    },
  };
}

/** One ask of the store and the deadline a page waits for it, which every page that joins keeps. */
interface ReadUnderWay {
  readonly ask: Promise<HeldSettings>;
  readonly pageDeadline: Deadline;
}

/**
 * The reads under way, so requests that arrive while one is asked share it. A page that joins is answered when the page
 * that started the ask would be; a mail that joins keeps its own, longer, wait for the same ask and starts none. Never
 * holds an answer, and is let go when the page's wait ends, so a store that stopped answering is asked again by the next
 * request. A second ask for one organization can therefore be under way while a mail still waits on the first: the mail
 * is answered by whichever settles first, and by a reading that ask filled (see `readUnderDeadline`).
 */
const readsInFlight = new Map<OrganizationId, ReadUnderWay>();

/** A cause is announced once per organization for the life of the process. */
const announcedCauses = new Set<string>();

/**
 * The settings of one organization, read through its own store and kept for `SETTINGS_LIFETIME_MS`, one entry per
 * organization: an entry is answered only to the organization it was read for. It never rejects and never throws: a
 * shared slot holding what this module did not write makes its first lines throw, and that is one more unreadable
 * reading. A row the platform cannot serve is `unreadable` as a missing row is, and a row naming languages the platform
 * does not serve is read with those dropped. A read that fails is not kept, so the next call asks again; a read that
 * answers after the caller stopped waiting still fills the slot when it is the newest.
 */
export function readOrganizationSettings(
  organization: OrganizationId,
): Promise<SettingsReading> {
  return readFrom(organization, ({ ask, pageDeadline }) =>
    readUnderDeadline(organization, ask, pageDeadline),
  );
}

/**
 * The same read for a mail, which waits `MAIL_SETTINGS_DEADLINE_MS` for the store's own answer. It shares the one ask
 * with every other caller and never makes a second, so a page's shorter wait is not the mail's.
 */
export function readOrganizationSettingsForMail(
  organization: OrganizationId,
): Promise<SettingsReading> {
  return readFrom(organization, ({ ask }) =>
    readUnderDeadline(
      organization,
      ask,
      deadlineAfter(MAIL_SETTINGS_DEADLINE_MS),
    ),
  );
}

function readFrom(
  organization: OrganizationId,
  answerFrom: (underWay: ReadUnderWay) => Promise<SettingsReading>,
): Promise<SettingsReading> {
  try {
    return heldOrAskedFor(organization, answerFrom);
  } catch {
    announceUnreadable(organization, "slot-unreadable");
    return Promise.resolve(UNREADABLE);
  }
}

function heldOrAskedFor(
  organization: OrganizationId,
  answerFrom: (underWay: ReadUnderWay) => Promise<SettingsReading>,
): Promise<SettingsReading> {
  const held = heldFor(organization);
  if (held !== undefined && isFresh(held, Date.now())) {
    return Promise.resolve(readingOf(held));
  }
  return answerFrom(readsInFlight.get(organization) ?? startRead(organization));
}

function startRead(organization: OrganizationId): ReadUnderWay {
  const underWay = {
    ask: askAndHold(organization),
    pageDeadline: deadlineAfter(SETTINGS_READ_DEADLINE_MS),
  };
  readsInFlight.set(organization, underWay);
  const letGo = () => {
    underWay.pageDeadline.cancel();
    if (readsInFlight.get(organization) === underWay) {
      readsInFlight.delete(organization);
    }
  };
  void underWay.pageDeadline.isOver.then(letGo);
  void underWay.ask.then(letGo, letGo);
  return underWay;
}

/**
 * The one place a failure becomes a line (the store's, the platform's and the deadline's, each once per organization and
 * cause) and the one place a caller is answered unreadable. Before it is, a fresh reading held in the slot is used
 * instead: a later ask, started after this caller's own was given up on by the page that began it, may have filled the
 * slot, and a caller must not be told "unreadable" while the answer is held. A caller is therefore answered no later than
 * its own deadline, and with the newest fresh reading when there is one.
 */
function readUnderDeadline(
  organization: OrganizationId,
  ask: Promise<HeldSettings>,
  deadline: Deadline,
): Promise<SettingsReading> {
  return new Promise((resolve) => {
    let isOver = false;
    const finish = (reading: SettingsReading, cause?: UnreadableCause) => {
      if (isOver) return;
      isOver = true;
      deadline.cancel();
      if (cause !== undefined) announceUnreadable(organization, cause);
      resolve(
        cause === undefined
          ? reading
          : (freshReadingOf(organization) ?? reading),
      );
    };
    void deadline.isOver.then(() => {
      finish(UNREADABLE, "deadline");
    });
    void ask.then(
      (held) => {
        finish(readingOf(held));
      },
      (failure: unknown) => {
        finish(UNREADABLE, causeOf(failure));
      },
    );
  });
}

/** What the deadline does not cancel: an answer that comes late still fills the slot, if it is the newest. */
async function askAndHold(organization: OrganizationId): Promise<HeldSettings> {
  const askedAtMs = Date.now();
  const replacing = heldFor(organization);
  const answer = await getOrganizationSettingsStore(organization).read();
  return hold(
    organization,
    { settings: offeredSettingsOf(answer), askedAtMs },
    replacing,
  );
}

class UnreadableSettings extends Error {
  readonly reason: UnreadableCause;

  constructor(reason: UnreadableCause) {
    super(`The organization's settings are unreadable: ${reason}.`);
    this.name = "UnreadableSettings";
    this.reason = reason;
  }
}

/** The row as the platform serves it, as a copy that nothing can edit; a row that is no offer is unreadable. */
function offeredSettingsOf(
  settings: OrganizationSettings,
): OrganizationSettings {
  const answer = localeOfferOf(settings);
  if ("refusal" in answer) throw new UnreadableSettings(answer.refusal);
  return Object.freeze({
    ...settings,
    locales: Object.freeze(answer.offer.locales),
  });
}

/** Never throws: a thrown value may refuse to be read, and the caller that waits for this must still be answered. */
function causeOf(failure: unknown): UnreadableCause {
  try {
    if (failure instanceof UnreadableSettings) return failure.reason;
    return storeFailureOf(failure) ?? "store-unavailable";
  } catch {
    return "store-unavailable";
  }
}

/** Read by name, so the store's error is known whichever copy of the persistence package raised it. */
function storeFailureOf(
  failure: unknown,
): OrganizationSettingsFailure | undefined {
  if (!(failure instanceof Error)) return undefined;
  if (failure.name !== "OrganizationSettingsStoreError") return undefined;
  const { failure: held } = failure as { failure?: unknown };
  return held === "no-row" || held === "unreadable" ? held : undefined;
}

function announceUnreadable(
  organization: OrganizationId,
  cause: UnreadableCause,
): void {
  const line: UnreadableSettingsLine = {
    event: UNREADABLE_EVENT,
    organizationId: organization,
    cause,
  };
  writeFirstOrganizationLine(announcedCauses, cause, line);
}

/** The reading the slot holds for the organization if it is still fresh. A slot that cannot be read holds none. */
function freshReadingOf(
  organization: OrganizationId,
): SettingsReading | undefined {
  try {
    const held = heldFor(organization);
    return held !== undefined && isFresh(held, Date.now())
      ? readingOf(held)
      : undefined;
  } catch {
    return undefined;
  }
}

function readingOf({ settings }: HeldSettings): SettingsReading {
  return { status: "read", settings };
}

function isFresh({ askedAtMs }: HeldSettings, nowMs: number): boolean {
  // An `askedAtMs` in the future is old: a clock stepped back must not freeze a reading.
  return askedAtMs <= nowMs && nowMs - askedAtMs < SETTINGS_LIFETIME_MS;
}

function slotOfReadings(): HeldByOrganization {
  const slot: unknown = (globalThis as unknown as HoldsSettings)[
    ORGANIZATION_SETTINGS_SNAPSHOT_KEY
  ];
  const isSlot =
    typeof slot === "object" && slot !== null && !Array.isArray(slot);
  return isSlot ? (slot as HeldByOrganization) : {};
}

function heldFor(organization: OrganizationId): HeldSettings | undefined {
  const slot = slotOfReadings();
  const key = String(organization);
  if (!Object.hasOwn(slot, key)) return undefined;
  const held: unknown = slot[key];
  return isHeldSettings(held) ? held : undefined;
}

/** Shallow on purpose: a field of an entry that this module does not know is not refused. */
function isHeldSettings(value: unknown): value is HeldSettings {
  if (typeof value !== "object" || value === null) return false;
  const { settings, askedAtMs } = value as {
    readonly settings?: Partial<OrganizationSettings> | null;
    readonly askedAtMs?: unknown;
  };
  return (
    typeof askedAtMs === "number" &&
    Number.isFinite(askedAtMs) &&
    typeof settings === "object" &&
    settings !== null &&
    Array.isArray(settings.locales) &&
    settings.locales.length > 0 &&
    settings.locales.every((locale) => typeof locale === "string") &&
    typeof settings.defaultLocale === "string"
  );
}

/**
 * An answer replaces the entry its ask set out to replace, whatever the clock now says. Against an entry a newer ask
 * filled meanwhile, the later ask wins and a tie keeps the held one. Returns what the slot holds afterwards.
 */
function hold(
  organization: OrganizationId,
  answer: HeldSettings,
  replacing: HeldSettings | undefined,
): HeldSettings {
  const held = heldFor(organization);
  if (
    held !== undefined &&
    held !== replacing &&
    answer.askedAtMs <= held.askedAtMs
  ) {
    return held;
  }
  (globalThis as unknown as HoldsSettings)[ORGANIZATION_SETTINGS_SNAPSHOT_KEY] =
    { ...slotOfReadings(), [String(organization)]: answer };
  return answer;
}
