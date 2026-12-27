import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

import type { KitchenChangeStore, OrganizationId } from "@lemnaria/persistence";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PUBLIC_ORIGIN_VARIABLE } from "@/lib/server/public-origin-variable";

import { directoryOfLemnariaAlone } from "../../../../lib/server/organization/directory-for-tests";
import {
  forbidFetch,
  forbidNetwork,
  releaseFetch,
  releaseNetwork,
} from "../../../../lib/server/mail/mail-test-support";
import { freshAccountWorld } from "../../../../support/account-world";
import { LEMNARIA_ORGANIZATION_ID } from "../../../../support/lemnaria-organization";
import { settingsStoreOfTest } from "../../../../support/organization-settings-world";
import { useOrganizationDirectory } from "../../../../support/request-world";
import {
  freshSeenWorld,
  plantSeenKitchen,
  seenWorldOf,
} from "../../../../support/staff-seen-world";

import { RECORDED_BY_THE_PARENT_COMMIT } from "./qa-m23-w2b-s4-lemnaria-states.recorded";

const { createTransportMock } = vi.hoisted(() => ({
  createTransportMock: vi.fn(),
}));
vi.mock("nodemailer", () => ({ createTransport: createTransportMock }));
vi.mock("@lemnaria/persistence", async (importOriginal) =>
  (
    await import("../../../../support/fake-job-kitchen-change-stores")
  ).withFakeJobKitchenChangeStores(
    await importOriginal<typeof import("@lemnaria/persistence")>(),
    (organization: OrganizationId): KitchenChangeStore =>
      seenWorldOf(organization).port,
    (organization: OrganizationId) => settingsStoreOfTest(organization),
  ),
);

const { GET } = await import("@/app/api/cron/staff-change-digest/route");

/**
 * M23 W2b S4, attack 7: Lemnaria's digest in every state of its environment. Each state below was run against the parent
 * of S4 (its four changed modules, taken from `git show 0226b658~1`, in place of the tree's) and what it did was recorded in
 * `qa-m23-w2b-s4-lemnaria-states.recorded.ts`: the answer, the options the mail library was handed (their text and html
 * as digests), the lines, the rounds claimed. This file runs the same states against the tree and asks for the same.
 * Set `QA_S4_RECORD` to a file name to write the recording instead of comparing, which only the parent's modules should do.
 */
const CRON_SECRET = "cron-secret-for-the-lemnaria-states-4411";
const RUN_INSTANT = new Date("2026-10-20T05:00:00.000Z");
const SENDER = "Orders.Desk@Mail.Example.COM";
const INBOX = "Shop.Inbox@Bücher.Example";
const PASSWORD = "ZxQ8vK3pWmRt5Yn2";
const ORIGIN = "https://lemnaria.example";

type Variables = Readonly<Record<string, string | undefined>>;

interface StateOfTheEnvironment {
  readonly name: string;
  readonly variables: Variables;
  readonly kitchens?: number;
  readonly transport?: "accepts" | "rejects" | "refuses-the-recipient";
  readonly runs?: number;
}

const VALID: Variables = {
  GOOGLE_EMAIL: SENDER,
  GOOGLE_APP_PASSWORD: PASSWORD,
  LEAD_NOTIFICATION_ADDRESS: INBOX,
  [PUBLIC_ORIGIN_VARIABLE]: ORIGIN,
};

function validWith(overrides: Variables): Variables {
  return { ...VALID, ...overrides };
}

