import {
  SUBDOMAIN_MAX_LENGTH,
  SUBDOMAIN_MIN_LENGTH,
} from "@lemnaria/configurator-domain";
import fc from "fast-check";
import { NextRequest } from "next/server";
import { autoImplementMethods } from "next/dist/server/route-modules/app-route/helpers/auto-implement-methods";
import { HTTP_METHODS } from "next/dist/server/web/http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as unmatched from "@/app/api/[...unmatched]/route";
import * as route from "@/app/api/signup/availability/route";
import {
  AVAILABILITY_QUESTION_DEADLINE_MS,
  judgeSignUpAvailability,
} from "@/lib/server/organization/signup-availability";
import type { SignUpHosts } from "@/lib/server/organization/signup-availability";
import {
  writePlatformHostLinkReachedProvisioning,
  writeProvisioningAttemptFailure,
  writeSignUpLine,
} from "@/lib/server/signup/signup-log";
import type { SignUpLine } from "@/lib/server/signup/signup-log";

import { SIGNUP_AVAILABILITY_BY_BLOCK_CEILING } from "@/lib/server/rate-limit/limit-policy";

import { fakeSignUpPorts } from "../support/fake-signup-availability-ports";
import {
  currentPlatformCeilingStore,
  freshPlatformCeilingStore,
} from "../support/platform-ceiling-store";
import {
  PERSONAL_VALUES,
  HOUR_MS,
  plantSignUpRow,
} from "../support/signup-rows";
import { currentSignUpWorld } from "../support/signup-store";
import {
  ANOTHER_DATABASE,
  APPLICATION_DATABASE,
  availabilityPost,
  PROVISIONING_DATABASE,
  SIGNUP_HOST,
  spyOnEveryStore,
  stubSignUpSurfaceOn,
  TENANT_APEX,
  TENANT_HOST,
} from "../support/signup-surface-world";

/**
 * M23 W5-S3, adversarial pass over the availability route, the judgement, the sign-up wiring and the sign-up writer.
 * Only cases the slice's own tests do not hold: hostile settings on every host, every method through the framework's own
 * method resolution, hostile hosts, bodies and media types, the oracle, names, deadlines and their leftovers, the
 * wiring module over a fresh copy of itself, and what any line or body may carry.
 */

const SECRET = "SECRET-7731";
const HOSTS: SignUpHosts = {
  tenantApex: TENANT_APEX,
  platformSignupHost: SIGNUP_HOST,
};

interface Recorded {
  readonly status: number;
  readonly headers: readonly (readonly [string, string])[];
  readonly text: string;
}

async function recorded(response: Response): Promise<Recorded> {
  return {
    status: response.status,
    headers: [...response.headers].sort(([a], [b]) => a.localeCompare(b)),
    text: await response.clone().text(),
  };
}

async function codeOf(request: NextRequest): Promise<{
  status: number;
  status_word: unknown;
}> {
  const response = await route.POST(request);
  const text = await response.text();
  const parsed: unknown = text === "" ? undefined : JSON.parse(text);
  const word =
    typeof parsed === "object" && parsed !== null && "status" in parsed
      ? parsed.status
      : undefined;
  return { status: response.status, status_word: word };
}

/** What the framework answers for `method` on `host`: its own method table over the module, as the server resolves it. */
async function answeredByFramework(
  handlers: object,
  host: string,
  method: (typeof HTTP_METHODS)[number],
): Promise<Recorded> {
  const handle = autoImplementMethods(handlers as never)[method];
  const request = new NextRequest(`https://${host}/api/signup/availability`, {
    method,
    headers: { host, "content-type": "application/json" },
    ...(method === "GET" || method === "HEAD" ? {} : { body: "{}" }),
  });
  return recorded((await handle(request, {} as never)) as Response);
}

async function unmatchedAnswer(): Promise<Recorded> {
  return recorded(unmatched.POST());
}

function post(
  body: BodyInit | ReadableStream<Uint8Array> | null,
  {
    host = SIGNUP_HOST,
    headers = {},
  }: {
    host?: string;
    headers?: Record<string, string>;
  } = {},
): NextRequest {
  return new NextRequest(`https://${SIGNUP_HOST}/api/signup/availability`, {
    method: "POST",
    headers: { host, "content-type": "application/json", ...headers },
    body,
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  } as ConstructorParameters<typeof NextRequest>[1]);
}

function consoleLines(): string {
  return JSON.stringify(
    (["error", "warn", "log", "info", "debug"] as const).map(
      (method) => vi.mocked(console[method]).mock.calls,
    ),
  );
}

