import { fc } from "@fast-check/vitest";
import { REQUEST_STATUSES } from "@lemnaria/configurator-domain";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CLIENT_NETWORK_SOURCE_VARIABLE } from "@/lib/server/rate-limit/network-source";

import {
  captureConsole,
  freshAccountWorld,
  jsonOf,
  limiterLedger,
  type AccountWorld,
} from "../../../support/account-world";
import {
  NOTES_ROUTE,
  STATUS_ROUTE,
  UNHIDE_ROUTE,
  UNKNOWN_ID,
  type WriteRoute,
} from "../../../support/staff-write-routes";
import {
  freshStaffActionsWorld,
  plantActionKitchen,
  signedInStaffNamed,
  type StaffActionsWorld,
} from "../../../support/staff-actions-world";
import { freshStaffWorld, type StaffWorld } from "../../../support/staff-world";

vi.mock("@/lib/server/account/session-store-instance", () =>
  import("../../../support/account-world").then((world) =>
    world.sessionStoreModule(),
  ),
);
vi.mock("@/lib/server/staff/staff-kitchen-actions-store-instance", () =>
  import("../../../support/staff-actions-world").then((world) =>
    world.staffKitchenActionsStoreModule(),
  ),
);

/**
 * Adversarial QA of wave L3-S7, part three: no write is counted, whatever it is answered; and what the writes do when
 * several are made at once.
 */

let world: AccountWorld;
let staffWorld: StaffWorld;
let actions: StaffActionsWorld;
let operatorsSeeded = 0;

