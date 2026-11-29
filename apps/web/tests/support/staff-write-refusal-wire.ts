export interface RecordedWire {
  readonly status: number;
  readonly body: string;
  readonly retryAfter: string | null;
  readonly cacheControl: string | null;
  readonly contentType: string | null;
  readonly setCookie: string | null;
  readonly auditRows: number;
}

export type RefusalRouteName = "notes" | "status" | "unhide" | "seen";

/**
 * A served write's body carries a fresh id and time, so it is pinned by its status and by the audit rows it leaves; a
 * refusal's body is pinned to the byte, with the planted kitchen's id replaced by `<planted-id>`.
 */
export const WRITTEN_BODY = "<written>";

interface Answer {
  readonly status: number;
  readonly body: string;
  readonly auditRows: number;
}

type AnswerPerRoute = Partial<Record<RefusalRouteName, Answer>>;

const EVERY_ROUTE: readonly RefusalRouteName[] = [
  "notes",
  "status",
  "unhide",
  "seen",
];

const SERVED_STATUS: Readonly<Record<RefusalRouteName, number>> = {
  notes: 201,
  status: 200,
  unhide: 204,
  seen: 200,
};

const CROSS_SITE = '{"status":"cross-site"}';
const UNSUPPORTED_MEDIA_TYPE = '{"status":"unsupported-media-type"}';
const BODY_TOO_LARGE = '{"status":"body-too-large"}';
const UNAUTHENTICATED = '{"status":"unauthenticated"}';
const FORBIDDEN = '{"status":"forbidden"}';
const NO_SUCH_DESIGN = '{"error":"No design found for id \\"<planted-id>\\""}';
const INVALID_REQUEST = '{"status":"invalid-request"}';
const NOT_SENT = '{"status":"not-sent"}';
const CHANGED_MEANWHILE = '{"status":"changed-meanwhile"}';

function refused(status: number, body: string): Answer {
  return { status, body, auditRows: 0 };
}

function written(status: number, auditRows = 1): Answer {
  return { status, body: WRITTEN_BODY, auditRows };
}

function invalidInput(...issues: readonly (readonly [string, string])[]) {
  const listed = issues.map(
    ([field, code]) => `{"field":"${field}","code":"${code}"}`,
  );
  return refused(
    400,
    `{"status":"invalid-input","issues":[${listed.join(",")}]}`,
  );
}

function onRoutes(
  routes: readonly RefusalRouteName[],
  answer: Answer,
): AnswerPerRoute {
  return Object.fromEntries(routes.map((route) => [route, answer]));
}

function onEveryRoute(answer: Answer): AnswerPerRoute {
  return onRoutes(EVERY_ROUTE, answer);
}

function servedOnEveryRoute(): AnswerPerRoute {
  return Object.fromEntries(
    EVERY_ROUTE.map((route) => [route, written(SERVED_STATUS[route])]),
  );
}

/** Unhide ignores any body, so it serves the request the others refuse. */
function refusedByAllButUnhide(answer: Answer): AnswerPerRoute {
  return {
    ...onRoutes(["notes", "status", "seen"], answer),
    unhide: written(SERVED_STATUS.unhide),
  };
}

/** What each route answers to each hostile request, by the request's name. A route not sent a request has no entry. */
const ANSWERS: Readonly<Record<string, AnswerPerRoute>> = {
  "cross-site": onEveryRoute(refused(403, CROSS_SITE)),
  "cross-site and anonymous": onEveryRoute(refused(403, CROSS_SITE)),
  "same-site is not same-origin": onEveryRoute(refused(403, CROSS_SITE)),
  "text/plain": onEveryRoute(refused(415, UNSUPPORTED_MEDIA_TYPE)),
  "no media type": onEveryRoute(refused(415, UNSUPPORTED_MEDIA_TYPE)),
  "json with a charset": servedOnEveryRoute(),
  "oversized body": onEveryRoute(refused(413, BODY_TOO_LARGE)),
  anonymous: onEveryRoute(refused(401, UNAUTHENTICATED)),
  "malformed cookie": onEveryRoute(refused(401, UNAUTHENTICATED)),
  client: onEveryRoute(refused(403, FORBIDDEN)),
  "client with an unconfirmed address": onEveryRoute(refused(403, FORBIDDEN)),
  "operator with an unconfirmed address": onEveryRoute(refused(403, FORBIDDEN)),
  "administrator with an unconfirmed address": onEveryRoute(
    refused(403, FORBIDDEN),
  ),
  "client and a malformed id": onEveryRoute(refused(403, FORBIDDEN)),
  "malformed id": onEveryRoute(refused(404, NO_SUCH_DESIGN)),
  "unknown kitchen": onEveryRoute(refused(404, NO_SUCH_DESIGN)),
  "unsent kitchen": {
    ...servedOnEveryRoute(),
    status: refused(409, NOT_SENT),
  },
  "kitchen deleted by its client": onEveryRoute(refused(404, NO_SUCH_DESIGN)),
  "body that is not JSON": refusedByAllButUnhide(refused(400, INVALID_REQUEST)),
  "body that is an array": refusedByAllButUnhide(refused(400, INVALID_REQUEST)),
  "body that is null": refusedByAllButUnhide(refused(400, INVALID_REQUEST)),
  "an inherited member name": refusedByAllButUnhide(
    refused(400, INVALID_REQUEST),
  ),
  "an extra member": onRoutes(
    ["notes", "status", "seen"],
    refused(400, INVALID_REQUEST),
  ),
  "no members": {
    notes: invalidInput(["text", "REQUIRED"]),
    status: invalidInput(["status", "REQUIRED"], ["from", "REQUIRED"]),
    seen: invalidInput(["displayedRevision", "MISSING_VALUE"]),
  },
  "empty text": { notes: invalidInput(["text", "REQUIRED"]) },
  "blank text": { notes: invalidInput(["text", "FORBIDDEN_CHARACTER"]) },
  "text that is a number": { notes: invalidInput(["text", "NOT_TEXT"]) },
  "text over the note bound": { notes: invalidInput(["text", "TOO_LONG"]) },
  "a status that does not exist": {
    status: invalidInput(["status", "STATUS_NOT_IN_LIST"]),
  },
  "a stale from": { status: refused(409, CHANGED_MEANWHILE) },
  "the same status": { status: written(SERVED_STATUS.status, 0) },
  "both members wrong": {
    status: invalidInput(["status", "NOT_TEXT"], ["from", "NOT_TEXT"]),
  },
  "a revision with a leading zero": {
    seen: invalidInput(["displayedRevision", "NOT_A_REVISION"]),
  },
  "a revision that is a number": {
    seen: invalidInput(["displayedRevision", "MISSING_VALUE"]),
  },
  "a negative revision": {
    seen: invalidInput(["displayedRevision", "NOT_A_REVISION"]),
  },
  "a revision past the widest": {
    seen: invalidInput(["displayedRevision", "NOT_A_REVISION"]),
  },
};

function wireOfAnswer(answer: Answer): RecordedWire {
  return {
    ...answer,
    retryAfter: null,
    cacheControl: "private, no-store",
    contentType: answer.status === 204 ? null : "application/json",
    setCookie: null,
  };
}

/** The recorded answer to a request, by `<route> / <request name>`: status, headers, body and audit rows left. */
export const REFUSAL_WIRE: Readonly<Record<string, RecordedWire>> =
  Object.fromEntries(
    Object.entries(ANSWERS).flatMap(([attack, perRoute]) =>
      Object.entries(perRoute).map(([route, answer]) => [
        `${route} / ${attack}`,
        wireOfAnswer(answer),
      ]),
    ),
  );