beforeEach(() => {
  stubSignUpSurfaceOn();
  for (const method of ["error", "warn", "log", "info", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation(() => undefined);
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a hostile setting never turns an existing host's answer into a failure or a leak", () => {
  const HOSTILE_CONNECTIONS = [
    "",
    "   ",
    "not a url",
    "postgres://",
    `postgres://user:${SECRET}@/`,
    `postgres://user:${SECRET}@host:notaport/db`,
    `${SECRET}\nsecond line`,
    `postgres://user:${SECRET}@${"h".repeat(5000)}/db`,
    "postgres://user:pw@h/db?options=%ZZ",
  ];
  const VARIABLES = ["PROVISIONING_DATABASE_URL", "DATABASE_URL"] as const;

  it.each(
    VARIABLES.flatMap((variable) =>
      HOSTILE_CONNECTIONS.map((value) => [variable, value] as const),
    ),
  )(
    "%s holding %j: every host answers as api/[...unmatched] does, nothing is asked and no value is written",
    async (variable, value) => {
      vi.stubEnv(variable, value);
      const spies = spyOnEveryStore();
      const expected = await unmatchedAnswer();

      for (const host of [TENANT_HOST, SIGNUP_HOST]) {
        const answer = await recorded(
          await route.POST(availabilityPost("freshname", { host })),
        );

        expect(answer, host).toEqual(expected);
      }
      expect(spies.totalCalls()).toBe(0);
      expect(consoleLines()).not.toContain(SECRET);
    },
  );
});

describe("every method on a host that is not the sign-up host, through the framework's own method resolution", () => {
  const ORDINARY_HOSTS = [
    TENANT_HOST,
    "lemnaria.example",
    "signup.elsewhere.example",
  ];

  it("lists the same seven methods the framework knows, so none escapes the comparison", () => {
    expect([...HTTP_METHODS].sort()).toEqual([
      "DELETE",
      "GET",
      "HEAD",
      "OPTIONS",
      "PATCH",
      "POST",
      "PUT",
    ]);
  });

  it.each(
    ORDINARY_HOSTS.flatMap((host) =>
      HTTP_METHODS.map((method) => [host, method] as const),
    ),
  )(
    "%s, %s: status, headers and body equal api/[...unmatched]'s byte for byte",
    async (host, method) => {
      const spies = spyOnEveryStore();

      const mine = await answeredByFramework(route, host, method);
      const theirs = await answeredByFramework(unmatched, host, method);

      expect(mine).toEqual(theirs);
      expect(spies.totalCalls()).toBe(0);
    },
  );

  it.each(HTTP_METHODS.filter((method) => method !== "POST"))(
    "%s on the sign-up host with the surface on is answered as api/[...unmatched] answers it, a body-less 404",
    async (method) => {
      const mine = await answeredByFramework(route, SIGNUP_HOST, method);
      const theirs = await answeredByFramework(unmatched, SIGNUP_HOST, method);

      expect(mine).toEqual(theirs);
    },
  );
});

describe("the sign-up host is recognised by the Host header alone, in the resolver's form", () => {
  it.each([
    ["with its port", `${SIGNUP_HOST}:4330`],
    ["with a trailing dot", `${SIGNUP_HOST}.`],
    ["in capitals", SIGNUP_HOST.toUpperCase()],
    ["with an empty port", `${SIGNUP_HOST}:`],
  ])("serves the sign-up host %s", async (_name, host) => {
    expect((await codeOf(availabilityPost("freshname", { host }))).status).toBe(
      200,
    );
  });

  it.each([
    ["a sibling host", `acme.${TENANT_APEX}`],
    ["a longer host that ends in it", `x${SIGNUP_HOST}`],
    ["a subdomain of it", `a.${SIGNUP_HOST}`],
    ["it followed by another host", `${SIGNUP_HOST}.evil.example`],
    ["two hosts joined by a comma", `${SIGNUP_HOST}, acme.${TENANT_APEX}`],
    ["a non-numeric port", `${SIGNUP_HOST}:abc`],
    ["two ports", `${SIGNUP_HOST}:80:80`],
    ["user information", `user@${SIGNUP_HOST}`],
    ["a double trailing dot", `${SIGNUP_HOST}..`],
    ["an accented letter that looks like an i", `s\u00edgnup.${TENANT_APEX}`],
    ["the apex alone", TENANT_APEX],
    ["no name at all", "."],
  ])(
    "answers %s as api/[...unmatched] does and asks nothing",
    async (_name, host) => {
      const spies = spyOnEveryStore();

      const answer = await recorded(
        await route.POST(post('{"subdomain":"freshname"}', { host })),
      );

      expect(answer).toEqual(await unmatchedAnswer());
      expect(spies.totalCalls()).toBe(0);
    },
  );

  it("is not moved by a forwarded host: a tenant's request that names the sign-up host there is a tenant's", async () => {
    const spies = spyOnEveryStore();

    for (const header of ["x-forwarded-host", "x-original-host", "forwarded"]) {
      const answer = await recorded(
        await route.POST(
          availabilityPost("freshname", {
            host: TENANT_HOST,
            headers: {
              [header]:
                header === "forwarded" ? `host=${SIGNUP_HOST}` : SIGNUP_HOST,
            },
          }),
        ),
      );

      expect(answer, header).toEqual(await unmatchedAnswer());
    }
    expect(spies.totalCalls()).toBe(0);
  });

  it("is not moved by a forwarded host the other way: the sign-up host naming a tenant there is still the sign-up host", async () => {
    const { status } = await codeOf(
      availabilityPost("freshname", {
        headers: { "x-forwarded-host": TENANT_HOST },
      }),
    );

    expect(status).toBe(200);
  });
});

describe("the sign-up host's own whole host is reserved, by the wiring and not only by the word list", () => {
  it("answers reserved, asking nothing, for a name that is no reserved word but is the sign-up host's first label", async () => {
    vi.stubEnv("PLATFORM_SIGNUP_HOST", `zzportal.${TENANT_APEX}`);
    const spies = spyOnEveryStore();

    const own = await codeOf(
      availabilityPost("zzportal", { host: `zzportal.${TENANT_APEX}` }),
    );

    expect(own).toEqual({ status: 200, status_word: "reserved" });
    expect(spies.signUpRows).not.toHaveBeenCalled();
    expect(spies.directory).not.toHaveBeenCalled();
  });

  it("answers available for the same label when the sign-up host is another, so the reservation follows the setting", async () => {
    expect(await codeOf(availabilityPost("zzportal"))).toEqual({
      status: 200,
      status_word: "available",
    });
  });
});

describe("hostile bodies on the sign-up host", () => {
  const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
  const BODY_LIMIT = 8192;
  const paddedTo = (size: number): string => {
    const core = '{"subdomain":"freshname"}';
    return core + " ".repeat(size - core.length);
  };

  it.each([
    [
      "a duplicated member: the last wins, as in the submit that follows",
      '{"subdomain":"freshname","subdomain":"admin"}',
      "reserved",
    ],
    [
      "the same duplicate the other way round",
      '{"subdomain":"admin","subdomain":"freshname"}',
      "available",
    ],
    [
      "a __proto__ member that holds the name",
      '{"__proto__":{"subdomain":"freshname"}}',
      "invalid",
    ],
    [
      "a constructor member that holds the name",
      '{"constructor":{"subdomain":"freshname"}}',
      "invalid",
    ],
    [
      "an own __proto__ beside the real member",
      '{"subdomain":"freshname","__proto__":{"subdomain":"admin"}}',
      "available",
    ],
    [
      "a key written with an escape",
      '{"subdo\\u006dain":"freshname"}',
      "available",
    ],
    ["a member written in capitals", '{"SUBDOMAIN":"freshname"}', "invalid"],
    [
      "a member with a trailing space in its key",
      '{"subdomain ":"freshname"}',
      "invalid",
    ],
    ["an array as the name", '{"subdomain":["freshname"]}', "invalid"],
    [
      "an object as the name",
      '{"subdomain":{"toString":"freshname"}}',
      "invalid",
    ],
    ["null as the name", '{"subdomain":null}', "invalid"],
    ["a number too large for a double", '{"subdomain":1e999}', "invalid"],
    [
      "a name with an escaped NUL",
      '{"subdomain":"fresh\\u0000name"}',
      "invalid",
    ],
    [
      "trailing white space after the object",
      '{"subdomain":"freshname"}\n\t ',
      "available",
    ],
  ])("answers %s with %s", async (_name, body, word) => {
    const spies = spyOnEveryStore();

    const answer = await codeOf(post(body));

    expect(answer).toEqual({ status: 200, status_word: word });
    expect(spies.counter).toHaveBeenCalledTimes(1);
    if (word === "invalid" || word === "reserved") {
      expect(spies.signUpRows).not.toHaveBeenCalled();
      expect(spies.directory).not.toHaveBeenCalled();
    }
  });

  it.each([
    ["an array", "[]"],
    ["an array holding the object", '[{"subdomain":"freshname"}]'],
    ["null", "null"],
    ["a string", '"freshname"'],
    ["a number", "123"],
    ["true", "true"],
    ["an empty body", ""],
    ["white space", "   "],
    ["an unterminated object", '{"subdomain":"freshname"'],
    ["text after the object", '{"subdomain":"freshname"} x'],
    ["8,000 nested arrays", "[".repeat(8000)],
  ])(
    "answers %s with 400 invalid-request, after the ceiling counted it, and asks no store",
    async (_name, body) => {
      const spies = spyOnEveryStore();

      const answer = await codeOf(post(body));

      expect(answer).toEqual({ status: 400, status_word: "invalid-request" });
      expect(spies.counter).toHaveBeenCalledTimes(1);
      expect(spies.signUpRows).not.toHaveBeenCalled();
      expect(spies.directory).not.toHaveBeenCalled();
    },
  );

  it("answers bytes that are not UTF-8 as a name that is not valid, never as available, and asks no store", async () => {
    const spies = spyOnEveryStore();
    const broken = new Uint8Array([
      ...bytes('{"subdomain":"fresh'),
      0xff,
      0xfe,
      ...bytes('name"}'),
    ]);

    const answer = await codeOf(post(broken));

    expect(answer.status).toBeLessThan(500);
    expect(answer.status_word).not.toBe("available");
    expect(spies.signUpRows).not.toHaveBeenCalled();
    expect(spies.directory).not.toHaveBeenCalled();
  });

  it("answers a byte order mark before the object by a code, never by a failure", async () => {
    const answer = await codeOf(post(`\uFEFF{"subdomain":"freshname"}`));

    expect(["available", "invalid-request"]).toContain(answer.status_word);
  });

  it("takes a body of exactly 8,192 bytes and refuses one of 8,193 with 413, counting nothing for it", async () => {
    const spies = spyOnEveryStore();

    const atTheLimit = await codeOf(post(paddedTo(BODY_LIMIT)));
    const counted = spies.counter.mock.calls.length;
    const pastTheLimit = await codeOf(post(paddedTo(BODY_LIMIT + 1)));

    expect(atTheLimit).toEqual({ status: 200, status_word: "available" });
    expect(counted).toBe(1);
    expect(pastTheLimit).toEqual({
      status: 413,
      status_word: "body-too-large",
    });
    expect(spies.counter).toHaveBeenCalledTimes(1);
  });

  it("counts bytes and not characters: 4,100 two-byte letters are past the limit", async () => {
    const answer = await codeOf(
      post(`{"subdomain":"${"\u00e9".repeat(4100)}"}`),
    );

    expect(answer.status).toBe(413);
  });

  it("refuses a chunked body past the limit with 413 although no chunk is, and no length is declared", async () => {
    const spies = spyOnEveryStore();
    const chunk = bytes(" ".repeat(4096));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes('{"subdomain":"freshname"'));
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.enqueue(bytes("}"));
        controller.close();
      },
    });

    const answer = await codeOf(post(stream));

    expect(answer.status).toBe(413);
    expect(spies.totalCalls()).toBe(0);
  });

  it("answers a stream that breaks half way with 400, counting nothing and asking no store", async () => {
    const spies = spyOnEveryStore();
    let sent = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent) {
          controller.error(new Error(`reset ${SECRET}`));
          return;
        }
        sent = true;
        controller.enqueue(bytes('{"subdomain":"fre'));
      },
    });

    const response = await route.POST(post(stream));

    expect(response.status).toBe(400);
    expect(await response.text()).not.toContain(SECRET);
    expect(spies.totalCalls()).toBe(0);
    expect(consoleLines()).not.toContain(SECRET);
  });
});