const STATES: readonly StateOfTheEnvironment[] = [
  { name: "everything set", variables: VALID },
  {
    name: "no mail account",
    variables: validWith({ GOOGLE_EMAIL: undefined }),
  },
  {
    name: "no app password",
    variables: validWith({ GOOGLE_APP_PASSWORD: undefined }),
  },
  {
    name: "no inbox",
    variables: validWith({ LEAD_NOTIFICATION_ADDRESS: undefined }),
  },
  {
    name: "an app password with a space",
    variables: validWith({ GOOGLE_APP_PASSWORD: "ZxQ8 vK3p WmRt 5Yn2" }),
  },
  {
    name: "an inbox that is no address",
    variables: validWith({ LEAD_NOTIFICATION_ADDRESS: "not-an-address" }),
  },
  {
    name: "an inbox that is a list",
    variables: validWith({
      LEAD_NOTIFICATION_ADDRESS: "a@one.example,b@two.example",
    }),
  },
  {
    name: "no origin",
    variables: validWith({ [PUBLIC_ORIGIN_VARIABLE]: undefined }),
  },
  {
    name: "an origin over http",
    variables: validWith({
      [PUBLIC_ORIGIN_VARIABLE]: "http://lemnaria.example",
    }),
  },
  {
    name: "an origin with a trailing slash",
    variables: validWith({ [PUBLIC_ORIGIN_VARIABLE]: `${ORIGIN}/` }),
  },
  {
    name: "an origin with a path",
    variables: validWith({ [PUBLIC_ORIGIN_VARIABLE]: `${ORIGIN}/shop` }),
  },
  {
    name: "an origin in capitals",
    variables: validWith({
      [PUBLIC_ORIGIN_VARIABLE]: "https://LEMNARIA.example",
    }),
  },
  {
    name: "an origin that is loopback",
    variables: validWith({
      [PUBLIC_ORIGIN_VARIABLE]: "https://localhost:3000",
    }),
  },
  {
    name: "an origin that is the shell's leftover",
    variables: validWith({
      [PUBLIC_ORIGIN_VARIABLE]: "inherited-from-the-shell",
    }),
  },
  {
    name: "neither mail nor origin",
    variables: validWith({
      GOOGLE_EMAIL: undefined,
      [PUBLIC_ORIGIN_VARIABLE]: undefined,
    }),
  },
  {
    name: "the e2e fake, with an origin",
    variables: {
      LEMNARIA_E2E_FAKE_MAIL: "1",
      [PUBLIC_ORIGIN_VARIABLE]: ORIGIN,
    },
  },
  {
    name: "the e2e fake, with a loopback origin",
    variables: {
      LEMNARIA_E2E_FAKE_MAIL: "1",
      [PUBLIC_ORIGIN_VARIABLE]: "http://localhost:3000",
    },
  },
  {
    name: "the e2e fake beside a mail account",
    variables: validWith({ LEMNARIA_E2E_FAKE_MAIL: "1" }),
  },
  { name: "no kitchen", variables: VALID, kitchens: 0 },
  { name: "thirty kitchens", variables: VALID, kitchens: 30 },
  { name: "the library rejects", variables: VALID, transport: "rejects" },
  {
    name: "the library refuses the recipient",
    variables: VALID,
    transport: "refuses-the-recipient",
  },
  { name: "a second run on the same day", variables: VALID, runs: 2 },
];

const LINE_LABEL = "[staff-change-digest]";
const transport = { sendMail: vi.fn(), close: vi.fn() };
let writtenLines: unknown[][];

const ALL_VARIABLES = [
  "GOOGLE_EMAIL",
  "GOOGLE_APP_PASSWORD",
  "LEAD_NOTIFICATION_ADDRESS",
  "LEMNARIA_E2E_FAKE_MAIL",
  PUBLIC_ORIGIN_VARIABLE,
] as const;

beforeEach(() => {
  forbidFetch();
  forbidNetwork();
  freshAccountWorld();
  freshSeenWorld();
  useOrganizationDirectory(directoryOfLemnariaAlone());
  createTransportMock.mockReset();
  transport.sendMail.mockReset();
  createTransportMock.mockReturnValue(transport);
  writtenLines = [];
  vi.spyOn(console, "error").mockImplementation((...line: unknown[]) => {
    writtenLines.push(line);
  });
  vi.stubEnv("CRON_SECRET", CRON_SECRET);
  vi.stubEnv("DIGEST_SECRET", "00".repeat(32));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(RUN_INSTANT);
});

