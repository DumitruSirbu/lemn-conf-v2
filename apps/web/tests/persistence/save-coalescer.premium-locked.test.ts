// M21 W5 S10: a save answered 422 PREMIUM_CABINET_LOCKED leaves the design in `premium-locked`, a terminal status of its own
// beside `stopped`, through the real repository and the real coalescer. Nothing further is sent for that identity, the
// revision does not move, and every other refusal keeps the status it had.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PREMIUM_CABINET_LOCKED_CODE } from "../../src/persistence/design-request-errors";
import { FetchConfigurationRepository } from "../../src/persistence/fetch-configuration-repository";
import {
  createSaveCoalescer,
  type SaveCoalescer,
  type SaveStatus,
} from "../../src/persistence/save-coalescer";

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const EDITS_AFTER_THE_REFUSAL = 6;

interface Sent {
  readonly method: string;
  readonly url: string;
}

let sent: Sent[];
let script: (() => Response)[];
let statuses: SaveStatus[];
let designId: string | null;
let revision: string | null;
let generation: number;
let coalescer: SaveCoalescer;

function json(status: number, body: unknown): () => Response {
  return () => new Response(JSON.stringify(body), { status });
}

function edit(label: string): Design {
  return { ...KITCHEN_L_DESIGN, presetId: `edit-${label}` };
}

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  script = [];
  statuses = [];
  designId = "design-1";
  revision = "2";
  generation = 1;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    sent.push({ method: init.method ?? "GET", url });
    const next = script.shift();
    if (next === undefined) throw new Error("unscripted request");
    return Promise.resolve(next());
  });
  coalescer = createSaveCoalescer({
    repository: new FetchConfigurationRepository(),
    getDesignId: () => designId,
    getGeneration: () => generation,
    getRevision: () => revision,
    readCurrentRevision: () => Promise.resolve(revision ?? "1"),
    onSaved: (saved) => {
      designId = saved.id;
      revision = saved.revision;
    },
    onSaveStatusChange: (status) => {
      statuses.push(status);
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function keepEditingFor(duration: number): Promise<void> {
  for (let edits = 0; edits < EDITS_AFTER_THE_REFUSAL; edits += 1) {
    coalescer.scheduleSave(edit(String(edits)));
    await vi.advanceTimersByTimeAsync(duration / EDITS_AFTER_THE_REFUSAL);
  }
}

async function refuseOneSaveWith(response: () => Response): Promise<void> {
  script.push(response);
  coalescer.scheduleSave(edit("refused"));
  await vi.advanceTimersByTimeAsync(1);
}

function methods(): string[] {
  return sent.map(({ method }) => method);
}

describe("a save answered 422 PREMIUM_CABINET_LOCKED", () => {
  const PREMIUM_REFUSAL = json(422, { code: PREMIUM_CABINET_LOCKED_CODE });

  it("sets premium-locked, and neither stopped nor unauthorized nor error", async () => {
    await refuseOneSaveWith(PREMIUM_REFUSAL);

    expect(statuses.at(-1)).toBe("premium-locked");
    expect(statuses).not.toContain("stopped");
    expect(statuses).not.toContain("unauthorized");
    expect(statuses).not.toContain("error");
  });

  it("sends nothing further for that design, however long the customer keeps editing", async () => {
    await refuseOneSaveWith(PREMIUM_REFUSAL);
    sent.length = 0;

    await keepEditingFor(FIFTEEN_MINUTES_MS);

    expect(methods()).toEqual([]);
    expect(statuses.at(-1)).toBe("premium-locked");
  });

  it("does not advance the revision it was refused at", async () => {
    await refuseOneSaveWith(PREMIUM_REFUSAL);

    expect(revision).toBe("2");
    expect(designId).toBe("design-1");
  });

  it("stays terminal for that design when the customer returns to it, and does not for another design", async () => {
    await refuseOneSaveWith(PREMIUM_REFUSAL);
    sent.length = 0;

    designId = "design-2";
    generation = 2;
    script.push(json(200, { id: "design-2", revision: "3" }));
    coalescer.scheduleSave(edit("elsewhere"));
    await vi.advanceTimersByTimeAsync(1);
    expect(methods()).toEqual(["PUT"]);

    sent.length = 0;
    designId = "design-1";
    generation = 3;
    coalescer.scheduleSave(edit("back"));
    await vi.advanceTimersByTimeAsync(FIFTEEN_MINUTES_MS);

    expect(methods()).toEqual([]);
  });
});

describe("every other refusal keeps the status it had", () => {
  it.each([
    ["422 with another code", json(422, { code: "SOMETHING_ELSE" }), "stopped"],
    ["422 with no body", () => new Response("", { status: 422 }), "stopped"],
    ["422 with no code", json(422, { error: "Unprocessable" }), "stopped"],
    ["400", json(400, { error: "Bad" }), "stopped"],
    ["403", json(403, { code: PREMIUM_CABINET_LOCKED_CODE }), "unauthorized"],
    ["409", json(409, { code: PREMIUM_CABINET_LOCKED_CODE }), "conflict"],
  ] as const)("is %s, as it was", async (_label, response, expected) => {
    await refuseOneSaveWith(response);

    expect(statuses.at(-1)).toBe(expected);
  });

  it("repeats a 500 on the backoff, as it did, and is never premium-locked", async () => {
    script.push(json(500, { code: PREMIUM_CABINET_LOCKED_CODE }));
    script.push(json(200, { id: "design-1", revision: "3" }));
    coalescer.scheduleSave(edit("flaky"));
    await vi.advanceTimersByTimeAsync(10_000);

    expect(statuses).not.toContain("premium-locked");
    expect(methods()).toEqual(["PUT", "PUT"]);
  });
});
