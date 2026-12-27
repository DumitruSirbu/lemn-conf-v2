import type {
  DirectoryNames,
  LiveNameDirectory,
} from "../../src/live-name-directory.js";
import type { NeonProvisioningStoreOptions } from "../../src/neon-provisioning-store.js";
import { PROVISIONING_STEP_ORDER } from "../../src/provisioning-batch.js";
import { drawReplyOf } from "./draw-reply.js";
import { WELL_FORMED_UNREACHABLE_VALUE } from "./leaked-connection-markers.js";
import {
  BOOL_OID,
  NO_ROWS,
  TEXT_OID,
  answerWith,
  coldStartReply,
  emptyBodyReply,
  networkFailure,
  refusalReply,
  requestLog,
  rowsReply,
  transactionReply,
} from "./scripted-neon-fetch.js";
import type {
  Responder,
  ScriptedResult,
  SentRequest,
} from "./scripted-neon-fetch.js";

/**
 * A small model of the provisioning role's database, behind the driver's network call: it answers each request by what
 * the request is (a draw, a slug read, a row read, a batch) from a state that a batch changes, so an interleaving of
 * calls, a row that changes between two reads and a directory that answers differently after a commit can be played
 * without scripting one reply per request. A test still asserts the full order of what was sent, because the store
 * swallows every failure of a send and a wrong script would otherwise pass without a word.
 */
export const TENANT_APEX = "tenants.example.test";
export const PLATFORM_SIGN_UP_HOST = `join.${TENANT_APEX}`;
export const SLUG = "acme-qa-store";
export const SIGN_UP_ID = "qaSignUpId000000001";
export const ADDRESS = "visitor.qa@example.test";
export const DISPLAY_NAME = "Acme QA Kitchens";
export const TOKEN_HASH = "cd".repeat(32);
export const CONSUMED_LOCALE = "ru";

export type RowKind = "live" | "consumed" | "expired" | "absent";

export const ROW_KINDS: readonly RowKind[] = [
  "live",
  "consumed",
  "expired",
  "absent",
];

export const INT4_OID = 23;

export const LINK_FIELDS = [
  ["id", TEXT_OID],
  ["slug", TEXT_OID],
  ["display_name", TEXT_OID],
  ["email", TEXT_OID],
  ["default_locale", TEXT_OID],
  ["is_consumed", BOOL_OID],
  ["is_expired", BOOL_OID],
  ["organization_id", TEXT_OID],
] as const;

export type LinkField = (typeof LINK_FIELDS)[number][0];

const ROW_VALUES: Readonly<
  Record<Exclude<RowKind, "absent">, readonly (string | null)[]>
> = {
  live: [SIGN_UP_ID, SLUG, DISPLAY_NAME, ADDRESS, "ro", "f", "f", null],
  consumed: [
    SIGN_UP_ID,
    SLUG,
    DISPLAY_NAME,
    null,
    CONSUMED_LOCALE,
    "t",
    "f",
    "7",
  ],
  expired: [SIGN_UP_ID, SLUG, DISPLAY_NAME, ADDRESS, "ro", "f", "t", null],
};

export function rowReplyOf(kind: RowKind, slug: string = SLUG): ScriptedResult {
  if (kind === "absent") return { fields: LINK_FIELDS, rows: [] };
  const values = [...ROW_VALUES[kind]];
  values[1] = slug;
  return { fields: LINK_FIELDS, rows: [values] };
}

export function slugReplyOf(
  kind: RowKind,
  slug: string = SLUG,
): ScriptedResult {
  return {
    fields: [["slug", TEXT_OID]],
    rows: kind === "absent" ? [] : [[slug]],
  };
}

export type Corruption = "missing" | "null" | "wrong-type" | "extra-row";

/** A row's reply with one field of it made wrong, or its row doubled. */
export function corrupted(
  base: ScriptedResult,
  field: LinkField,
  how: Corruption,
): ScriptedResult {
  if (how === "extra-row") {
    return { ...base, rows: [...base.rows, ...base.rows] };
  }
  const at = LINK_FIELDS.findIndex(([name]) => name === field);
  const withValue = (value: string | null) =>
    base.rows.map((row) => row.map((v, i) => (i === at ? value : v)));
  if (how === "null") return { ...base, rows: withValue(null) };
  if (how === "missing") {
    return {
      fields: base.fields.filter((_, i) => i !== at),
      rows: base.rows.map((row) => row.filter((_, i) => i !== at)),
    };
  }
  return {
    fields: base.fields.map((f, i) => (i === at ? [f[0], INT4_OID] : f)),
    rows: withValue("1"),
  };
}

export type BatchBehaviour =
  | "commit"
  | "commit-lost-empty-reply"
  | "commit-lost-cold-start"
  | "refuse-guard-abort"
  | "refuse-unique-violation"
  | "refuse-check-violation"
  | "refuse-missing-grant"
  | "unreachable"
  | "lost-before-commit-empty-reply"
  | "lost-before-commit-cold-start";

export const BATCH_BEHAVIOURS: readonly BatchBehaviour[] = [
  "commit",
  "commit-lost-empty-reply",
  "commit-lost-cold-start",
  "refuse-guard-abort",
  "refuse-unique-violation",
  "refuse-check-violation",
  "refuse-missing-grant",
  "unreachable",
  "lost-before-commit-empty-reply",
  "lost-before-commit-cold-start",
];

