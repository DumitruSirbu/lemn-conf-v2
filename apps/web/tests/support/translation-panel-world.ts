// What a DOM test of „Traduceri” needs: rows built from the real catalogues (so a chip is a chip the application has, and a
// Russian plural has the forms Russian has), and a stand-in for the panel's routes that answers as W4's handlers do and
// records what the page sent. The page under test is the real one; only the network is replaced.
import { vi } from "vitest";

import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";
import type {
  MailPreviewWire,
  PanelBadgesWire,
  PanelKeyWire,
  PanelPageWire,
  PanelPendingWire,
  PanelRowWire,
  PanelVersionsWire,
} from "@/translations/panel-wire";

export const NO_BADGES: PanelBadgesWire = {
  isUnpublished: false,
  reviewReasons: [],
  isMissing: false,
};

function leafOf(catalogue: unknown, key: string): string {
  let node = catalogue;
  for (const part of key.split(".")) {
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== "string") throw new Error(`${key} is not a leaf`);
  return node;
}

/** A key as the read model would send it with nothing changed: both languages as deployed, no flags. */
export function keyWire(
  key: string,
  overrides: Partial<PanelKeyWire> = {},
): PanelKeyWire {
  const deployed = { ro: leafOf(roMessages, key), ru: leafOf(ruMessages, key) };
  return {
    key,
    reading: "icu",
    texts: { ...deployed },
    deployed,
    reference: null,
    badges: { ro: NO_BADGES, ru: NO_BADGES },
    review: { ro: null, ru: null },
    ...overrides,
  };
}

export function rowWire(
  keys: readonly PanelKeyWire[],
  overrides: Partial<PanelRowWire> = {},
): PanelRowWire {
  const [first] = keys;
  if (first === undefined) throw new Error("a row holds a key");
  const id = overrides.id ?? first.key;
  return {
    id,
    kind: id.startsWith("accountMail.") ? "mail" : "text",
    group: "configurator",
    groupLabel: "Configurator",
    where: "Configurator › Camera",
    badges: NO_BADGES,
    keys,
    ...overrides,
  };
}

export function pageWire(
  rows: readonly PanelRowWire[],
  overrides: Partial<PanelPageWire> = {},
): PanelPageWire {
  return {
    draftRevision: "A1B2C3D4E5F6A7B8",
    newestSequenceNumber: 13,
    pendingCount: 0,
    counts: { all: rows.length, unpublished: 0, review: 0, missing: 0 },
    total: rows.length,
    page: 1,
    pageSize: 100,
    rows,
    ...overrides,
  };
}

export interface SentRequest {
  readonly method: string;
  readonly path: string;
  readonly search: URLSearchParams;
  readonly body: unknown;
}

export interface PanelWorld {
  page: PanelPageWire;
  pending: PanelPendingWire;
  versions: PanelVersionsWire;
  preview: MailPreviewWire;
  /** What each write answers; a test replaces one to make that write fail. */
  answerDraft: (body: unknown) => Response;
  answerPublish: (body: unknown) => Response;
  answerRestore: (body: unknown) => Response;
  readonly sent: SentRequest[];
  /** The writes only, in the order they were sent. */
  writes: () => readonly SentRequest[];
}

const JSON_HEADERS = { "content-type": "application/json" };

export function answerWith(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

/** Replaces `fetch` with the panel's routes over `world`, and returns the world the test then bends. */
export function installPanelWorld(initial: PanelPageWire): PanelWorld {
  const world: PanelWorld = {
    page: initial,
    pending: {
      draftRevision: initial.draftRevision,
      newestSequenceNumber: initial.newestSequenceNumber,
      count: 0,
      changes: [],
    },
    versions: {
      draftRevision: initial.draftRevision,
      newestSequenceNumber: initial.newestSequenceNumber,
      pendingCount: 0,
      total: 0,
      page: 1,
      pageSize: 20,
      versions: [],
    },
    preview: {
      status: "previewed",
      subject: "Subject",
      text: "Text",
      html: "",
    },
    answerDraft: () =>
      answerWith(200, { status: "saved", draftRevision: "R2R2R2R2R2R2R2R2" }),
    answerPublish: () =>
      answerWith(200, {
        status: "published",
        sequenceNumber: 14,
        changeCount: 1,
      }),
    answerRestore: () =>
      answerWith(200, {
        status: "restored",
        draftRevision: "R3R3R3R3R3R3R3R3",
        fromSequenceNumber: 12,
      }),
    sent: [],
    writes: () => world.sent.filter((request) => request.method !== "GET"),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn((input: string | URL | Request, init?: RequestInit) => {
      const address =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const url = new URL(address, "https://lemnaria.test");
      const method = init?.method ?? "GET";
      const body =
        typeof init?.body === "string"
          ? (JSON.parse(init.body) as unknown)
          : undefined;
      world.sent.push({
        method,
        path: url.pathname,
        search: url.searchParams,
        body,
      });
      return Promise.resolve(routeOf(world, method, url, body));
    }),
  );
  return world;
}

function routeOf(
  world: PanelWorld,
  method: string,
  url: URL,
  body: unknown,
): Response {
  const { pathname, searchParams } = url;
  if (method === "GET" && pathname === "/api/staff/translations/versions") {
    return answerWith(200, world.versions);
  }
  if (method === "GET" && pathname === "/api/staff/translations") {
    if (searchParams.get("view") === "pending") {
      return answerWith(200, world.pending);
    }
    const row = searchParams.get("row");
    return answerWith(
      200,
      row === null
        ? world.page
        : { ...world.page, rows: world.page.rows.filter((r) => r.id === row) },
    );
  }
  if (method === "PUT") return world.answerDraft(body);
  if (pathname === "/api/staff/translations/publish") {
    return world.answerPublish(body);
  }
  if (pathname.endsWith("/restore")) return world.answerRestore(body);
  if (pathname === "/api/staff/translations/preview") {
    return answerWith(200, world.preview);
  }
  return answerWith(404, { status: "not-found" });
}