describe("media types and origins", () => {
  it.each([
    ["application/json; charset=utf-8", 200],
    ["APPLICATION/JSON", 200],
    ["application/json ;charset=utf-8", 200],
    ["application/jsonx", 415],
    ["application/json-patch+json", 415],
    ["text/json", 415],
    ["text/plain; application/json", 415],
    ["multipart/form-data; boundary=application/json", 415],
    ["application/x-www-form-urlencoded", 415],
    ["", 415],
  ])(
    "a content type of %j is answered with %i",
    async (contentType, status) => {
      const spies = spyOnEveryStore();

      const answer = await codeOf(
        availabilityPost("freshname", {
          headers: { "content-type": contentType },
        }),
      );

      expect(answer.status).toBe(status);
      if (status === 415) expect(spies.totalCalls()).toBe(0);
    },
  );

  it("answers a request with no content type at all with 415, counting nothing", async () => {
    const spies = spyOnEveryStore();
    const request = new NextRequest(
      `https://${SIGNUP_HOST}/api/signup/availability`,
      {
        method: "POST",
        headers: { host: SIGNUP_HOST },
        body: new Blob(['{"subdomain":"freshname"}']),
      },
    );
    request.headers.delete("content-type");

    const answer = await codeOf(request);

    expect(answer.status).toBe(415);
    expect(spies.totalCalls()).toBe(0);
  });

  it.each([
    [
      "Sec-Fetch-Site same-site: a tenant's own page",
      { "sec-fetch-site": "same-site" },
    ],
    ["Sec-Fetch-Site none", { "sec-fetch-site": "none" }],
    ["Sec-Fetch-Site of no known word", { "sec-fetch-site": "whatever" }],
    [
      "an Origin of another site and no Sec-Fetch-Site",
      { origin: "https://evil.example" },
    ],
    [
      "an Origin of a tenant's host and no Sec-Fetch-Site",
      { origin: `https://${TENANT_HOST}` },
    ],
    ["the Origin null", { origin: "null" }],
    [
      "an Origin of the same host over plain http",
      { origin: `http://${SIGNUP_HOST}` },
    ],
    [
      "an Origin of the same host on another port",
      { origin: `https://${SIGNUP_HOST}:8443` },
    ],
  ])(
    "refuses %s with 403 before anything is read or counted",
    async (_name, headers) => {
      const spies = spyOnEveryStore();

      const answer = await codeOf(availabilityPost("freshname", { headers }));

      expect(answer).toEqual({ status: 403, status_word: "cross-site" });
      expect(spies.totalCalls()).toBe(0);
    },
  );

  it.each([
    ["no Origin and no Sec-Fetch-Site", {}],
    ["Sec-Fetch-Site same-origin", { "sec-fetch-site": "same-origin" }],
    ["its own Origin", { origin: `https://${SIGNUP_HOST}` }],
  ])("serves %s", async (_name, headers) => {
    const answer = await codeOf(availabilityPost("freshname", { headers }));

    expect(answer.status).toBe(200);
  });
});

