import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as unmatched from "@/app/api/[...unmatched]/route";
import * as confirmRoute from "@/app/api/signup/verify/confirm/route";
import * as readRoute from "@/app/api/signup/verify/read/route";
import { currentPrivacyNoticeVersion } from "@/account/privacy-notice-version";
import { checkPassword } from "@/lib/server/account/password-hash";

import {
  CONFIRM_URL,
  FIRST_PASSWORD,
  LINK_COMPANY,
  LINK_EMAIL,
  LINK_SLUG,
  plantLink,
  READ_URL,
  SECOND_PASSWORD,
  storedPasswordHashes,
  stubVerifyEnvironment,
  useFakeProvisioning,
  verifyPost,
} from "../support/signup-verify-world";
import { captureConsole } from "../support/signup-submit-world";
import { currentSignUpWorld } from "../support/signup-store";
import { SIGNUP_HOST, TENANT_APEX } from "../support/signup-surface-world";

/**
 * M23 W5-S5 (plan section 5, row verify; D8, D9; SU-4, SU-5): the two routes over the provisioning fake. The read tells a
 * link's state and provisions nothing; the confirmation makes the organization once, and only for a link that the read
 * found live. The password's hash and the breach corpus are asked only after every cheaper check has let the request on.
 */

const hashing = vi.hoisted(() => ({ calls: 0 }));
const breach = vi.hoisted(() => ({
  calls: 0,
  answer: "not-breached" as "breached" | "not-breached" | "unknown",
}));

vi.mock("@/lib/server/account/password-hash", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/lib/server/account/password-hash")>();
  return {
    ...actual,
    hashPassword: (password: string) => {
      hashing.calls += 1;
      return actual.hashPassword(password);
    },
  };
});
vi.mock("@/lib/server/account/breached-password", () => ({
  isBreachedPassword: () => {
    breach.calls += 1;
    return Promise.resolve(breach.answer);
  },
}));

const TERMS = currentPrivacyNoticeVersion();
const LOGIN_URL = `https://${LINK_SLUG}.${TENANT_APEX}/ro/account/login`;

function confirmBody(token: string, overrides: Record<string, unknown> = {}) {
  return {
    token,
    password: FIRST_PASSWORD,
    hasConsented: true,
    consentVersion: TERMS,
    ...overrides,
  };
}

async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  return (await response.json()) as Record<string, unknown>;
}

beforeEach(() => {
  hashing.calls = 0;
  breach.calls = 0;
  breach.answer = "not-breached";
  stubVerifyEnvironment();
  useFakeProvisioning();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the read", () => {
  it("tells a live link's company, address and host, and provisions nothing", async () => {
    const { token } = plantLink();
    const { database } = currentSignUpWorld();

    const answer = await readRoute.POST(verifyPost(READ_URL, { token }));

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({
      outcome: "ready",
      displayName: LINK_COMPANY,
      email: LINK_EMAIL,
      host: `${LINK_SLUG}.${TENANT_APEX}`,
    });
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
    expect(database.batchesSent()).toBe(0);
    expect(hashing.calls).toBe(0);
    expect(breach.calls).toBe(0);
  });

  it("tells a consumed link by the login address and an expired one as expired", async () => {
    const consumed = plantLink({ slug: "usedslug", isConsumed: true });
    const expired = plantLink({ slug: "oldslug", expiresInMs: -1000 });

    const used = await readRoute.POST(
      verifyPost(READ_URL, { token: consumed.token }),
    );
    const old = await readRoute.POST(
      verifyPost(READ_URL, { token: expired.token }),
    );

    expect(await jsonOf(used)).toEqual({
      outcome: "go-to-login",
      loginUrl: `https://usedslug.${TENANT_APEX}/ro/account/login`,
    });
    expect(await jsonOf(old)).toEqual({ outcome: "link-expired" });
  });

  it("tells a link whose address was taken in the meantime as taken", async () => {
    const { token } = plantLink({ slug: "takenslug" });
    currentSignUpWorld().database.plantOrganization("takenslug", TENANT_APEX);

    const answer = await readRoute.POST(verifyPost(READ_URL, { token }));

    expect(await jsonOf(answer)).toEqual({ outcome: "address-taken" });
  });

  it("answers a token of no shape or no token as an expired link, asking nobody", async () => {
    const readLink = vi.spyOn(useFakeProvisioning(), "readLink");

    const answers = await Promise.all(
      [
        {},
        { token: "short" },
        { token: 12 },
        { token: `${"a".repeat(42)}!` },
      ].map((body) => readRoute.POST(verifyPost(READ_URL, body))),
    );

    for (const answer of answers) {
      expect(answer.status).toBe(200);
      expect(await jsonOf(answer)).toEqual({ outcome: "link-expired" });
    }
    expect(readLink).not.toHaveBeenCalled();
  });
});

