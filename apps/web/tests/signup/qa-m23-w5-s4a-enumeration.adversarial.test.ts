import { SignUpStoreError } from "@lemnaria/persistence";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { judgeAccountEmail } from "@lemnaria/configurator-domain";

import { asciiMailboxOf } from "@/lib/server/mail/plain-mailbox";
import { judgeSignUp } from "@/signup/signup-form-model";

import { drainAfterTasks, forgetAfterTasks } from "../support/after-queue";
import {
  currentPlatformCeilingStore,
  freshPlatformCeilingStore,
} from "../support/platform-ceiling-store";
import { currentSignUpWorld } from "../support/signup-store";
import { HOUR_MS, plantSignUpRow } from "../support/signup-rows";
import {
  forgetMintedTokens,
  forgetSenders,
  mintedTokens,
  scheduling,
  senders,
  sentMails,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  stubSiteverify,
  stubSubmitEnvironment,
  submitPost,
  VALID_FORM,
  wholeOf,
} from "../support/signup-submit-world";
import { availabilityPost } from "../support/signup-surface-world";

vi.mock("next/server", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.nextServerWithRefusableAfter(
    await original<typeof import("next/server")>(),
  );
});
vi.mock("@/lib/server/mail/fake-mail-sender", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.fakeMailSenderModule(
    await original<typeof import("@/lib/server/mail/fake-mail-sender")>(),
  );
});
vi.mock("@/lib/server/account/email-token", async (original) => {
  const mocks = await import("../support/signup-submit-mocks");
  return mocks.emailTokenModule(
    await original<typeof import("@/lib/server/account/email-token")>(),
  );
});

const route = await import("@/app/api/signup/submit/route");
const availability = await import("@/app/api/signup/availability/route");

/**
 * M23 W5-S4a (QA), plan section 5 and SU-3/SU-8: what a caller can learn about an ADDRESS from the answer. Byte-for-byte
 * comparison over spellings and states, the counting of spellings, and, as recorded facts, the one thing that does depend
 * on an address's count: its ceiling, told `429` with the wait (Q-S4a-2, 2026-12-26) whoever holds the address, with the
 * name left free.
 */

const CHECK_INBOX_ANSWER = {
  status: 202,
  headers: [
    ["cache-control", "private, no-store"],
    ["content-type", "application/json"],
  ],
  body: JSON.stringify({ status: "check-inbox" }),
};

