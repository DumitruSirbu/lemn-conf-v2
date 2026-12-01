import { GET as getPanel } from "@/app/api/staff/translations/route";
import { PUT as putDraft } from "@/app/api/staff/translations/draft/route";
import { POST as postPreview } from "@/app/api/staff/translations/preview/route";
import { POST as postPublish } from "@/app/api/staff/translations/publish/route";
import { GET as getVersions } from "@/app/api/staff/translations/versions/route";
import { POST as postRestore } from "@/app/api/staff/translations/versions/[id]/restore/route";
import { rowIdOfKey } from "@/translations/catalogue-groups";
import type {
  PanelPageWire,
  PanelPendingWire,
  PanelVersionsWire,
} from "@/translations/panel-wire";

import { accountRequest, jsonOf } from "./account-world";
import { signedInAs } from "./staff-world";

// The panel's six routes driven as the page drives them, over the account world's sessions and the translation world's
// store. A request carries the same-origin marker and a network address, as a browser's does.

const NETWORK = { "x-forwarded-for": "192.0.2.10" };

export async function signedInAdministrator(
  email = "administrator@example.test",
) {
  return signedInAs({ role: "administrator" }, email);
}

export function readPanel(cookie: string, search = "") {
  return getPanel(
    accountRequest("/api/staff/translations", {
      cookie,
      search,
      headers: NETWORK,
    }),
  );
}

export async function panelOf(
  cookie: string,
  search = "",
): Promise<PanelPageWire> {
  return (await jsonOf(await readPanel(cookie, search))) as PanelPageWire;
}

export async function pendingOf(cookie: string): Promise<PanelPendingWire> {
  return (await jsonOf(
    await readPanel(cookie, "?view=pending"),
  )) as PanelPendingWire;
}

/** The state of a key as the page shows it, which is what a save names as the one it expected. */
export async function expectedOf(cookie: string, key: string) {
  const page = await panelOf(
    cookie,
    `?row=${encodeURIComponent(rowIdOfKey(key))}`,
  );
  const view = page.rows[0]?.keys.find((candidate) => candidate.key === key);
  if (view === undefined) throw new Error(`no row for ${key}`);
  return { ro: view.texts.ro, ru: view.texts.ru, reference: view.reference };
}

export function saveDraft(cookie: string, json: unknown) {
  return putDraft(
    accountRequest("/api/staff/translations/draft", {
      method: "PUT",
      cookie,
      json,
      headers: NETWORK,
    }),
  );
}

/** A save of `key`, with the state the page shows for it unless the test names another. */
export async function saveOf(
  cookie: string,
  change: {
    readonly kind: "set" | "reset" | "keep" | "confirm";
    readonly locale: string;
    readonly key: string;
    readonly text?: string;
    readonly expected?: unknown;
  },
) {
  const { expected, ...rest } = change;
  return saveDraft(cookie, {
    ...rest,
    expected: expected ?? (await expectedOf(cookie, change.key)),
  });
}

export function publish(cookie: string, json: unknown) {
  return postPublish(
    accountRequest("/api/staff/translations/publish", {
      method: "POST",
      cookie,
      json,
      headers: NETWORK,
    }),
  );
}

/** A publish of the draft as the page shows it now. */
export async function publishShown(cookie: string) {
  const { draftRevision, newestSequenceNumber } = await pendingOf(cookie);
  return publish(cookie, {
    expectedDraftRevision: draftRevision,
    expectedNewestSequenceNumber: newestSequenceNumber,
  });
}

export function restore(cookie: string, versionId: string, json: unknown) {
  return postRestore(
    accountRequest(`/api/staff/translations/versions/${versionId}/restore`, {
      method: "POST",
      cookie,
      json,
      headers: NETWORK,
    }),
    { params: Promise.resolve({ id: versionId }) },
  );
}

export async function versionsOf(
  cookie: string,
  search = "",
): Promise<PanelVersionsWire> {
  const answer = await getVersions(
    accountRequest("/api/staff/translations/versions", {
      cookie,
      search,
      headers: NETWORK,
    }),
  );
  return (await jsonOf(answer)) as PanelVersionsWire;
}

/** A restore of `versionId`, naming the draft revision and the newest number the dialog shows now. */
export async function restoreShown(
  cookie: string,
  versionId: string,
  confirmDropped?: number,
) {
  const shown = await versionsOf(cookie);
  return restore(cookie, versionId, {
    expectedDraftRevision: shown.draftRevision,
    expectedNewestSequenceNumber: shown.newestSequenceNumber,
    ...(confirmDropped === undefined ? {} : { confirmDropped }),
  });
}

export function preview(cookie: string, json: unknown) {
  return postPreview(
    accountRequest("/api/staff/translations/preview", {
      method: "POST",
      cookie,
      json,
      headers: NETWORK,
    }),
  );
}
