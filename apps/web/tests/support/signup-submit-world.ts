import { NextRequest } from "next/server";
import { vi } from "vitest";

import {
  MAIL_VARIABLE_NAMES,
  RETIRED_MAIL_VARIABLE_NAMES,
} from "@/lib/server/mail/mail-configuration";

import { SIGNUP_HOST, stubSignUpSurfaceOn } from "./signup-surface-world";

// What a test of the submit route needs beside the availability route's world: a visitor's form, the environment and
// the siteverify answer. What its `vi.mock` factories need is in `signup-submit-mocks.ts`, which must not import
// `next/server` (the mock of that module waits on it).

export const SUBMIT_URL = `https://${SIGNUP_HOST}/api/signup/submit`;
export const TURNSTILE_SECRET = "0x4AAAAAAA-not-a-documented-test-secret";
export const WIDGET_TOKEN = "widget-token-4471";
export const SITEVERIFY_URL =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** What a visitor's valid form carries. The default language is Russian, which the mail must not follow (plan D15). */
export const VALID_FORM = {
  companyName: "Mobila Acme SRL",
  subdomain: "freshname",
  email: "Owner@Acme-Mobila.example.test",
  languages: ["ro", "ru"],
  defaultLanguage: "ru",
  turnstileToken: WIDGET_TOKEN,
} as const;

/** The address as a ceiling counts it. */
export const VALID_NORMAL_FORM = "owner@acme-mobila.example.test";

export interface SubmitOptions {
  readonly host?: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** The text of the body, instead of the form as JSON. */
  readonly body?: string;
  /** The network the request comes from: its `/24` block is what the block ceiling counts. */
  readonly network?: string;
}

const DEFAULT_NETWORK = "203.0.113.9";

/** A browser's `POST` of the sign-up form, on the sign-up host unless it says otherwise. */
export function submitPost(
  form: Readonly<Record<string, unknown>> = VALID_FORM,
  {
    host = SIGNUP_HOST,
    headers = {},
    body,
    network = DEFAULT_NETWORK,
  }: SubmitOptions = {},
): NextRequest {
  return new NextRequest(`https://${host}/api/signup/submit`, {
    method: "POST",
    headers: {
      host,
      "content-type": "application/json",
      "x-forwarded-for": network,
      ...headers,
    },
    body: body ?? JSON.stringify(form),
  });
}

/** The surface on, the fake sender chosen, a real-looking Turnstile secret, and one network bucket for each source. */
export function stubSubmitEnvironment(): void {
  stubSignUpSurfaceOn();
  for (const name of [...MAIL_VARIABLE_NAMES, ...RETIRED_MAIL_VARIABLE_NAMES]) {
    vi.stubEnv(name, undefined);
  }
  vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
  vi.stubEnv("LEMNARIA_E2E_FAKE_MAIL", "1");
  vi.stubEnv("TURNSTILE_SECRET_KEY", TURNSTILE_SECRET);
}

export interface SiteverifyAnswer {
  readonly success: boolean;
  readonly action?: string;
  readonly hostname?: string;
}

export interface SiteverifyStub {
  readonly calls: { readonly url: string; readonly body: unknown }[];
}

const PASSING_ANSWER: SiteverifyAnswer = {
  success: true,
  action: "signup",
  hostname: SIGNUP_HOST,
};

/**
 * Replaces `fetch` with a Cloudflare that answers `answer` (a passing one unless told), or that cannot be reached when
 * `answer` is `"unreachable"`. Any other address is a failure of the test, since no test may reach a network.
 */
export function stubSiteverify(
  answer: SiteverifyAnswer | "unreachable" = PASSING_ANSWER,
): SiteverifyStub {
  const stub: SiteverifyStub = { calls: [] };
  vi.stubGlobal(
    "fetch",
    vi.fn((url: unknown, init?: { body?: string }) => {
      if (url !== SITEVERIFY_URL) {
        throw new Error("a submit test reached a network address");
      }
      stub.calls.push({ url, body: JSON.parse(init?.body ?? "null") });
      if (answer === "unreachable") {
        return Promise.reject(new Error("unreachable"));
      }
      return Promise.resolve(Response.json(answer));
    }),
  );
  return stub;
}

export interface ConsoleCapture {
  /** Every call to a console method since the capture began, as one line of text each. */
  linesWritten(): string[];
  /** The `[signup]` lines alone, as the objects they were written with. */
  signUpLines(): Record<string, unknown>[];
  /** The `[account]` lines alone: the Turnstile check writes its verdicts there, under the scope's name. */
  accountLines(): Record<string, unknown>[];
}

/** Silences and records `console.error`, `.warn`, `.info`, `.log` and `.debug`, so a test can look for a value in them. */
export function captureConsole(): ConsoleCapture {
  const calls: unknown[][] = [];
  for (const method of ["error", "warn", "info", "log", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      calls.push(args);
    });
  }
  const linesLabelled = (label: string) =>
    calls
      .filter(([first]) => first === label)
      .map(([, fields]) => fields as Record<string, unknown>);
  return {
    linesWritten: () => calls.map((args) => safeText(args)),
    signUpLines: () => linesLabelled("[signup]"),
    accountLines: () => linesLabelled("[account]"),
  };
}

function safeText(value: unknown): string {
  try {
    return JSON.stringify(value, (_key, member: unknown) =>
      member instanceof Error
        ? { name: member.name, message: member.message }
        : member,
    );
  } catch {
    return String(value);
  }
}

/** Everything a response shows: status, every header and the body text. */
export async function wholeOf(response: Response) {
  return {
    status: response.status,
    headers: [...response.headers].sort(([left], [right]) =>
      left.localeCompare(right),
    ),
    body: await response.clone().text(),
  };
}