describe("what an answer tells beyond its code", () => {
  const CODES_OF_A_QUESTION_ANSWERED = [
    ["freshname", "available"],
    ["acme", "taken"],
    ["A", "invalid"],
    ["admin", "reserved"],
  ] as const;

  it("gives the four answers one status, one set of headers and a body of the one status word", async () => {
    currentSignUpWorld().liveNames.slugs.add("acme");
    const seen: Recorded[] = [];

    for (const [name] of CODES_OF_A_QUESTION_ANSWERED) {
      seen.push(await recorded(await route.POST(availabilityPost(name))));
    }

    expect(new Set(seen.map(({ status }) => status))).toEqual(new Set([200]));
    const valuesOf = ({ headers }: Recorded) =>
      headers.filter(([name]) => name !== "content-length");
    const [first] = seen;
    if (first === undefined) throw new Error("no answer was given");
    for (const answer of seen)
      expect(valuesOf(answer)).toEqual(valuesOf(first));
    expect(valuesOf(first).map(([name]) => name)).toEqual([
      "cache-control",
      "content-type",
    ]);
  });

  it("answers taken alike whether a live sign-up row, the directory by slug, by host, or all hold the name, and asks both each time", async () => {
    const { database, liveNames } = currentSignUpWorld();
    plantSignUpRow(database, "live1", {
      expiresAtMs: Date.now() + HOUR_MS,
      consumedAtMs: null,
    });
    const rowHeld = `${PERSONAL_VALUES.slug}-live1`;
    liveNames.slugs.add("bydirectory");
    liveNames.hosts.add(`byhost.${TENANT_APEX}`);
    liveNames.slugs.add(rowHeld);
    const answers: Recorded[] = [];

    for (const name of [rowHeld, "bydirectory", "byhost"]) {
      const spies = spyOnEveryStore();
      answers.push(await recorded(await route.POST(availabilityPost(name))));

      expect(spies.signUpRows, name).toHaveBeenCalledTimes(1);
      expect(spies.directory, name).toHaveBeenCalledTimes(1);
      vi.restoreAllMocks();
      vi.spyOn(console, "error").mockImplementation(() => undefined);
    }

    const [byRow, bySlug, byHost] = answers as [Recorded, Recorded, Recorded];
    expect(bySlug).toEqual(byHost);
    expect(byRow.status).toBe(bySlug.status);
    expect(byRow.headers).toEqual(bySlug.headers);
    expect(JSON.parse(byRow.text)).toEqual({ status: "taken" });
  });

  it("carries no header but the three it is known by, over every kind of answer", async () => {
    const allowed = new Set([
      "cache-control",
      "content-type",
      "content-length",
      "retry-after",
    ]);
    const requests = [
      availabilityPost("freshname"),
      availabilityPost("A"),
      availabilityPost("x", { headers: { "sec-fetch-site": "cross-site" } }),
      availabilityPost("x", { headers: { "content-type": "text/plain" } }),
      post("x".repeat(9000)),
      post("not json"),
    ];

    for (const request of requests) {
      const { headers } = await recorded(await route.POST(request));

      for (const [name] of headers) expect(allowed.has(name), name).toBe(true);
    }
  });
});

describe("what a name may be, as typed", () => {
  const ROWS = [
    ["upper case that is not a reserved word", "FRESHNAME", "invalid"],
    ["a capital first letter", "Freshname", "invalid"],
    [
      "full-width letters",
      "\uFF46\uFF52\uFF45\uFF53\uFF48\uFF4E\uFF41\uFF4D\uFF45",
      "invalid",
    ],
    ["a ligature", "\uFB01nance", "invalid"],
    ["a dotted capital I", "\u0130stanbul", "invalid"],
    ["a zero-width space inside", "fresh\u200bname", "invalid"],
    ["a soft hyphen inside", "fresh\u00adname", "invalid"],
    ["a combining accent", "fresh\u0301name", "invalid"],
    ["a trailing newline", "freshname\n", "invalid"],
    ["a leading space", " freshname", "invalid"],
    ["a trailing space", "freshname ", "invalid"],
    ["an inner space", "fresh name", "invalid"],
    ["a dot", "fresh.name", "invalid"],
    ["the whole host", `freshname.${TENANT_APEX}`, "invalid"],
    ["an underscore", "fresh_name", "invalid"],
    ["a punycode label", "xn--freshname", "invalid"],
    ["a punycode marker after two letters", "fr--eshname", "invalid"],
    ["a leading hyphen", "-freshname", "invalid"],
    ["a trailing hyphen", "freshname-", "invalid"],
    ["two hyphens later in the name", "fresh--name", "available"],
    ["digits only", "123456", "available"],
    ["a reserved word in capitals", "SIGNUP", "reserved"],
  ] as const;

  it.each(ROWS)("%s (%j) is %s", async (_name, candidate, word) => {
    const spies = spyOnEveryStore();

    const answer = await codeOf(availabilityPost(candidate));

    expect(answer).toEqual({ status: 200, status_word: word });
    expect(spies.signUpRows).toHaveBeenCalledTimes(
      word === "available" ? 1 : 0,
    );
    if (word === "available")
      expect(spies.signUpRows).toHaveBeenCalledWith(candidate);
  });

  it("changes its answer exactly at the product's own length bounds, over every length from 0 to 70", async () => {
    const kinds: string[] = [];
    for (let length = 0; length <= 70; length += 1) {
      const answer = await judgeSignUpAvailability(
        "a".repeat(length),
        HOSTS,
        fakeSignUpPorts(),
      );
      kinds.push(answer.kind);
    }

    const available = kinds.flatMap((kind, length) =>
      kind === "available" ? [length] : [],
    );
    expect(available[0]).toBe(SUBDOMAIN_MIN_LENGTH);
    expect(available.at(-1)).toBe(SUBDOMAIN_MAX_LENGTH);
    expect(available).toHaveLength(
      SUBDOMAIN_MAX_LENGTH - SUBDOMAIN_MIN_LENGTH + 1,
    );
    expect(
      kinds.filter((kind) => kind !== "available" && kind !== "invalid"),
    ).toEqual([]);
  });

  it("never asks a port about any string but the one typed, and only about one that is a lower-case label (property)", async () => {
    const shaped = /^[a-z0-9-]+$/;
    await fc.assert(
      fc.asyncProperty(
        fc.oneof(
          fc.string({ unit: "binary", maxLength: 60 }),
          fc.string({
            unit: fc.constantFrom(..."abcxyz019-_. \n\u200b\u00e9A".split("")),
            maxLength: 45,
          }),
        ),
        async (candidate) => {
          const ports = fakeSignUpPorts();

          const answer = await judgeSignUpAvailability(candidate, HOSTS, ports);

          if (ports.asked.length === 0) return;
          expect(ports.asked).toEqual([
            `held: ${candidate}`,
            `directory: ${candidate} ${candidate}.${TENANT_APEX}`,
          ]);
          expect(candidate).toMatch(shaped);
          expect(candidate.length).toBeGreaterThanOrEqual(SUBDOMAIN_MIN_LENGTH);
          expect(candidate.length).toBeLessThanOrEqual(SUBDOMAIN_MAX_LENGTH);
          expect(answer.kind).toBe("available");
        },
      ),
      { numRuns: 400, seed: 20_261_225 },
    );
  });
});

