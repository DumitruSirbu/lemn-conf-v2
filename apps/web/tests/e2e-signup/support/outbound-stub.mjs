// Loaded into the `next start` server alone, by `--import`, so that the run reaches no network but the database:
// Cloudflare's siteverify and the breached-password range are answered here, and a request to any other host, by `fetch`
// or by `node:http` and `node:https`, is refused with the host's name and nothing else. The database's own hosts are the
// two the connection variables name (read here, never printed) and Neon's regional API host, which the driver's HTTP
// queries go to. Siteverify is answered as success only for the secret the server was configured with and the one token
// the page's challenge double hands out (`E2E_CHALLENGE_TOKEN`), so a server that sent another, or none, fails the run.

/* global URL, Response */

import http from "node:http";
import https from "node:https";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const BREACH_HOST = "api.pwnedpasswords.com";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
/** The driver's HTTP endpoint is Neon's own API host for the region, not the host the connection string names. */
const NEON_API_HOST = /^api\.[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech$/;

const databaseHosts = new Set(
  ["DATABASE_URL", "PROVISIONING_DATABASE_URL"]
    .map((name) => hostnameOf(process.env[name]))
    .filter((host) => host !== undefined),
);

const realFetch = globalThis.fetch;

globalThis.fetch = function fetchOfTheRun(input, init) {
  const url = new URL(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url,
  );
  if (url.href.startsWith(SITEVERIFY)) {
    return Promise.resolve(answerOfSiteverify(init));
  }
  if (url.hostname === BREACH_HOST) {
    return Promise.resolve(new Response("", { status: 200 }));
  }
  if (isAllowedHost(url.hostname)) return realFetch(input, init);
  return Promise.reject(new TypeError(refusalOf(url.hostname)));
};

for (const module of [http, https]) {
  for (const name of ["request", "get"]) {
    const real = module[name];
    module[name] = function requestOfTheRun(...args) {
      const host = hostOfRequest(args);
      if (!isAllowedHost(host)) throw new TypeError(refusalOf(host));
      return real.apply(this, args);
    };
  }
}

console.error(
  "[e2e-stub] loaded: siteverify and the breach range are answered here",
);

/** Success only for the configured secret and the double's token; anything else is what Cloudflare would say of it. */
function answerOfSiteverify(init) {
  const sent = parsedBody(init?.body);
  const secret = process.env.TURNSTILE_SECRET_KEY;
  const isExpected =
    secret !== undefined &&
    secret !== "" &&
    sent?.secret === secret &&
    sent?.response === process.env.E2E_CHALLENGE_TOKEN &&
    process.env.E2E_CHALLENGE_TOKEN !== undefined;
  return Response.json(
    isExpected
      ? { success: true, hostname: "example.com" }
      : { success: false, "error-codes": ["invalid-input-response"] },
  );
}

function parsedBody(body) {
  try {
    return typeof body === "string" ? JSON.parse(body) : undefined;
  } catch {
    return undefined;
  }
}

function isAllowedHost(host) {
  return (
    LOOPBACK.has(host) || databaseHosts.has(host) || NEON_API_HOST.test(host)
  );
}

function refusalOf(host) {
  const refusal = `the sign-up run refuses a request to ${host}`;
  console.error(`[e2e-stub] ${refusal}`);
  return refusal;
}

/** The host a `node:http` call names, whichever of its forms it is called in: a URL, a string, or options. */
function hostOfRequest([first, second]) {
  if (typeof first === "string") return hostnameOf(first) ?? first;
  if (first instanceof URL) return first.hostname;
  const options = first ?? second ?? {};
  return String(options.hostname ?? options.host ?? "localhost").replace(
    /:\d+$/,
    "",
  );
}

function hostnameOf(value) {
  try {
    return value === undefined ? undefined : new URL(value).hostname;
  } catch {
    return undefined;
  }
}