describe("the confirmation of a live link", () => {
  it("makes the organization, stores the hash of the password and answers the login address", async () => {
    const { token } = plantLink();
    const { database } = currentSignUpWorld();

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token)),
    );

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({
      outcome: "go-to-login",
      loginUrl: LOGIN_URL,
    });
    const [stored, ...others] = storedPasswordHashes(database);
    expect(others).toEqual([]);
    expect(
      await checkPassword({ password: FIRST_PASSWORD, phc: stored ?? "" }),
    ).toBe("match");
    expect(hashing.calls).toBe(1);
    expect(database.batchesSent()).toBe(1);
  });

  it("answers a replay after success with the same address, and hashes nothing for it", async () => {
    const { token } = plantLink();
    await confirmRoute.POST(verifyPost(CONFIRM_URL, confirmBody(token)));
    hashing.calls = 0;
    breach.calls = 0;

    const replay = await confirmRoute.POST(
      verifyPost(
        CONFIRM_URL,
        confirmBody(token, { password: SECOND_PASSWORD }),
      ),
    );

    expect(await jsonOf(replay)).toEqual({
      outcome: "go-to-login",
      loginUrl: LOGIN_URL,
    });
    expect(hashing.calls).toBe(0);
    expect(breach.calls).toBe(0);
    expect(currentSignUpWorld().database.batchesSent()).toBe(1);
  });

  it("settles two confirmations at once with two passwords: both go to login, and one of the two is stored", async () => {
    const { token } = plantLink();
    const { database } = currentSignUpWorld();

    const [first, second] = await Promise.all([
      confirmRoute.POST(
        verifyPost(
          CONFIRM_URL,
          confirmBody(token, { password: FIRST_PASSWORD }),
        ),
      ),
      confirmRoute.POST(
        verifyPost(
          CONFIRM_URL,
          confirmBody(token, { password: SECOND_PASSWORD }),
          { network: "198.51.100.4" },
        ),
      ),
    ]);

    expect(await jsonOf(first)).toEqual({
      outcome: "go-to-login",
      loginUrl: LOGIN_URL,
    });
    expect(await jsonOf(second)).toEqual({
      outcome: "go-to-login",
      loginUrl: LOGIN_URL,
    });
    const stored = storedPasswordHashes(database);
    expect(stored).toHaveLength(1);
    const matches = await Promise.all(
      [FIRST_PASSWORD, SECOND_PASSWORD].map((password) =>
        checkPassword({ password, phc: stored[0] ?? "" }),
      ),
    );
    expect(matches.filter((match) => match === "match")).toHaveLength(1);
    expect(database.committed().organizations.size).toBe(1);
    expect(hashing.calls).toBe(2);
    expect(database.batchesSent()).toBe(2);
  });

  it("tells a try-again for a link whose batch was refused and nothing was made", async () => {
    const { token } = plantLink();
    currentSignUpWorld().database.failAtStatement(2, "network");

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token)),
    );

    expect(await jsonOf(answer)).toEqual({ outcome: "try-again" });
    expect(currentSignUpWorld().database.committed().organizations.size).toBe(
      0,
    );
  });

  it("answers go-to-login, and never a failure, when the reply of a committed batch is lost", async () => {
    const { token } = plantLink();
    currentSignUpWorld().database.dropNextReply();

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token)),
    );

    expect(answer.status).toBe(200);
    expect(await jsonOf(answer)).toEqual({
      outcome: "go-to-login",
      loginUrl: LOGIN_URL,
    });
  });

  it("tells a link whose address was taken in the meantime as taken, hashing nothing", async () => {
    const { token } = plantLink({ slug: "takenslug" });
    currentSignUpWorld().database.plantOrganization("takenslug", TENANT_APEX);

    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token)),
    );

    expect(await jsonOf(answer)).toEqual({ outcome: "address-taken" });
    expect(hashing.calls).toBe(0);
    expect(breach.calls).toBe(0);
  });
});

describe("what costs no judgement of the password and no hash (SU-4)", () => {
  const STATES: readonly [string, () => string | undefined][] = [
    ["no token", () => undefined],
    ["a token of no shape", () => "not-a-token"],
    ["a token no row holds", () => "A".repeat(43)],
    ["an expired link", () => plantLink({ expiresInMs: -1 }).token],
    ["a consumed link", () => plantLink({ isConsumed: true }).token],
    [
      "a link whose address is taken",
      () => {
        currentSignUpWorld().database.plantOrganization(
          "heldslug",
          TENANT_APEX,
        );
        return plantLink({ slug: "heldslug" }).token;
      },
    ],
  ];

  it.each(STATES)("%s", async (_name, token) => {
    const body = confirmBody(token() ?? "");

    const answer = await confirmRoute.POST(verifyPost(CONFIRM_URL, body));

    expect(answer.status).toBe(200);
    expect(hashing.calls).toBe(0);
    expect(breach.calls).toBe(0);
    expect(currentSignUpWorld().database.batchesSent()).toBe(0);
  });
});