describe("a name held by a row, at the instant it stops being held", () => {
  const INSTANT_MS = Date.UTC(2026, 11, 25, 12);

  async function answerWithRow(
    times: { expiresAtMs: number; consumedAtMs: number | null },
    nowMs: number,
  ): Promise<unknown> {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(nowMs);
    plantSignUpRow(currentSignUpWorld().database, "edge1", times);
    return (await codeOf(availabilityPost(`${PERSONAL_VALUES.slug}-edge1`)))
      .status_word;
  }

  it.each([
    ["one millisecond before it expires", INSTANT_MS - 1, "taken"],
    ["the very millisecond it expires", INSTANT_MS, "available"],
    ["one millisecond after it expires", INSTANT_MS + 1, "available"],
  ])("an unconsumed row is, %s, %s", async (_name, nowMs, word) => {
    expect(
      await answerWithRow(
        { expiresAtMs: INSTANT_MS, consumedAtMs: null },
        nowMs,
      ),
    ).toBe(word);
  });

  it("a consumed row no longer holds the name itself: the organization it made does, through the directory", async () => {
    const times = {
      expiresAtMs: INSTANT_MS + HOUR_MS,
      consumedAtMs: INSTANT_MS - 1,
    };

    expect(await answerWithRow(times, INSTANT_MS)).toBe("available");
    currentSignUpWorld().liveNames.slugs.add(`${PERSONAL_VALUES.slug}-edge1`);
    expect(
      (await codeOf(availabilityPost(`${PERSONAL_VALUES.slug}-edge1`)))
        .status_word,
    ).toBe("taken");
  });
});

describe("the deadline of each question", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function never(): Promise<boolean> {
    return new Promise<boolean>(() => undefined);
  }

  function after(
    ms: number,
    settle: (resolve: (v: boolean) => void, reject: (e: Error) => void) => void,
  ) {
    return () =>
      new Promise<boolean>((resolve, reject) => {
        setTimeout(() => {
          settle(resolve, reject);
        }, ms);
      });
  }

  async function judged(
    ports: Parameters<typeof judgeSignUpAvailability>[2],
    advanceMs: number,
  ) {
    vi.useFakeTimers();
    const pending = judgeSignUpAvailability("acme", HOSTS, ports);
    await vi.advanceTimersByTimeAsync(advanceMs);
    return pending;
  }

  it("counts an answer one millisecond inside the deadline and refuses one that comes at the deadline", async () => {
    const answerAt = (ms: number) => ({
      signUps: {
        isNameHeld: after(ms, (resolve) => {
          resolve(true);
        }),
      },
      directory: { holdsSlugOrHost: () => Promise.resolve(false) },
    });

    const inside = await judged(
      answerAt(AVAILABILITY_QUESTION_DEADLINE_MS - 1),
      5000,
    );
    const atIt = await judged(
      answerAt(AVAILABILITY_QUESTION_DEADLINE_MS),
      5000,
    );

    expect(inside).toEqual({ kind: "taken" });
    expect(atIt).toEqual({ kind: "unanswerable" });
  });

  it("never turns a late false into available, whichever question is late", async () => {
    for (const late of ["signUps", "directory"] as const) {
      const lateFalse = after(
        AVAILABILITY_QUESTION_DEADLINE_MS + 500,
        (resolve) => {
          resolve(false);
        },
      );
      const ports = {
        signUps: {
          isNameHeld:
            late === "signUps" ? lateFalse : () => Promise.resolve(false),
        },
        directory: {
          holdsSlugOrHost:
            late === "directory" ? lateFalse : () => Promise.resolve(false),
        },
      };

      expect(await judged(ports, 10_000), late).toEqual({
        kind: "unanswerable",
      });
    }
  });

  it("raises no unhandled rejection when a question rejects long after its deadline", async () => {
    const unhandled: unknown[] = [];
    const listener = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", listener);
    try {
      const lateRejection = after(
        AVAILABILITY_QUESTION_DEADLINE_MS + 1000,
        (_resolve, reject) => {
          reject(new Error(`late ${SECRET}`));
        },
      );

      const answer = await judged(
        {
          signUps: { isNameHeld: lateRejection },
          directory: { holdsSlugOrHost: lateRejection },
        },
        20_000,
      );
      await vi.advanceTimersByTimeAsync(20_000);
      vi.useRealTimers();
      await new Promise((resolve) => setImmediate(resolve));

      expect(answer).toEqual({ kind: "unanswerable" });
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  });

  it.each([
    ["answers in time", () => Promise.resolve(false), 0],
    ["reject", () => Promise.reject(new Error("down")), 0],
    [
      "throw before they return",
      (): Promise<boolean> => {
        throw new Error("sync");
      },
      0,
    ],
    [
      "answer a thing that is not a boolean",
      () => Promise.resolve("true" as unknown as boolean),
      0,
    ],
    ["never answer", never, AVAILABILITY_QUESTION_DEADLINE_MS * 2],
  ])(
    "leaves no timer waiting once the answer is given, when both questions %s",
    async (_name, question, advanceMs) => {
      const answer = await judged(
        {
          signUps: { isNameHeld: question },
          directory: { holdsSlugOrHost: question },
        },
        advanceMs,
      );

      expect(answer.kind).toBe(
        question === never || _name !== "answers in time"
          ? "unanswerable"
          : "available",
      );
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("is never available for an answer that is truthy but not true, or falsy but not false", async () => {
    for (const odd of [1, "false", "", 0, null, undefined, {}, [], NaN]) {
      const question = () => Promise.resolve(odd as unknown as boolean);

      const answer = await judgeSignUpAvailability("acme", HOSTS, {
        signUps: { isNameHeld: question },
        directory: { holdsSlugOrHost: question },
      });

      expect(answer.kind, `odd answer of type ${typeof odd}`).toBe(
        "unanswerable",
      );
    }
  });

  it("leaves no timer waiting after the route has answered, whichever way it answered", async () => {
    vi.useFakeTimers();
    const { liveNames, store } = currentSignUpWorld();
    const scenarios: readonly (readonly [() => void, number])[] = [
      [() => undefined, 0],
      [
        () =>
          void vi
            .spyOn(liveNames, "holdsSlugOrHost")
            .mockRejectedValue(new Error("down")),
        0,
      ],
      [
        () => void vi.spyOn(store, "isNameHeld").mockReturnValue(never()),
        30_000,
      ],
      [
        () =>
          void vi
            .spyOn(currentPlatformCeilingStore(), "recordHits")
            .mockReturnValue(new Promise<never>(() => undefined)),
        30_000,
      ],
      [
        () =>
          void vi
            .spyOn(currentPlatformCeilingStore(), "recordHits")
            .mockRejectedValue(new Error("down")),
        0,
      ],
    ];

    for (const [arrange, advanceMs] of scenarios) {
      vi.restoreAllMocks();
      for (const method of ["error", "warn", "log", "info", "debug"] as const) {
        vi.spyOn(console, method).mockImplementation(() => undefined);
      }
      arrange();
      const pending = route.POST(availabilityPost("freshname"));
      await vi.advanceTimersByTimeAsync(advanceMs);
      await pending;

      expect(vi.getTimerCount()).toBe(0);
    }
  });

  it("answers 503 and not a failure when the limiter's store cannot even be asked for", async () => {
    const instance = await import(
      "@/lib/server/rate-limit/platform-rate-limit-store-instance"
    );
    vi.spyOn(instance, "getPlatformRateLimitStore").mockImplementation(() => {
      throw new Error(`no store ${SECRET}`);
    });
    const spies = spyOnEveryStore();

    const response = await route.POST(availabilityPost("freshname"));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: "unavailable" });
    expect(spies.signUpRows).not.toHaveBeenCalled();
    expect(spies.directory).not.toHaveBeenCalled();
    expect(consoleLines()).not.toContain(SECRET);
  });

  it("pins the provisional deadline of a question at the plan's 2,000 ms", () => {
    expect(AVAILABILITY_QUESTION_DEADLINE_MS).toBe(2000);
  });
});