afterEach(() => {
  releaseFetch();
  releaseNetwork();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const sha256 = (text: string): string =>
  createHash("sha256").update(text, "utf8").digest("hex");

function plantKitchens(count: number): void {
  for (let index = 0; index < count; index += 1) {
    plantSeenKitchen({
      designId: `stateKitchen${String(index).padStart(2, "0")}`.padEnd(21, "x"),
      revision: "6",
      customerName: `Ana Popescu ${String(index)}`,
    });
  }
}

interface RecordedOptions {
  readonly keys: readonly string[];
  readonly from: unknown;
  readonly to: unknown;
  readonly subject: string;
  readonly messageId: unknown;
  readonly text: string;
  readonly html: string;
}

interface RecordedState {
  readonly status: number;
  readonly answers: readonly unknown[];
  readonly options: readonly RecordedOptions[];
  readonly lines: readonly unknown[];
  readonly rounds: number;
}

async function runOnce(): Promise<{ status: number; body: unknown }> {
  const answer = await GET(
    new NextRequest("https://deployment.example/api/cron/staff-change-digest", {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    }),
  );
  return { status: answer.status, body: await answer.json() };
}

async function recordOf(state: StateOfTheEnvironment): Promise<RecordedState> {
  for (const name of ALL_VARIABLES) vi.stubEnv(name, state.variables[name]);
  const transportBehaviour = state.transport ?? "accepts";
  transport.sendMail.mockImplementation(() =>
    transportBehaviour === "rejects"
      ? Promise.reject(new Error("the library failed"))
      : Promise.resolve(
          transportBehaviour === "refuses-the-recipient"
            ? { accepted: [], rejected: [INBOX] }
            : { accepted: [INBOX], rejected: [] },
        ),
  );
  plantKitchens(state.kitchens ?? 1);
  const answers: { status: number; body: unknown }[] = [];
  for (let run = 0; run < (state.runs ?? 1); run += 1) {
    answers.push(await runOnce());
  }
  return {
    status: answers[0]?.status ?? 0,
    answers: answers.map(({ status, body }) => ({ status, body })),
    options: (transport.sendMail.mock.calls as [Record<string, unknown>][]).map(
      ([options]) => ({
        keys: Object.keys(options),
        from: options.from,
        to: options.to,
        subject: sha256(String(options.subject)),
        messageId: options.messageId,
        text: sha256(String(options.text)),
        html: sha256(String(options.html)),
      }),
    ),
    lines: writtenLines.map(([label, line]) => [label, line]),
    rounds: seenWorldOf(LEMNARIA_ORGANIZATION_ID).store.heldRounds().length,
  };
}

describe("Lemnaria's digest in every state of its environment", () => {
  it("is recorded", async () => {
    const outFile = process.env.QA_S4_RECORD;
    if (outFile === undefined) return;
    const recorded: Record<string, RecordedState> = {};
    for (const state of STATES) {
      freshSeenWorld();
      writtenLines = [];
      transport.sendMail.mockReset();
      vi.unstubAllEnvs();
      vi.stubEnv("CRON_SECRET", CRON_SECRET);
      vi.stubEnv("DIGEST_SECRET", "00".repeat(32));
      recorded[state.name] = await recordOf(state);
    }
    writeFileSync(outFile, JSON.stringify(recorded, null, 2));
    expect(LINE_LABEL).toBe("[staff-change-digest]");
  });

  it.each(STATES.map((state) => [state.name, state] as const))(
    "does in %s what the parent of S4 did: the same answer, options, lines and rounds",
    async (name, state) => {
      if (process.env.QA_S4_RECORD !== undefined) return;
      const recorded = RECORDED_BY_THE_PARENT_COMMIT[name];
      expect(recorded, `a recording for ${name}`).toBeDefined();

      const now = await recordOf(state);

      expect(JSON.parse(JSON.stringify(now))).toEqual(recorded);
    },
  );
});
