// **What the panel's routes say to the page** (M14 W4; ADR 0188 R1 to R7). Types and closed lists only: client-safe, no
// import of a driver, a framework module or a server marker. The shapes are the read model's answer member by member; a
// column a store later gains reaches no response until it is named here.
import type { AppLocale } from "@/i18n/routing";

import type { GroupId } from "./catalogue-groups";
import type { ReviewReason } from "./text-status";

/** The status filter of the page: „Toate" and the three badges. */
export const TRANSLATION_STATUS_FILTERS = [
  "all",
  "unpublished",
  "review",
  "missing",
] as const;
export type TranslationStatusFilter =
  (typeof TRANSLATION_STATUS_FILTERS)[number];

/** The source filter: the interface's texts, or the Catalog-created rows' (which join in M14 W6). */
export const TRANSLATION_SOURCE_FILTERS = [
  "all",
  "interface",
  "catalog",
] as const;
export type TranslationSourceFilter =
  (typeof TRANSLATION_SOURCE_FILTERS)[number];

/** How many rows one page of the list carries. */
export const PANEL_PAGE_SIZE = 100;

/** What a draft save names as the kind of change; the same words as the audit row's kinds. */
export const DRAFT_SAVE_KINDS = ["set", "reset", "keep", "confirm"] as const;
export type DraftSaveKind = (typeof DRAFT_SAVE_KINDS)[number];

export interface PanelBadgesWire {
  readonly isUnpublished: boolean;
  readonly reviewReasons: readonly ReviewReason[];
  readonly isMissing: boolean;
}

/** Why one language of a key is „De revizuit", and the two texts the block shows side by side. */
export interface PanelReviewWire {
  readonly reasons: readonly ReviewReason[];
  /** A developer changed the file text under the edit: the file text before (the edit's base), the file text now, the edit. */
  readonly file: {
    readonly before: string | null;
    readonly now: string | null;
    readonly mine: string;
  } | null;
  /** The other language changed: its text when this one was last looked at, and its text now. */
  readonly other: {
    readonly language: AppLocale;
    readonly before: string | null;
    readonly now: string | null;
  } | null;
}

export type ByLanguage<Value> = Readonly<Record<AppLocale, Value>>;

/** One catalogue key, both languages, after the draft. */
export interface PanelKeyWire {
  readonly key: string;
  /** How the key's texts are read: a catalogue message is ICU (fields and locked chips); a Catalog row's word is raw. */
  readonly reading: "icu" | "raw";
  /** *E(L)*: what each language shows after the draft; `null` for none (Lipsă). */
  readonly texts: ByLanguage<string | null>;
  /** *F*: the running deploy's text, for the editor's live checks. */
  readonly deployed: ByLanguage<string | null>;
  /** *V(K)* after the draft: the two texts last known to agree, or `null`. */
  readonly reference: ByLanguage<string | null> | null;
  readonly badges: ByLanguage<PanelBadgesWire>;
  readonly review: ByLanguage<PanelReviewWire | null>;
}

/** One row of the list: a text, or an account e-mail (several keys, opened in the side panel). */
export interface PanelRowWire {
  readonly id: string;
  readonly kind: "text" | "mail";
  readonly group: GroupId;
  readonly groupLabel: string;
  readonly where: string;
  readonly badges: PanelBadgesWire;
  readonly keys: readonly PanelKeyWire[];
}

export interface PanelCountsWire {
  readonly all: number;
  readonly unpublished: number;
  readonly review: number;
  readonly missing: number;
}

export interface PanelPageWire {
  readonly draftRevision: string;
  readonly newestSequenceNumber: number;
  /** „Publică (N)". */
  readonly pendingCount: number;
  /** Counted after the group, source and search filters and before the status filter. */
  readonly counts: PanelCountsWire;
  /** Rows matching every filter, of which `rows` is one page. */
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly rows: readonly PanelRowWire[];
}

/** One line of the publish dialog: a text change, or a „Marcat ca revizuit". */
export interface PanelPendingChangeWire {
  readonly kind: "text" | "confirm";
  readonly key: string;
  readonly locale: AppLocale;
  /** The text published now, `null` for none; absent for a confirm. */
  readonly before: string | null;
  /** The text after the draft, `null` for none; absent for a confirm. */
  readonly after: string | null;
  /** The account's e-mail, as the audit page shows it; `null` when the account no longer resolves. */
  readonly who: string | null;
}

export interface PanelPendingWire {
  readonly draftRevision: string;
  readonly newestSequenceNumber: number;
  readonly count: number;
  readonly changes: readonly PanelPendingChangeWire[];
}

export interface PanelVersionWire {
  readonly versionId: string;
  readonly sequenceNumber: number;
  /** ISO 8601, UTC, milliseconds. */
  readonly publishedAt: string;
  /** The publisher's e-mail; version 1's is a catalogue word; `null` when the account no longer resolves. */
  readonly who: string | null;
  readonly changeCount: number;
  readonly isNewest: boolean;
}

export interface PanelVersionsWire {
  readonly draftRevision: string;
  readonly newestSequenceNumber: number;
  readonly pendingCount: number;
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly versions: readonly PanelVersionWire[];
}

/** What a draft save answers: the revision the draft has now. */
export interface DraftSavedWire {
  readonly status: "saved";
  readonly draftRevision: string;
}

/** The refusals a write can answer with a body of its own. Each is one word; none holds a text. */
export type TranslationRefusalStatus =
  | "refused"
  | "changed-meanwhile"
  | "nothing-to-publish"
  | "confirm-required"
  | "version-not-found"
  | "too-large";

export interface PublishedWire {
  readonly status: "published";
  readonly sequenceNumber: number;
  readonly changeCount: number;
}

export interface RestoredWire {
  readonly status: "restored";
  readonly draftRevision: string;
  readonly fromSequenceNumber: number;
}

export interface MailPreviewWire {
  readonly status: "previewed";
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}