describe("the sixty-first request of an hour, and the failures that never allow", () => {
  it("never answers available when the platform's own ceiling and a failing store are both in play (property)", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.boolean(),
        fc.boolean(),
        fc.constantFrom("rejects", "never-answers", "answers"),
        async (storeFails, directoryFails, counter) => {
          vi.restoreAllMocks();
          // Every run asks from the one network block, whose hourly allowance would otherwise run out across the runs.
          freshPlatformCeilingStore();
          vi.useFakeTimers();
          for (const method of [
            "error",
            "warn",
            "log",
            "info",
            "debug",
          ] as const) {
            vi.spyOn(console, method).mockImplementation(() => undefined);
          }
          const world = currentSignUpWorld();
          if (storeFails)
            vi.spyOn(world.store, "isNameHeld").mockRejectedValue(
              new Error("down"),
            );
          if (directoryFails)
            vi.spyOn(world.liveNames, "holdsSlugOrHost").mockRejectedValue(
              new Error("down"),
            );
          if (counter === "rejects")
            vi.spyOn(
              currentPlatformCeilingStore(),
              "recordHits",
            ).mockRejectedValue(new Error("down"));
          if (counter === "never-answers")
            vi.spyOn(
              currentPlatformCeilingStore(),
              "recordHits",
            ).mockReturnValue(new Promise<never>(() => undefined));

          const pending = codeOf(availabilityPost("freshname"));
          await vi.advanceTimersByTimeAsync(30_000);
          const answer = await pending;
          vi.useRealTimers();

          const mustBeRefused =
            storeFails || directoryFails || counter !== "answers";
          expect(answer.status_word === "available").toBe(!mustBeRefused);
          if (mustBeRefused) expect(answer.status).toBe(503);
        },
      ),
      { numRuns: 30, seed: 20_261_226 },
    );
  });

  it("tells a wait of whole seconds inside the hour, and takes requests again once the hour has passed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const startedAtMs = Date.UTC(2026, 11, 25, 12, 30);
    vi.setSystemTime(startedAtMs);
    const figure = SIGNUP_AVAILABILITY_BY_BLOCK_CEILING.figure;
    for (let hit = 0; hit < figure; hit += 1) {
      await route.POST(availabilityPost("freshname"));
    }

    const refused = await route.POST(availabilityPost("freshname"));
    vi.setSystemTime(startedAtMs + HOUR_MS);
    const later = await route.POST(availabilityPost("freshname"));

    expect(refused.status).toBe(429);
    const wait = refused.headers.get("retry-after") ?? "";
    expect(wait).toMatch(/^[1-9][0-9]*$/);
    expect(Number(wait)).toBeLessThanOrEqual(HOUR_MS / 1000);
    expect(later.status).toBe(200);
  });

  it.each([
    ["an address that is not one", "not an address"],
    ["an empty header", ""],
    [
      "a thousand addresses",
      Array.from({ length: 1000 }, () => "10.0.0.1").join(", "),
    ],
    ["an IPv6 address with a zone", "fe80::1%eth0"],
    ["an IPv4-mapped IPv6 address", "::ffff:10.0.0.1"],
    ["a value with the secret in it", `10.0.0.1, ${SECRET}`],
  ])(
    "a forwarded-for of %s is answered by a code, never by a failure or a leak",
    async (_name, value) => {
      vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");

      const response = await route.POST(
        availabilityPost("freshname", {
          headers: { "x-forwarded-for": value },
        }),
      );
      const text = await response.text();

      expect([200, 429, 503]).toContain(response.status);
      expect(text).not.toContain(SECRET);
      expect(JSON.parse(text)).toHaveProperty("status");
      expect(consoleLines()).not.toContain(SECRET);
    },
  );

  it("counts every address of one network block in one bucket, and a second block in its own", async () => {
    vi.stubEnv("CLIENT_NETWORK_SOURCE", "vercel");
    const counter = vi.spyOn(currentPlatformCeilingStore(), "recordHits");
    const from = (address: string) =>
      availabilityPost("freshname", {
        headers: { "x-forwarded-for": address },
      });

    await route.POST(from("203.0.113.5"));
    await route.POST(from("203.0.113.200"));
    await route.POST(from("198.51.100.5"));

    const keys = counter.mock.calls.map(([buckets]) => buckets[0]?.key);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });
});