export function commitsOf(behaviour: BatchBehaviour): boolean {
  return behaviour.startsWith("commit");
}

const STATEMENTS_OF_THE_BATCH = PROVISIONING_STEP_ORDER.length + 1;

/** What the world does when a batch arrives while the row is still live: the behaviour of the first one. */
export class LinkWorld {
  row: RowKind;
  readonly slug: string;
  /** What the directory answers now. */
  isHeld = false;
  /** What a batch does, by arrival order; the last entry repeats. */
  behaviours: BatchBehaviour[] = ["commit"];
  /** The row and the directory as a batch that does not commit leaves them (a concurrent commit, a taken name, a prune). */
  afterRefusal: { row: RowKind; isHeld: boolean } | undefined;
  /** Ids the next draws answer, in order; the last repeats. */
  draws: string[] = ["42"];
  readonly batches: SentRequest[] = [];
  /** The batch that committed, if one did: the one whose statements the database kept. */
  committed: SentRequest | undefined;
  /** The name of the constraint a unique violation names, when a test wants one on it. */
  uniqueViolationConstraint: string | undefined;
  readonly asked: DirectoryNames[] = [];
  /** Runs when the directory is asked, before it answers. */
  onDirectoryAsk: (() => void) | undefined;
  /** What the next row reads answer instead of the model's row, once each. */
  rowReplies: ScriptedResult[] = [];
  /** What the next draw answers instead of an id, once. */
  drawReplies: ScriptedResult[] = [];

  constructor(row: RowKind, slug: string = SLUG) {
    this.row = row;
    this.slug = slug;
  }

  /** Installs the model as the answer to the next `copies` requests. */
  install(copies = 60): void {
    answerWith(...Array.from({ length: copies }, () => this.respond()));
  }

  directory(): LiveNameDirectory {
    return {
      holdsSlugOrHost: (names) => {
        requestLog.push({ kind: "directory" });
        this.asked.push(names);
        this.onDirectoryAsk?.();
        return Promise.resolve(this.isHeld);
      },
    };
  }

  private respond(): Responder {
    return (request) => {
      const text = request.statements[0]?.text ?? "";
      if (request.kind === "transaction") return this.onBatch(request);
      if (text.includes("nextval")) return this.onDraw(request);
      if (text.startsWith("select slug from")) {
        return rowsReply(slugReplyOf(this.row, this.slug))(request);
      }
      const injected = this.rowReplies.shift();
      return rowsReply(injected ?? rowReplyOf(this.row, this.slug))(request);
    };
  }

  private onDraw(request: SentRequest): Response | Promise<Response> {
    const injected = this.drawReplies.shift();
    if (injected !== undefined) return rowsReply(injected)(request);
    const id = this.draws.length > 1 ? this.draws.shift() : this.draws[0];
    return rowsReply(drawReplyOf(id ?? "42"))(request);
  }

  private onBatch(request: SentRequest): Response | Promise<Response> {
    this.batches.push(request);
    const behaviour =
      (this.behaviours.length > 1
        ? this.behaviours.shift()
        : this.behaviours[0]) ?? "commit";
    if (this.row !== "live" && commitsOf(behaviour)) {
      return refusalReply({ code: "2201F" })(request);
    }
    if (commitsOf(behaviour)) {
      this.committed = request;
      this.row = "consumed";
      this.isHeld = true;
    } else if (this.afterRefusal !== undefined) {
      this.row = this.afterRefusal.row;
      this.isHeld = this.afterRefusal.isHeld;
    }
    if (
      behaviour === "refuse-unique-violation" &&
      this.uniqueViolationConstraint !== undefined
    ) {
      return refusalReply({
        code: "23505",
        constraint: this.uniqueViolationConstraint,
      })(request);
    }
    return replyOf(behaviour)(request);
  }
}

function replyOf(behaviour: BatchBehaviour): Responder {
  switch (behaviour) {
    case "commit":
      return transactionReply(
        ...Array.from({ length: STATEMENTS_OF_THE_BATCH }, () => NO_ROWS),
      );
    case "commit-lost-empty-reply":
    case "lost-before-commit-empty-reply":
      return emptyBodyReply();
    case "commit-lost-cold-start":
    case "lost-before-commit-cold-start":
      return coldStartReply();
    case "refuse-guard-abort":
      return refusalReply({ code: "2201F" });
    case "refuse-unique-violation":
      return refusalReply({ code: "23505" });
    case "refuse-check-violation":
      return refusalReply({ code: "23514" });
    case "refuse-missing-grant":
      return refusalReply({ code: "42501" });
    case "unreachable":
      return networkFailure();
  }
}

export interface StoreOverrides {
  readonly mintId?: () => string;
  readonly tenantApex?: string;
  readonly platformSignUpHost?: string;
}

/** The options of a store over the model: the store itself is built in the test file, which is where a connection opens. */
export function storeOptionsOver(
  directory: LiveNameDirectory,
  overrides: StoreOverrides = {},
): NeonProvisioningStoreOptions {
  return {
    tenantApex: TENANT_APEX,
    platformSignUpHost: PLATFORM_SIGN_UP_HOST,
    directory,
    connectionUrl: WELL_FORMED_UNREACHABLE_VALUE,
    ...overrides,
  };
}
