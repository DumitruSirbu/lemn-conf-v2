// M21 W4, QA. The browser's side of the new refusals, through the real repository AND the real save coalescer, so what is
// counted is requests actually sent, not the class of an error. A refused mint is dropped and the next edit mints again
// (`fetch-configuration-repository.ts`, `mintOnce`); the coalescer is what decides whether that next edit is ever made.
//
// `daily-allowance-code.adversarial.test.ts` fixes how one answer reads. This file fixes what a customer who keeps
// editing sends afterwards: at figure 1 every extra POST is one more request in ADR 0147's per-network bucket, and a retry
// of a refusal that cannot change is a storm.
import { KITCHEN_L_DESIGN, type Design } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DAILY_ALLOWANCE_REACHED_CODE,
  MintLimitReachedError,
} from "../../src/persistence/design-request-errors";
import { createDesignCreationAttempt } from "../../src/room/create-design";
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
  readonly revision: string | null;
}

let sent: Sent[];
let script: (() => Response)[];
let statuses: SaveStatus[];
let designId: string | null;
let revision: string | null;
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
  designId = null;
  revision = null;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    sent.push({
      method: init.method ?? "GET",
      url,
      revision: headers.get("x-expected-revision"),
    });
    const next = script.shift();
    if (next === undefined) throw new Error("unscripted request");
    return Promise.resolve(next());
  });
  coalescer = createSaveCoalescer({
    repository: new FetchConfigurationRepository(),
    getDesignId: () => designId,
    getGeneration: () => 1,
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

function methods(): string[] {
  return sent.map(({ method }) => method);
}

describe("a mint the server refuses for good", () => {
  it.each([
    ["401 SIGN_IN_REQUIRED", 401, { code: "SIGN_IN_REQUIRED" }],
    [
      "403 VERIFIED_CLIENT_ACCOUNT_REQUIRED",
      403,
      { code: "VERIFIED_CLIENT_ACCOUNT_REQUIRED" },
    ],
    [
      "429 DAILY_ALLOWANCE_REACHED",
      429,
      { code: DAILY_ALLOWANCE_REACHED_CODE },
    ],
  ])(
    "is sent once for %s, and a customer who keeps editing for fifteen minutes sends nothing more",
    async (_label, status, body) => {
      script.push(json(status, body));

      coalescer.scheduleSave(edit("first"));
      await vi.advanceTimersByTimeAsync(1);
      await keepEditingFor(FIFTEEN_MINUTES_MS);

      expect(methods()).toEqual(["POST"]);
      expect(statuses).toContain("stopped");
      expect(statuses).not.toContain("error");
    },
  );

  it("reads a 401 or 403 without the code the same way: the status alone ends it", async () => {
    script.push(json(401, { error: "Sign in" }));

    coalescer.scheduleSave(edit("first"));
    await vi.advanceTimersByTimeAsync(1);
    await keepEditingFor(FIFTEEN_MINUTES_MS);

    expect(methods()).toEqual(["POST"]);
  });
});

describe("Step 1's hand-off, which is how a customer makes the first mint", () => {
  const TAPS_AFTER_THE_REFUSAL = 4;

  it.each([
    ["401", 401, { code: "SIGN_IN_REQUIRED" }],
    ["403", 403, { code: "VERIFIED_CLIENT_ACCOUNT_REQUIRED" }],
    [
      "429 DAILY_ALLOWANCE_REACHED",
      429,
      { code: DAILY_ALLOWANCE_REACHED_CODE },
    ],
  ])(
    "sends one POST for a refusal of %s, nothing while the customer waits, and one more for each deliberate tap and no more",
    async (_label, status, body) => {
      const attempt = createDesignCreationAttempt({
        design: edit("handoff"),
        navigateToDesign: () => undefined,
        repository: new FetchConfigurationRepository(),
      });
      script.push(json(status, body));

      await expect(attempt.run()).rejects.toBeInstanceOf(Error);
      await vi.advanceTimersByTimeAsync(FIFTEEN_MINUTES_MS);
      expect(methods()).toEqual(["POST"]);

      for (let tap = 0; tap < TAPS_AFTER_THE_REFUSAL; tap += 1) {
        script.push(json(status, body));
        await expect(attempt.run()).rejects.toBeInstanceOf(Error);
      }
      await vi.advanceTimersByTimeAsync(FIFTEEN_MINUTES_MS);

      expect(methods()).toEqual(
        Array.from({ length: 1 + TAPS_AFTER_THE_REFUSAL }, () => "POST"),
      );
    },
  );

  it("tells the daily allowance's refusal apart from the others by its class, which is what turns the screen to the limit's notice", async () => {
    const attempt = createDesignCreationAttempt({
      design: edit("handoff"),
      navigateToDesign: () => undefined,
      repository: new FetchConfigurationRepository(),
    });
    script.push(json(429, { code: DAILY_ALLOWANCE_REACHED_CODE }));
    script.push(json(401, { code: "SIGN_IN_REQUIRED" }));

    const limited = await attempt.run().catch((error: unknown) => error);
    const unauthenticated = await attempt
      .run()
      .catch((error: unknown) => error);

    expect(limited).toBeInstanceOf(MintLimitReachedError);
    expect(unauthenticated).not.toBeInstanceOf(MintLimitReachedError);
  });
});

describe("a mint that is only throttled or unavailable", () => {
  it.each([
    ["a 429 with an unknown code", 429, { code: "SOMETHING_ELSE" }],
    [
      "a 429 whose code is the allowance's in lower case",
      429,
      { code: "daily_allowance_reached" },
    ],
    [
      "a 503 carrying the allowance's code",
      503,
      { code: DAILY_ALLOWANCE_REACHED_CODE },
    ],
  ])(
    "is repeated after %s, with a growing wait, until it lands",
    async (_label, status, body) => {
      script.push(
        json(status, body),
        json(status, body),
        () =>
          new Response(JSON.stringify({ id: "design-1", revision: "1" }), {
            status: 201,
          }),
      );
      script.push(
        () => new Response(JSON.stringify({ id: "design-1", revision: "2" })),
      );

      coalescer.scheduleSave(edit("first"));
      await vi.advanceTimersByTimeAsync(30_000);

      expect(methods().slice(0, 3)).toEqual(["POST", "POST", "POST"]);
      expect(designId).toBe("design-1");
    },
  );

  it("sends no second POST while a refused mint's retry is waiting, however many edits come in", async () => {
    script.push(json(503, { error: "unavailable" }));

    coalescer.scheduleSave(edit("first"));
    await vi.advanceTimersByTimeAsync(1);
    for (let edits = 0; edits < 10; edits += 1) {
      coalescer.scheduleSave(edit(String(edits)));
    }
    await vi.advanceTimersByTimeAsync(100);

    expect(methods()).toEqual(["POST"]);
  });

  it("repeats the mint after a 429 whose body will not read, because it cannot be told from a firewall's", async () => {
    const unreadable = new ReadableStream({
      start(controller) {
        controller.error(new Error("socket reset"));
      },
    });
    script.push(() => new Response(unreadable, { status: 429 }));
    script.push(json(429, { code: DAILY_ALLOWANCE_REACHED_CODE }));

    coalescer.scheduleSave(edit("first"));
    await vi.advanceTimersByTimeAsync(60_000);

    expect(methods()).toEqual(["POST", "POST"]);
    expect(statuses).toContain("stopped");
  });
});

describe("a save the server refuses with 422 PREMIUM_CABINET_LOCKED", () => {
  async function mintedDesign(): Promise<void> {
    script.push(json(201, { id: "design-1", revision: "1" }));
    script.push(json(200, { id: "design-1", revision: "2" }));
    coalescer.scheduleSave(edit("minted"));
    await vi.advanceTimersByTimeAsync(1);
    expect(methods()).toEqual(["POST", "PUT"]);
    sent.length = 0;
  }

  it("is sent once and a customer who keeps editing sends no PUT after it", async () => {
    await mintedDesign();
    script.push(json(422, { code: "PREMIUM_CABINET_LOCKED" }));

    coalescer.scheduleSave(edit("premium"));
    await vi.advanceTimersByTimeAsync(1);
    await keepEditingFor(FIFTEEN_MINUTES_MS);

    expect(methods()).toEqual(["PUT"]);
    expect(statuses.at(-1)).toBe("premium-locked");
  });

  it("names the revision the failed save used, and never advances it", async () => {
    await mintedDesign();
    script.push(json(422, { code: "PREMIUM_CABINET_LOCKED" }));

    coalescer.scheduleSave(edit("premium"));
    await vi.advanceTimersByTimeAsync(10_000);

    expect(sent[0]?.revision).toBe("2");
    expect(revision).toBe("2");
  });
});