describe("what the confirmation refuses before it hashes, and consumes nothing by", () => {
  async function refusedWith(overrides: Record<string, unknown>) {
    const { token } = plantLink();
    const answer = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token, overrides)),
    );
    return { answer, token };
  }

  it.each([
    ["a password too short", { password: "short" }, "PASSWORD_TOO_SHORT"],
    ["no password", { password: "" }, "PASSWORD_REQUIRED"],
    ["a password that is no text", { password: 42 }, "PASSWORD_NOT_TEXT"],
    ["the link's own address", { password: LINK_EMAIL }, "PASSWORD_IS_EMAIL"],
  ])("%s", async (_name, overrides, code) => {
    const { answer } = await refusedWith(overrides);

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({
      status: "invalid-input",
      issues: [{ field: "password", code }],
    });
    expect(hashing.calls).toBe(0);
    expect(breach.calls).toBe(0);
    expect(currentSignUpWorld().database.batchesSent()).toBe(0);
  });

  it.each([{ hasConsented: false }, { hasConsented: "yes" }, {}])(
    "terms not accepted as %j",
    async (overrides) => {
      const { answer } = await refusedWith({
        ...overrides,
        ...("hasConsented" in overrides ? {} : { hasConsented: undefined }),
      });

      expect(answer.status).toBe(400);
      expect(await jsonOf(answer)).toEqual({
        status: "invalid-input",
        issues: [{ field: "consent", code: "NOT_GIVEN" }],
      });
      expect(hashing.calls).toBe(0);
    },
  );

  it.each([undefined, "", "0.0", `${TERMS}-old`])(
    "a terms version the page did not show (%j)",
    async (consentVersion) => {
      const { answer } = await refusedWith({ consentVersion });

      expect(answer.status).toBe(409);
      expect(await jsonOf(answer)).toEqual({
        status: "terms-changed",
        consentVersion: TERMS,
      });
      expect(hashing.calls).toBe(0);
      expect(breach.calls).toBe(0);
      expect(currentSignUpWorld().database.batchesSent()).toBe(0);
    },
  );

  it("a breached password, which consumes nothing and is not hashed", async () => {
    breach.answer = "breached";

    const { answer, token } = await refusedWith({});

    expect(answer.status).toBe(400);
    expect(await jsonOf(answer)).toEqual({
      status: "invalid-input",
      issues: [{ field: "password", code: "PASSWORD_BREACHED" }],
    });
    expect(hashing.calls).toBe(0);
    const read = await readRoute.POST(verifyPost(READ_URL, { token }));
    expect((await jsonOf(read)).outcome).toBe("ready");
  });

  it("goes on when the breach corpus cannot be reached, as every account form does", async () => {
    breach.answer = "unknown";

    const { answer } = await refusedWith({});

    expect(await jsonOf(answer)).toMatchObject({ outcome: "go-to-login" });
  });
});

describe("a GET never provisions, and every host but the sign-up host is the catch-all's", () => {
  it.each([
    ["read", readRoute],
    ["confirm", confirmRoute],
  ] as const)("%s", async (_name, route) => {
    plantLink();
    const expected = unmatched.GET();

    const answer = route.GET();

    expect(answer.status).toBe(expected.status);
    expect(await answer.text()).toBe(await expected.text());
    expect(currentSignUpWorld().database.batchesSent()).toBe(0);
    expect(hashing.calls).toBe(0);
  });

  it.each([
    ["read", readRoute, READ_URL],
    ["confirm", confirmRoute, CONFIRM_URL],
  ] as const)("a POST of %s on another host", async (_name, route, url) => {
    const { token } = plantLink();
    const readLink = vi.spyOn(useFakeProvisioning(), "readLink");

    const answer = await route.POST(
      verifyPost(url, confirmBody(token), { host: `acme.${TENANT_APEX}` }),
    );

    expect(answer.status).toBe(404);
    expect(await answer.text()).toBe("");
    expect(readLink).not.toHaveBeenCalled();
    expect(hashing.calls).toBe(0);
  });

  it("names its function limit above the deadlines it adds up", () => {
    expect(confirmRoute.maxDuration).toBe(30);
    expect(SIGNUP_HOST).toContain(TENANT_APEX);
  });
});

describe("the log", () => {
  it("holds no token, hash, password, address or company name across the refusals and the success", async () => {
    const console = captureConsole();
    const { token, tokenHash } = plantLink();
    breach.answer = "breached";
    const refused = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token)),
    );
    breach.answer = "not-breached";
    const made = await confirmRoute.POST(
      verifyPost(CONFIRM_URL, confirmBody(token)),
    );

    const everything = [
      ...console.linesWritten(),
      await refused.text(),
      JSON.stringify(Object.fromEntries(refused.headers)),
      JSON.stringify(Object.fromEntries(made.headers)),
    ].join("\n");
    for (const secret of [token, tokenHash, FIRST_PASSWORD, LINK_EMAIL]) {
      expect(everything).not.toContain(secret);
    }
  });
});
