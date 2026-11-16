import {
  classifySignedInAnswer,
  rateLimitNoticeOf,
  type AccountAnswer,
} from "@/account/account-answer";
import type { AccountRateLimitNotice } from "@/i18n/content";

import { readJsonOrNothing } from "@/account/send-account-request";

import { ownValueOf } from "./staff-kitchens-wire-reading";
import {
  ORDER_CHANGED_STATUS,
  PRESET_NOT_FOUND_STATUS,
  STAFF_PRESET_LIST_PATH,
  type StaffPresetMoveRequestWire,
  type StaffPresetVisibilityRequestWire,
} from "./staff-preset-wire";

// The two writes of the staff presets screen, as the browser sends them and as the answer is told: one `POST` with a JSON
// body, no more. Nothing here keeps state, and a request that got no answer is a failure like any other, never a throw.

const JSON_MEDIA_TYPE = "application/json";
/** A `POST` under `no-referrer` could carry an `Origin` of `null`, which the cross-site guard refuses: the real origin
 *  stays on a same-origin request. */
const SAME_ORIGIN_REFERRER_POLICY: ReferrerPolicy = "same-origin";
const CONFLICT_STATUS = 409;
const NOT_FOUND_STATUS = 404;

/** What a write came to, in the classes the screen tells apart. A refused id, body or route is `failed` too. */
export type PresetWriteOutcome =
  /** `200`. The body is the route's; the caller reads it and trusts nothing of it. */
  | { readonly kind: "succeeded"; readonly body: unknown }
  /** `409` of a move: the live order is no longer the one the request carried. Nothing was written. */
  | { readonly kind: "order-changed" }
  /** `404`: the preset is no longer a live one, or was never one. Nothing was written. */
  | { readonly kind: "not-found" }
  | { readonly kind: "unauthenticated" }
  | { readonly kind: "forbidden" }
  | {
      readonly kind: "rate-limited";
      readonly notice: AccountRateLimitNotice;
    }
  | { readonly kind: "failed" };

export function sendPresetVisibility(
  presetId: string,
  request: StaffPresetVisibilityRequestWire,
): Promise<PresetWriteOutcome> {
  return sendPresetWrite(`${presetPath(presetId)}/visibility`, request);
}

export function sendPresetMove(
  presetId: string,
  request: StaffPresetMoveRequestWire,
): Promise<PresetWriteOutcome> {
  return sendPresetWrite(`${presetPath(presetId)}/position`, request);
}

function presetPath(presetId: string): string {
  return `${STAFF_PRESET_LIST_PATH}/${presetId}`;
}

async function sendPresetWrite(
  path: string,
  body: object,
): Promise<PresetWriteOutcome> {
  const answer = await answerTo(path, body);
  return answer === undefined ? { kind: "failed" } : outcomeOf(answer);
}

async function answerTo(
  path: string,
  body: object,
): Promise<AccountAnswer | undefined> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": JSON_MEDIA_TYPE },
      body: JSON.stringify(body),
      referrerPolicy: SAME_ORIGIN_REFERRER_POLICY,
    });
    return {
      status: response.status,
      retryAfter: response.headers.get("retry-after"),
      body: await readJsonOrNothing(response),
    };
  } catch {
    return undefined;
  }
}

function outcomeOf(answer: AccountAnswer): PresetWriteOutcome {
  if (isOrderChanged(answer)) return { kind: "order-changed" };
  if (isPresetGone(answer)) return { kind: "not-found" };
  // The classifier's data flow reads a `200` as the answer's own and knows the session, limit and outage classes; the
  // `409` word of a move and the `404` of a preset are the answers it cannot, and are read above.
  const outcome = classifySignedInAnswer("kitchens", answer);
  switch (outcome.kind) {
    case "received":
      return { kind: "succeeded", body: outcome.body };
    case "unauthenticated":
    case "forbidden":
      return { kind: outcome.kind };
    case "rate-limited":
      return {
        kind: "rate-limited",
        notice: rateLimitNoticeOf(outcome.wait, Date.now()),
      };
    default:
      return { kind: "failed" };
  }
}

function isOrderChanged(answer: AccountAnswer): boolean {
  return (
    answer.status === CONFLICT_STATUS &&
    ownValueOf(answer.body, "status") === ORDER_CHANGED_STATUS
  );
}

function isPresetGone(answer: AccountAnswer): boolean {
  return (
    answer.status === NOT_FOUND_STATUS &&
    ownValueOf(answer.body, "status") === PRESET_NOT_FOUND_STATUS
  );
}