beforeEach(() => {
  operatorsSeeded = 0;
  world = freshAccountWorld();
  staffWorld = freshStaffWorld();
  actions = freshStaffActionsWorld();
  captureConsole();
  vi.stubEnv(CLIENT_NETWORK_SOURCE_VARIABLE, "vercel");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function signedInOperator(name = "Operator") {
  operatorsSeeded += 1;
  const email = `operator-${String(operatorsSeeded)}@example.test`;
  const staff = await signedInStaffNamed({ role: "operator" }, email, name);
  return { ...staff, email };
}

describe("which requests are counted", () => {
  it("counts none of them: not a request the store answers with 503, 401, a conflict or an unknown kitchen, nor one that is served", async () => {
    const { session } = await signedInOperator();
    const kitchen = plantActionKitchen();
    const sent = plantActionKitchen({ isSent: false });
    const answerAndCount = async (
      route: WriteRoute,
      id: string,
    ): Promise<[number, string[]]> => {
      limiterLedger.counted.length = 0;
      const answer = await route.ask(id, { cookie: session.cookie });
      return [answer.status, [...limiterLedger.counted]];
    };

    actions.failStore = true;
    const storeFails = await answerAndCount(NOTES_ROUTE, kitchen.id);
    actions.failStore = false;
    const conflict = await answerAndCount(STATUS_ROUTE, sent.id);
    const unknown = await answerAndCount(UNHIDE_ROUTE, UNKNOWN_ID);
    const notHidden = await answerAndCount(UNHIDE_ROUTE, kitchen.id);
    const saved = await answerAndCount(STATUS_ROUTE, kitchen.id);
    const staleAgain = await answerAndCount(STATUS_ROUTE, kitchen.id);

    expect(storeFails).toEqual([503, []]);
    expect(conflict).toEqual([409, []]);
    expect(unknown).toEqual([404, []]);
    expect(notHidden).toEqual([409, []]);
    expect(saved).toEqual([200, []]);
    expect(staleAgain).toEqual([409, []]);
  });

  it("answers 401 and counts nothing for a request whose session ended after the route read it", async () => {
    const { session, account } = await signedInOperator();
    const { id } = plantActionKitchen();
    const realAddNote = actions.store.addNote.bind(actions.store);
    vi.spyOn(actions.store, "addNote").mockImplementation(async (request) => {
      await world.sessions.revokeAllForAccount(account.id);
      return realAddNote(request);
    });

    const answer = await NOTES_ROUTE.ask(id, { cookie: session.cookie });

    expect(answer.status).toBe(401);
    expect(limiterLedger.counted).toEqual([]);
  });
});

describe("writes made at once", () => {
  it("a note sent twice at once is two notes and two audit rows: there is no idempotency to rely on", async () => {
    const { session } = await signedInOperator();
    const { id } = plantActionKitchen();

    const answers = await Promise.all([
      NOTES_ROUTE.ask(id, { cookie: session.cookie, json: { text: "Same" } }),
      NOTES_ROUTE.ask(id, { cookie: session.cookie, json: { text: "Same" } }),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([201, 201]);
    const ids = await Promise.all(
      answers.map(async (answer) => {
        const { note } = (await jsonOf(answer)) as { note: { id: string } };
        return note.id;
      }),
    );
    expect(new Set(ids).size).toBe(2);
    expect(actions.store.heldNotes(id)).toHaveLength(2);
    expect(staffWorld.audit.heldEvents().map(({ action }) => action)).toEqual([
      "note-added",
      "note-added",
    ]);
    expect(limiterLedger.counted).toEqual([]);
  });

  it("an unhide sent three times at once is one 204, two 409 and one audit row", async () => {
    const { session } = await signedInOperator();
    const { id } = plantActionKitchen({ isHidden: true });

    const answers = await Promise.all([
      UNHIDE_ROUTE.ask(id, { cookie: session.cookie }),
      UNHIDE_ROUTE.ask(id, { cookie: session.cookie }),
      UNHIDE_ROUTE.ask(id, { cookie: session.cookie }),
    ]);

    expect(answers.map(({ status }) => status).sort()).toEqual([204, 409, 409]);
    expect(staffWorld.audit.heldEvents().map(({ action }) => action)).toEqual([
      "kitchen-unhidden",
    ]);
    expect(actions.store.heldKitchen(id)?.isHidden).toBe(false);
  });

  it("a note, a status and an unhide at once on one hidden kitchen all succeed and leave three rows and each change", async () => {
    const { session } = await signedInOperator();
    const { id } = plantActionKitchen({ isHidden: true });

    const answers = await Promise.all([
      NOTES_ROUTE.ask(id, { cookie: session.cookie }),
      STATUS_ROUTE.ask(id, { cookie: session.cookie }),
      UNHIDE_ROUTE.ask(id, { cookie: session.cookie }),
    ]);

    expect(answers.map(({ status }) => status)).toEqual([201, 200, 204]);
    expect(staffWorld.audit.heldEvents()).toHaveLength(3);
    expect(actions.store.heldNotes(id)).toHaveLength(1);
    expect(actions.store.heldStatus(id)?.status).toBe("contacted");
    expect(actions.store.heldKitchen(id)?.isHidden).toBe(false);
  });

  it("any mix of status saves made at once leaves rows that chain from new to the status the kitchen holds, whoever sent them", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.tuple(
            fc.constantFrom(...REQUEST_STATUSES),
            fc.integer({ min: 0, max: 1 }),
          ),
          { minLength: 1, maxLength: 6 },
        ),
        async (sends) => {
          const operators = [
            await signedInOperator(),
            await signedInOperator(),
          ];
          const { id } = plantActionKitchen();
          const rowsBefore = staffWorld.audit.heldEvents().length;

          const answers = await Promise.all(
            sends.map(([status, who]) =>
              STATUS_ROUTE.ask(id, {
                cookie: operators[who]?.session.cookie ?? "",
                json: { status, from: "new" },
              }),
            ),
          );

          expect(
            answers.every(({ status }) => status === 200 || status === 409),
          ).toBe(true);
          const rows = staffWorld.audit
            .heldEvents()
            .slice(rowsBefore)
            .filter(({ designId }) => designId === id);
          let previous = "new";
          for (const row of rows) {
            const detail = row.detail as { from: string; to: string };
            expect(detail.from).toBe(previous);
            expect(detail.to).not.toBe(detail.from);
            previous = detail.to;
          }
          const held = actions.store.heldStatus(id);
          expect(held?.status).toBe(rows.length === 0 ? undefined : previous);
          const lastRow = rows[rows.length - 1];
          if (lastRow !== undefined) {
            expect(held?.changedByAccountId).toBe(lastRow.actorAccountId);
          }
          const served = answers.filter(({ status }) => status === 200).length;
          expect(rows.length).toBeLessThanOrEqual(served);
          for (const answer of answers.filter(({ status }) => status === 409)) {
            expect(await jsonOf(answer)).toEqual({
              status: "changed-meanwhile",
            });
          }
        },
      ),
      { numRuns: 25 },
    );
  });

  it("notes sent at once by two operators are each written under the account that sent it", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.integer({ min: 0, max: 1 }), {
          minLength: 1,
          maxLength: 8,
        }),
        async (senders) => {
          const operators = [
            await signedInOperator("Operator Zero"),
            await signedInOperator("Operator One"),
          ];
          const { id } = plantActionKitchen();

          const answers = await Promise.all(
            senders.map((who, index) =>
              NOTES_ROUTE.ask(id, {
                cookie: operators[who]?.session.cookie ?? "",
                json: { text: `note ${String(index)} by ${String(who)}` },
              }),
            ),
          );

          const bodies = (await Promise.all(answers.map(jsonOf))) as {
            note: { text: string; author: { email: string } };
          }[];
          bodies.forEach(({ note }, index) => {
            const who = senders[index] ?? 0;
            expect(note.text).toBe(`note ${String(index)} by ${String(who)}`);
            expect(note.author.email).toBe(operators[who]?.email);
          });
          for (const held of actions.store.heldNotes(id)) {
            const who = Number(held.text.slice(-1));
            expect(held.authorAccountId).toBe(operators[who]?.account.id);
          }
          expect(actions.store.heldNotes(id)).toHaveLength(senders.length);
        },
      ),
      { numRuns: 20 },
    );
  });
});
