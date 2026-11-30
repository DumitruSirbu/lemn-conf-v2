import type {
  StaffAuditEntry,
  TranslationDraftChangedDetail,
  TranslationPublishedDetail,
  TranslationRestoredToDraftDetail,
} from "@lemnaria/configurator-domain";
import {
  prepareStaffAuditRecord,
  type StaffActingSession,
  type TranslationAuditRecord,
} from "@lemnaria/persistence";

// The audit row of each translation write (ADR 0188 R7). Codes, numbers and a catalogue key only: no text has a field to
// be written into, and the domain reads the entry again and refuses a detail outside the closed shape. The actor is not
// named here: the store takes it from the live session in the same statement (security read S9).

export function draftChangedAudit(
  session: StaffActingSession,
  detail: TranslationDraftChangedDetail,
): TranslationAuditRecord {
  return auditRecordOf(session, {
    action: "translation-draft-changed",
    detail,
  });
}

/** `detail.sequenceNumber` is the number the version is expected to take; the store stamps the one it inserted. */
export function publishedAudit(
  session: StaffActingSession,
  detail: TranslationPublishedDetail,
): TranslationAuditRecord {
  return auditRecordOf(session, { action: "translation-published", detail });
}

export function restoredAudit(
  session: StaffActingSession,
  detail: TranslationRestoredToDraftDetail,
): TranslationAuditRecord {
  return auditRecordOf(session, {
    action: "translation-restored-to-draft",
    detail,
  });
}

function auditRecordOf(
  session: StaffActingSession,
  entry: StaffAuditEntry,
): TranslationAuditRecord {
  return prepareStaffAuditRecord({
    sessionTokenHash: session.sessionTokenHash,
    idleLifetimeSeconds: session.idleLifetimeSeconds,
    entry,
    designId: null,
    subjectAccountId: null,
  });
}