describe("what a line or a body may carry", () => {
  const SLUGS = [
    "freshname",
    "acme-kitchens",
    "zzportal",
    SECRET.toLowerCase(),
    "a".repeat(40),
  ];

  it("holds no slug, host, secret or database address in any line or body, over answers of every kind", async () => {
    const world = currentSignUpWorld();
    vi.spyOn(world.store, "isNameHeld").mockRejectedValueOnce(
      new Error(`row ${SECRET}`),
    );
    vi.spyOn(world.liveNames, "holdsSlugOrHost").mockRejectedValue(
      new Error(`directory ${SECRET} ${APPLICATION_DATABASE}`),
    );
    const seen: string[] = [];

    for (const slug of SLUGS) {
      const response = await route.POST(availabilityPost(slug));
      seen.push(JSON.stringify([...response.headers]), await response.text());
    }

    const everything = seen.join(" ") + consoleLines();
    for (const forbidden of [
      SECRET,
      ...SLUGS,
      TENANT_APEX,
      SIGNUP_HOST,
      "database.surface.invalid",
      "00".repeat(32),
    ]) {
      expect(everything, forbidden).not.toContain(forbidden);
    }
  });

  it("writes a hook's line from three fields and survives any fact it is handed", () => {
    const hostile: unknown[] = [
      undefined,
      null,
      7,
      "text",
      new Proxy(
        {},
        {
          get: () => {
            throw new Error("trap");
          },
          has: () => {
            throw new Error("trap");
          },
          ownKeys: () => {
            throw new Error("trap");
          },
        },
      ),
      Object.freeze({
        stage: "draw",
        errorType: "NeonDbError",
        sqlState: "42501",
        message: SECRET,
      }),
      Object.assign(Object.create(null) as object, {
        stage: "send",
        errorType: "X",
        sqlState: undefined,
        token: SECRET,
      }),
    ];
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    for (const fact of hostile) {
      expect(() => {
        writeProvisioningAttemptFailure(fact as never);
      }).not.toThrow();
    }

    expect(JSON.stringify(error.mock.calls)).not.toContain(SECRET);
  });

  it("writes the platform-host line with no field, whatever the store hands the hook", () => {
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const hook = writePlatformHostLinkReachedProvisioning as (
      ...argumentsOfAnyKind: unknown[]
    ) => void;

    hook({ token: SECRET }, SECRET, new Error(SECRET));

    expect(error.mock.calls).toEqual([
      ["[signup]", { event: "platform-host-link-reached-provisioning" }],
    ]);
  });

  it.each([undefined, null, 7, "event", { event: 7 }, []])(
    "writes nothing, and does not throw, for the line %j",
    (line) => {
      const error = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);

      expect(() => {
        writeSignUpLine(line as unknown as SignUpLine);
      }).not.toThrow();

      expect(error).not.toHaveBeenCalled();
    },
  );
});

