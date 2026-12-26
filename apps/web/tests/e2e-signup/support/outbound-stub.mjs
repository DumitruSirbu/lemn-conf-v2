// Loaded into the `next start` server alone, by `--import`, so that the run reaches no network but the database:
// Cloudflare's siteverify and the breached-password range are answered here, and a request to any other host is
// refused with the host's name and nothing else. The database's own hosts are the two the connection variables name
// (read here, never printed) and Neon's regional API host, which the driver's HTTP queries go to.

/* global URL, Response */

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const BREACH_HOST = "api.pwnedpasswords.com";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);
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
    return Promise.resolve(
      Response.json({ success: true, hostname: "example.com" }),
    );
  }
  if (url.hostname === BREACH_HOST) {
    return Promise.resolve(new Response("", { status: 200 }));
  }
  if (
    LOOPBACK.has(url.hostname) ||
    databaseHosts.has(url.hostname) ||
    NEON_API_HOST.test(url.hostname)
  ) {
    return realFetch(input, init);
  }
  const refusal = `the sign-up run refuses a request to ${url.hostname}`;
  console.error(`[e2e-stub] ${refusal}`);
  return Promise.reject(new TypeError(refusal));
};

console.error(
  "[e2e-stub] loaded: siteverify and the breach range are answered here",
);

function hostnameOf(value) {
  try {
    return value === undefined ? undefined : new URL(value).hostname;
  } catch {
    return undefined;
  }
}