beforeEach(() => {
  stubSubmitEnvironment();
  stubSiteverify();
  captureConsole();
  forgetSenders();
  forgetMintedTokens();
  forgetAfterTasks();
  scheduling.isRefused = false;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let sequence = 0;

/** A name, an address block and a request of their own, so that no ceiling a test did not mean to spend is spent. */
function freshRequest(
  email: string,
  overrides: Readonly<Record<string, unknown>> = {},
) {
  sequence += 1;
  const slug = `q${sequence.toString(36).padStart(5, "0")}`;
  const network = `10.${String((sequence >> 8) & 255)}.${String(sequence & 255)}.7`;
  return {
    slug,
    request: submitPost(
      { ...VALID_FORM, subdomain: slug, email, ...overrides },
      { network },
    ),
  };
}

function spendTheAddressCeilingOnce(): void {
  const store = currentPlatformCeilingStore();
  const real = store.recordHits.bind(store);
  let calls = 0;
  vi.spyOn(store, "recordHits").mockImplementation((buckets) => {
    calls += 1;
    return calls === 2
      ? Promise.resolve(buckets.map(() => 1_000_000))
      : real(buckets);
  });
}

function plantOwnerOf(address: string, isConsumed: boolean): void {
  const { database } = currentSignUpWorld();
  const id = `owner${String(sequence)}`.padEnd(21, "x");
  plantSignUpRow(database, id, {
    expiresAtMs: Date.now() + HOUR_MS,
    consumedAtMs: isConsumed ? Date.now() - HOUR_MS : null,
  });
  const row = database.committed().signUps.get(id);
  if (row === undefined) throw new Error("not planted");
  row.email = address;
  row.emailNormalForm = address.toLowerCase();
}

type AddressState = readonly [string, (address: string) => void];

/** The states an address can be in that the answer must not tell apart: the ceiling is not one of them (Q-S4a-2). The
 *  loops over them reset the platform's counter after each, since the address's own count is a state of its own. */
const STATES: readonly AddressState[] = [
  ["unknown", () => undefined],
  [
    "with a pending sign-up",
    (address) => {
      plantOwnerOf(address, false);
    },
  ],
  [
    "with a consumed sign-up",
    (address) => {
      plantOwnerOf(address, true);
    },
  ],
  [
    "whose mail the sender refuses",
    () => senders.scriptedOutcomes.push({ ok: false, kind: "refused" }),
  ],
  [
    "whose hold's reply is lost",
    () =>
      vi
        .spyOn(currentSignUpWorld().store, "holdName")
        .mockRejectedValue(new SignUpStoreError("hold a name")),
  ],
];

const PAST_ITS_CEILING: AddressState = [
  "past its ceiling",
  () => {
    spendTheAddressCeilingOnce();
  },
];

/** Spellings of one mailbox that the form accepts, and what the counted form of each is. */
const ACCEPTED_SPELLINGS = [
  "owner@acme-mobila.example.test",
  "Owner@Acme-Mobila.Example.Test",
  "OWNER@ACME-MOBILA.EXAMPLE.TEST",
  "  owner@acme-mobila.example.test  ",
  "owner+tag@acme-mobila.example.test",
  "o.wner@acme-mobila.example.test",
  "owner@xn--acme-mobila-3fb.example.test",
] as const;

/** Spellings the form refuses as a malformed address: the answer must not depend on who holds them. */
const REFUSED_SPELLINGS = [
  "owner@acme-mobila.example.test.",
  `owner@acme-mobil${String.fromCharCode(0x103)}.example.test`,
  "owner@acme-mobila.example.tеst",
  "ｏwner@acme-mobila.example.test",
  "owner@acme-mobila.example.test\u2028",
  "owner@acme-mobila.example.test\r\nBcc: victim@example.test",
  "owner@@acme-mobila.example.test",
  "İowner@acme-mobila.example.test",
] as const;

describe("every accepted spelling of an address, in every state, is answered with the same bytes", () => {
  it.each(ACCEPTED_SPELLINGS)("%j", async (spelling) => {
    for (const [name, arrange] of STATES) {
      arrange(spelling);
      const { request } = freshRequest(spelling);

      const response = await route.POST(request);
      await drainAfterTasks();

      expect(await wholeOf(response), `${name}: ${spelling}`).toEqual(
        CHECK_INBOX_ANSWER,
      );
      vi.restoreAllMocks();
      freshPlatformCeilingStore();
      senders.scriptedOutcomes.length = 0;
      stubSiteverify();
    }
  });
});

describe("every accepted spelling past the address's ceiling is told 429 with the wait, whoever holds the address", () => {
  it.each(ACCEPTED_SPELLINGS)("%j", async (spelling) => {
    for (const [name, arrange] of STATES) {
      arrange(spelling);
      PAST_ITS_CEILING[1](spelling);
      const { request } = freshRequest(spelling);

      const response = await route.POST(request);
      await drainAfterTasks();

      const whole = await wholeOf(response);
      expect(whole.status, `${name}: ${spelling}`).toBe(429);
      expect(whole.body).toBe(JSON.stringify({ status: "rate-limited" }));
      expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      vi.restoreAllMocks();
      freshPlatformCeilingStore();
      senders.scriptedOutcomes.length = 0;
      stubSiteverify();
    }
  });
});

describe("every refused spelling is refused in the same words whoever holds it, and never says the value", () => {
  it.each(REFUSED_SPELLINGS)("%j", async (spelling) => {
    const answers: string[] = [];
    const bodies: string[] = [];
    for (const [, arrange] of [...STATES, PAST_ITS_CEILING]) {
      arrange(spelling);
      const { request } = freshRequest(spelling);

      const response = await route.POST(request);

      const whole = await wholeOf(response);
      answers.push(JSON.stringify(whole));
      bodies.push(whole.body);
      vi.restoreAllMocks();
      freshPlatformCeilingStore();
      stubSiteverify();
    }

    expect(new Set(answers).size).toBe(1);
    expect(answers[0]).toContain('"status":400');
    const { issues } = JSON.parse(bodies[0] ?? "{}") as {
      issues: { field: string; code: string }[];
    };
    const { field, code } = issues[0] ?? { field: "", code: "" };
    expect(field).toBe("email");
    expect(["MALFORMED", "FORBIDDEN_CHARACTER"]).toContain(code);
    expect(bodies[0]).not.toMatch(/bcc|victim|acme|owner/i);
    expect(mintedTokens).toEqual([]);
  });
});

describe("what counts as one address for the ceiling of three (facts of the spelling rules)", () => {
  async function postsAccepted(email: string, times: number): Promise<number> {
    let mailed = 0;
    for (let attempt = 0; attempt < times; attempt += 1) {
      const { request } = freshRequest(email);
      const response = await route.POST(request);
      expect(response.status).toBe(202);
      await drainAfterTasks();
    }
    mailed = sentMails().length;
    return mailed;
  }

  it("counts case and surrounding spaces as the same address: the fourth submit sends nothing more", async () => {
    const spellings = [
      "a@x.md",
      "A@x.md",
      " a@X.MD ",
      "A@X.md",
      "a@x.md",
    ] as const;
    for (const spelling of spellings) {
      const { request } = freshRequest(spelling);
      await route.POST(request);
      await drainAfterTasks();
    }

    expect(sentMails()).toHaveLength(3);
  });

  it("counts a plus-tag as another address (recorded, plan: nothing stripped): the ceiling is the network's alone", async () => {
    const mailed = await postsAccepted("a@x.md", 3);
    expect(mailed).toBe(3);

    for (const tag of ["a+1@x.md", "a+2@x.md"]) {
      const { request } = freshRequest(tag);
      const response = await route.POST(request);
      await drainAfterTasks();
      expect(response.status).toBe(202);
    }

    expect(sentMails()).toHaveLength(5);
  });

  it("gives a lookalike or punycode-folded spelling no second bucket for a mailbox that reads as the same: the form refuses the Unicode ones", () => {
    for (const lookalike of [
      "a@bücher.example",
      "a@BÜCHER.example",
      "ａ@x.md",
      "a@ｘ.md",
    ]) {
      expect(judgeAccountEmail(lookalike).ok).toBe(false);
    }
  });
});

describe("an address the form accepts is never answered 503 by the ceiling, over generated addresses", () => {
  const LOCAL_CHARACTERS = Array.from("abcxyzABCXYZ0189._+-'!#$%&*/=?^`{|}~");
  const DOMAIN_CHARACTERS = Array.from("abcxyzABCXYZ019-._");
  const address = fc
    .tuple(
      fc.string({
        unit: fc.constantFrom(...LOCAL_CHARACTERS),
        minLength: 1,
        maxLength: 20,
      }),
      fc.string({
        unit: fc.constantFrom(...DOMAIN_CHARACTERS),
        minLength: 1,
        maxLength: 20,
      }),
      fc.constantFrom("md", "com", "TEST", "example", "c0m"),
    )
    .map(([local, domain, top]) => `${local}@${domain}.${top}`);

  it("whatever the form accepts and the mail can be written to, the route answers 202 and mails exactly that mailbox", async () => {
    await fc.assert(
      fc.asyncProperty(address, async (email) => {
        // Every accepted address counts against the platform's one daily share, which the runs would otherwise use up.
        freshPlatformCeilingStore();

        const judged = judgeSignUp({
          companyName: "Acme",
          subdomain: "abcde",
          email,
          languages: ["ro"],
          defaultLanguage: "ro",
        });
        const mailbox =
          judged.kind === "accepted"
            ? asciiMailboxOf(judged.signUp.email)
            : undefined;
        const mintedBefore = mintedTokens.length;
        forgetAfterTasks();

        const { request } = freshRequest(email, {
          languages: ["ro"],
          defaultLanguage: "ro",
        });
        const response = await route.POST(request);
        await drainAfterTasks();

        if (mailbox === undefined) {
          expect(response.status).toBe(400);
          expect(mintedTokens.length).toBe(mintedBefore);
          return;
        }
        expect(response.status, email).toBe(202);
        expect(mintedTokens.length).toBe(mintedBefore + 1);
        const mails = sentMails();
        const recipient = mails[mails.length - 1]?.addressing.recipient;
        expect(recipient).toEqual({ kind: "address", address: mailbox });
      }),
      { numRuns: 150 },
    );
  });
});

describe("what an address's state does change, recorded as facts and not as a ruling", () => {
  it("a past-ceiling address is told 429 and leaves the name free, so the same name asked again reads available", async () => {
    spendTheAddressCeilingOnce();
    const { slug, request } = freshRequest("victim@acme-mobila.example.test");

    const spent = await route.POST(request);
    vi.restoreAllMocks();
    stubSiteverify();
    const afterwards = await availability.POST(
      availabilityPost(slug, {
        headers: { "x-forwarded-for": "10.250.250.1" },
      }),
    );

    expect(spent.status).toBe(429);
    expect(await afterwards.json()).toEqual({ status: "available" });
  });

  it("an address under its ceiling holds the name, so the same name asked again reads taken", async () => {
    const { slug, request } = freshRequest("victim@acme-mobila.example.test");

    const held = await route.POST(request);
    const afterwards = await availability.POST(
      availabilityPost(slug, {
        headers: { "x-forwarded-for": "10.250.250.2" },
      }),
    );

    expect(held.status).toBe(202);
    expect(await afterwards.json()).toEqual({ status: "taken" });
  });

  it("the same name submitted twice for one address answers 202 then 409 under the ceiling, and 429 then 429 past it", async () => {
    const underCeiling = freshRequest("v1@acme-mobila.example.test");
    const first = await route.POST(underCeiling.request);
    const again = await route.POST(
      submitPost(
        {
          ...VALID_FORM,
          subdomain: underCeiling.slug,
          email: "v1@acme-mobila.example.test",
        },
        { network: "10.251.0.1" },
      ),
    );
    const pastCeiling = freshRequest("v2@acme-mobila.example.test");
    const store = currentPlatformCeilingStore();
    const real = store.recordHits.bind(store);
    let calls = 0;
    vi.spyOn(store, "recordHits").mockImplementation((buckets) => {
      calls += 1;
      return calls % 2 === 0
        ? Promise.resolve(buckets.map(() => 1_000_000))
        : real(buckets);
    });
    const spentFirst = await route.POST(pastCeiling.request);
    const spentAgain = await route.POST(
      submitPost(
        {
          ...VALID_FORM,
          subdomain: pastCeiling.slug,
          email: "v2@acme-mobila.example.test",
        },
        { network: "10.251.0.2" },
      ),
    );

    expect([first.status, again.status]).toEqual([202, 409]);
    expect([spentFirst.status, spentAgain.status]).toEqual([429, 429]);
  });

  it("in an outage of the mail (no sender) an under-ceiling address and a past-ceiling one are both answered 503: the mail is made before the ceilings count (A10), so the outage tells nothing of the address", async () => {
    vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", undefined);
    const under = await route.POST(
      freshRequest("u@acme-mobila.example.test").request,
    );
    spendTheAddressCeilingOnce();
    const past = await route.POST(
      freshRequest("p@acme-mobila.example.test").request,
    );

    expect([under.status, past.status]).toEqual([503, 503]);
  });

  it("three submits for one address, from anyone, leave its owner's own sign-up answered 429 with nothing held and nothing sent that day", async () => {
    const victim = "owner@acme-mobila.example.test";
    for (let probe = 0; probe < 3; probe += 1) {
      await route.POST(freshRequest(victim).request);
    }
    await drainAfterTasks();
    const sentBefore = sentMails().length;
    const heldBefore = currentSignUpWorld().database.committed().signUps.size;

    const theirOwn = freshRequest(victim);
    const answered = await route.POST(theirOwn.request);
    await drainAfterTasks();

    expect(answered.status).toBe(429);
    expect(sentMails().length).toBe(sentBefore);
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(
      heldBefore,
    );
  });
});