describe("the wiring module over a fresh copy of itself", () => {
  const built = { signUps: 0, liveNames: 0 };
  const failures = { signUps: 0, liveNames: 0 };
  const directory = { holdsEveryName: false };
  const provisioningOptions: unknown[] = [];
  type ServicesModule = typeof import("@/lib/server/signup/signup-services");
  type RouteModule = typeof import("@/app/api/signup/availability/route");

  async function freshModules(): Promise<{
    services: ServicesModule;
    fresh: RouteModule;
  }> {
    built.signUps = 0;
    built.liveNames = 0;
    vi.resetModules();
    vi.doMock("@lemnaria/persistence", async (importOriginal) => ({
      ...(await importOriginal<object>()),
      NeonPublicSignUpStore: vi.fn(function Store(this: object) {
        if (failures.signUps > 0) {
          failures.signUps -= 1;
          throw new Error(`the store cannot be made ${SECRET}`);
        }
        built.signUps += 1;
        Object.assign(this, { isNameHeld: () => Promise.resolve(false) });
      }),
      NeonLiveNameDirectory: vi.fn(function Directory(this: object) {
        if (failures.liveNames > 0) {
          failures.liveNames -= 1;
          throw new Error(`the directory cannot be made ${SECRET}`);
        }
        built.liveNames += 1;
        Object.assign(this, {
          holdsSlugOrHost: () => Promise.resolve(directory.holdsEveryName),
        });
      }),
      NeonProvisioningStore: vi.fn(function Provisioning(
        this: object,
        options: unknown,
      ) {
        provisioningOptions.push(options);
      }),
    }));
    vi.doUnmock("@/lib/server/signup/signup-services");
    const services = await import("@/lib/server/signup/signup-services");
    const fresh = await import("@/app/api/signup/availability/route");
    return { services, fresh };
  }

  beforeEach(() => {
    failures.signUps = 0;
    failures.liveNames = 0;
    directory.holdsEveryName = false;
    provisioningOptions.length = 0;
  });

  afterEach(() => {
    vi.doUnmock("@lemnaria/persistence");
    vi.resetModules();
  });

  it("builds nothing when the route is imported, and nothing for a request the surface turns away", async () => {
    const { fresh } = await freshModules();
    expect(built).toEqual({ signUps: 0, liveNames: 0 });

    vi.stubEnv("PROVISIONING_DATABASE_URL", ANOTHER_DATABASE);
    await fresh.POST(availabilityPost("freshname"));
    await fresh.POST(availabilityPost("freshname", { host: TENANT_HOST }));

    expect(built).toEqual({ signUps: 0, liveNames: 0 });
  });

  it("builds nothing in any of the 107 combinations that are off, and each store once in the one that is on", async () => {
    const { fresh } = await freshModules();
    const hostSources: (string | undefined)[] = [
      undefined,
      "host",
      "forwarded",
    ];
    const signUpHosts: (string | undefined)[] = [
      undefined,
      "",
      "Sign Up.example",
      SIGNUP_HOST,
    ];
    const apexes: (string | undefined)[] = [undefined, "single", TENANT_APEX];
    const connections: (string | undefined)[] = [
      PROVISIONING_DATABASE,
      undefined,
      ANOTHER_DATABASE,
    ];
    let combinations = 0;

    for (const source of hostSources)
      for (const signUpHost of signUpHosts)
        for (const apex of apexes)
          for (const connection of connections) {
            combinations += 1;
            vi.stubEnv("TRUSTED_HOST_SOURCE", source);
            vi.stubEnv("PLATFORM_SIGNUP_HOST", signUpHost);
            vi.stubEnv("TENANT_APEX", apex);
            vi.stubEnv("PROVISIONING_DATABASE_URL", connection);
            const isOn =
              source === "host" &&
              signUpHost === SIGNUP_HOST &&
              apex === TENANT_APEX &&
              connection === PROVISIONING_DATABASE;
            const before = built.signUps + built.liveNames;

            await fresh.POST(availabilityPost("freshname"));

            if (!isOn)
              expect(
                built.signUps + built.liveNames,
                [source, signUpHost, apex, connection].join(" | "),
              ).toBe(before);
          }

    expect(combinations).toBe(108);
    expect(built).toEqual({ signUps: 1, liveNames: 1 });
  });

  it("does not keep a directory that failed to be made: the first request is unanswerable, the next is answered", async () => {
    const { fresh } = await freshModules();
    failures.liveNames = 1;

    const first = await fresh.POST(availabilityPost("freshname"));
    const second = await fresh.POST(availabilityPost("freshname"));

    expect(first.status).toBe(503);
    expect(await first.json()).toEqual({ status: "unanswerable" });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ status: "available" });
    expect(consoleLines()).not.toContain(SECRET);
  });

  it("lets a store that cannot be made fail only its own question: the directory still names a taken name", async () => {
    const { fresh, services } = await freshModules();
    failures.signUps = 1;
    directory.holdsEveryName = true;

    const answered = await fresh.POST(availabilityPost("freshname"));

    expect(await answered.json()).toEqual({ status: "taken" });
    expect(() => services.getSignUpServices().signUps).not.toThrow();
  });

  it("writes one line for each setting that is wrong, once for the process however often it is read, and never a value", async () => {
    const { services, fresh } = await freshModules();
    vi.stubEnv("TRUSTED_HOST_SOURCE", `forwarded ${SECRET}`);
    vi.stubEnv("PLATFORM_SIGNUP_HOST", `${SECRET} Host`);
    vi.stubEnv("TENANT_APEX", SECRET);
    vi.stubEnv("PROVISIONING_DATABASE_URL", `postgres://u:${SECRET}@h/other`);
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);

    for (let read = 0; read < 4; read += 1) {
      services.readSignUpSurface();
      await fresh.POST(availabilityPost("freshname"));
      await fresh.POST(availabilityPost("freshname", { host: TENANT_HOST }));
    }

    expect(error.mock.calls).toEqual([
      [
        "[signup]",
        { event: "surface-misconfigured", variable: "TRUSTED_HOST_SOURCE" },
      ],
      [
        "[signup]",
        { event: "surface-misconfigured", variable: "PLATFORM_SIGNUP_HOST" },
      ],
      ["[signup]", { event: "surface-misconfigured", variable: "TENANT_APEX" }],
      [
        "[signup]",
        {
          event: "surface-misconfigured",
          variable: "PROVISIONING_DATABASE_URL and DATABASE_URL",
        },
      ],
    ]);
    expect(JSON.stringify(error.mock.calls)).not.toContain(SECRET);
  });

  it("names, over all 108 combinations, exactly the settings that are wrong and each once in the process", async () => {
    const { services } = await freshModules();
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const seen = new Set<string>();
    const cases = {
      hostSource: [
        [undefined, []],
        ["host", []],
        ["forwarded", ["TRUSTED_HOST_SOURCE"]],
      ],
      signUpHost: [
        [undefined, []],
        ["", ["PLATFORM_SIGNUP_HOST"]],
        ["Sign Up.example", ["PLATFORM_SIGNUP_HOST"]],
        [SIGNUP_HOST, []],
      ],
      apex: [
        [undefined, []],
        ["single", ["TENANT_APEX"]],
        [TENANT_APEX, []],
      ],
      connection: [
        [PROVISIONING_DATABASE, []],
        [undefined, []],
        [ANOTHER_DATABASE, ["PROVISIONING_DATABASE_URL and DATABASE_URL"]],
      ],
    } as const;

    for (const [source, sourceWrong] of cases.hostSource)
      for (const [signUpHost, hostWrong] of cases.signUpHost)
        for (const [apex, apexWrong] of cases.apex)
          for (const [connection, connectionWrong] of cases.connection) {
            vi.stubEnv("TRUSTED_HOST_SOURCE", source);
            vi.stubEnv("PLATFORM_SIGNUP_HOST", signUpHost);
            vi.stubEnv("TENANT_APEX", apex);
            vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE);
            vi.stubEnv("PROVISIONING_DATABASE_URL", connection);
            const wrong = [
              ...sourceWrong,
              ...hostWrong,
              ...apexWrong,
              ...connectionWrong,
            ] as string[];
            const expectedNew = wrong.filter((variable) => !seen.has(variable));
            error.mockClear();

            const surface = services.readSignUpSurface();

            expect(surface.kind === "on").toBe(
              source === "host" &&
                signUpHost === SIGNUP_HOST &&
                apex === TENANT_APEX &&
                connection === PROVISIONING_DATABASE,
            );
            expect(
              error.mock.calls.map(
                ([, fields]) => (fields as { variable: string }).variable,
              ),
            ).toEqual(expectedNew);
            for (const variable of wrong) seen.add(variable);
          }

    expect(seen.size).toBe(4);
  });

  it("hands the hooks it wires no more than a fact's three fields and no line more than its own", async () => {
    const { services } = await freshModules();
    vi.stubEnv("DATABASE_URL", APPLICATION_DATABASE);
    stubSignUpSurfaceOn();
    void services.getSignUpServices().provisioning;
    const [options] = provisioningOptions as [
      {
        onAttemptFailure(fact: unknown): void;
        onPlatformHostLink(...argumentsOfAnyKind: unknown[]): void;
      },
    ];
    const error = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    options.onAttemptFailure({
      stage: "draw",
      errorType: "NeonDbError",
      sqlState: "23505",
      message: SECRET,
      cause: new Error(SECRET),
    });
    options.onPlatformHostLink(SECRET);

    expect(error.mock.calls).toEqual([
      [
        "[signup]",
        {
          event: "provisioning-attempt-failed",
          stage: "draw",
          errorType: "NeonDbError",
          sqlState: "23505",
        },
      ],
      ["[signup]", { event: "platform-host-link-reached-provisioning" }],
    ]);
  });
});
