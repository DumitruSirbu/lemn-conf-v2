import { SignUpStoreError } from "@lemnaria/persistence";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as emailToken from "@/lib/server/account/email-token";

import { drainAfterTasks, forgetAfterTasks } from "../support/after-queue";
import { currentSignUpWorld } from "../support/signup-store";
import {
  forgetMintedTokens,
  forgetSenders,
  scheduling,
} from "../support/signup-submit-mocks";
import {
  captureConsole,
  stubSiteverify,
  stubSubmitEnvironment,
  submitPost,
  VALID_FORM,
  type ConsoleCapture,
} from "../support/signup-submit-world";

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

/**
 * M23 W5-S4a, plan section 4.2: a failure of ours past the guards is `503` and one line, `submission-failed`, naming the
 * stage, the error's type name and its SQLSTATE and nothing else, once for the process and for each such triple. A
 * framework control-flow throw is rethrown and written nowhere. Each test uses type names of its own, since the "once"
 * is the process's and a module's set outlives a test.
 */

const DRIVER_MESSAGE = "ERROR-TEXT-MARKER duplicate key value (a@b.example)";
const CONSTRAINT = "organization_signups_slug_key-MARKER";

let output: ConsoleCapture;

beforeEach(() => {
  stubSubmitEnvironment();
  stubSiteverify();
  output = captureConsole();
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

/** A driver's error as the store reduces it to a cause, with everything a driver echoes on it. */
function storeFailureOf(name: string, code?: string): SignUpStoreError {
  const driverError = Object.assign(new Error(DRIVER_MESSAGE), {
    name,
    ...(code === undefined ? {} : { code }),
    constraint: CONSTRAINT,
    detail: DRIVER_MESSAGE,
  });
  return new SignUpStoreError("hold a name", driverError);
}

/** Each request is from an address of its own: the address's ceiling is three a day, and a refusal never reaches the hold. */
function failTheHoldWith(failure: unknown, network: string) {
  vi.spyOn(currentSignUpWorld().store, "holdName").mockRejectedValue(failure);
  return route.POST(
    submitPost(
      { ...VALID_FORM, email: `visitor-${network}@example.com` },
      { network },
    ),
  );
}

function failuresWritten() {
  return output
    .signUpLines()
    .filter((line) => line.event === "submission-failed");
}

describe("a failure of the hold", () => {
  it("is written as the stage, the type name and the SQLSTATE, and no message, constraint or detail the driver echoed", async () => {
    const response = await failTheHoldWith(
      storeFailureOf("LeakProbeError", "23505"),
      "10.1.0.1",
    );

    expect(response.status).toBe(503);
    expect(failuresWritten()).toEqual([
      {
        event: "submission-failed",
        stage: "hold",
        errorType: "LeakProbeError",
        sqlState: "23505",
      },
    ]);
    const everything = output.linesWritten().join("\n");
    expect(everything).not.toMatch(/MARKER|a@b\.example|duplicate key/);
  });

  it.each([
    ["a Node error code of five letters", "EPIPE", "ShapeFiveLettersError"],
    [
      "a code that is a sentence",
      "secret-code-MARKER xyz",
      "ShapeSentenceError",
    ],
    ["a code in lower case", "23505x", "ShapeLowerCaseError"],
  ])(
    "writes a SQLSTATE of null for %s, so a code is accepted by its shape alone",
    async (_name, code, typeName) => {
      await failTheHoldWith(storeFailureOf(typeName, code), "10.1.0.2");

      expect(failuresWritten()).toEqual([
        {
          event: "submission-failed",
          stage: "hold",
          errorType: typeName,
          sqlState: null,
        },
      ]);
      expect(output.linesWritten().join("\n")).not.toContain("MARKER");
    },
  );

  it("clamps a type name that is not a short identifier", async () => {
    await failTheHoldWith(
      storeFailureOf("Bad name\nwith MARKER-text", "42501"),
      "10.1.0.3",
    );

    expect(failuresWritten()).toEqual([
      {
        event: "submission-failed",
        stage: "hold",
        errorType: "UnknownError",
        sqlState: "42501",
      },
    ]);
  });

  it("is written once for the process and for each stage, type name and SQLSTATE: a repeat is silent and a new one is not", async () => {
    await failTheHoldWith(
      storeFailureOf("OnceProbeError", "40001"),
      "10.1.0.4",
    );
    await failTheHoldWith(
      storeFailureOf("OnceProbeError", "40001"),
      "10.1.0.5",
    );
    await failTheHoldWith(
      storeFailureOf("OnceProbeError", "40001"),
      "10.1.0.6",
    );
    await failTheHoldWith(
      storeFailureOf("OnceProbeError", "40P01"),
      "10.1.0.7",
    );

    expect(failuresWritten().map((line) => line.sqlState)).toEqual([
      "40001",
      "40P01",
    ]);
  });

  it("is written every time the visitor is answered 503 for a new kind of failure, and each answer is the same 503", async () => {
    const first = await failTheHoldWith(
      storeFailureOf("KindProbeOneError", "23514"),
      "10.1.0.8",
    );
    const second = await failTheHoldWith(
      storeFailureOf("KindProbeTwoError", "23514"),
      "10.1.0.9",
    );

    expect([first.status, second.status]).toEqual([503, 503]);
    expect(await second.json()).toEqual(await first.json());
    expect(failuresWritten()).toHaveLength(2);
  });
});

describe("a failure past the guards that is not the hold's", () => {
  it("is written as the other stage, with the type name alone, and answers 503 with nothing held or sent", async () => {
    vi.spyOn(emailToken, "mintEmailToken").mockImplementation(() => {
      throw Object.assign(new Error(DRIVER_MESSAGE), {
        name: "MintProbeError",
      });
    });

    const response = await route.POST(
      submitPost(undefined, { network: "10.2.0.1" }),
    );
    await drainAfterTasks();

    expect(response.status).toBe(503);
    expect(failuresWritten()).toEqual([
      {
        event: "submission-failed",
        stage: "other",
        errorType: "MintProbeError",
        sqlState: null,
      },
    ]);
    expect(currentSignUpWorld().database.committed().signUps.size).toBe(0);
    expect(output.linesWritten().join("\n")).not.toContain("MARKER");
  });
});

describe("what is not a failure of ours", () => {
  it("rethrows a framework control-flow signal found among a failure's causes, and writes no line for it", async () => {
    const control = controlFlowThrow();
    vi.spyOn(currentSignUpWorld().store, "holdName").mockRejectedValue(
      new Error("wrapped", { cause: control }),
    );

    await expect(
      route.POST(submitPost(undefined, { network: "10.4.0.3" })),
    ).rejects.toBe(control);

    expect(failuresWritten()).toEqual([]);
  });

  it("writes none for a refusal, a guard, a form that breaks a rule or a name that is taken", async () => {
    currentSignUpWorld().liveNames.slugs.add("freshname");
    await route.POST(
      submitPost(undefined, {
        network: "10.3.0.1",
        headers: { "sec-fetch-site": "cross-site" },
      }),
    );
    await route.POST(
      submitPost({ ...VALID_FORM, companyName: "" }, { network: "10.3.0.2" }),
    );
    await route.POST(submitPost(undefined, { network: "10.3.0.3" }));

    expect(failuresWritten()).toEqual([]);
  });

  it("rethrows a framework control-flow throw from the hold and writes no line for it", async () => {
    const control = controlFlowThrow();
    vi.spyOn(currentSignUpWorld().store, "holdName").mockRejectedValue(control);

    await expect(
      route.POST(submitPost(undefined, { network: "10.4.0.1" })),
    ).rejects.toBe(control);

    expect(failuresWritten()).toEqual([]);
  });

  it("rethrows a framework control-flow throw from any other step and writes no line for it", async () => {
    const control = controlFlowThrow();
    vi.spyOn(emailToken, "mintEmailToken").mockImplementation(() => {
      throw control;
    });

    await expect(
      route.POST(submitPost(undefined, { network: "10.4.0.2" })),
    ).rejects.toBe(control);

    expect(failuresWritten()).toEqual([]);
  });
});

/** What `redirect()` throws, which `unstable_rethrow` must hand back to the framework unlogged. */
function controlFlowThrow(): unknown {
  try {
    redirect("/somewhere");
  } catch (thrown) {
    return thrown;
  }
  throw new Error("redirect did not throw");
}
