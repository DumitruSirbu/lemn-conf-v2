// Loaded into the journey's `next start` server, by `--import`, after `tests/e2e-signup/support/outbound-stub.mjs`
// (which answers the breached-password range and refuses every host that is not the database's). This file adds what
// the journey needs and the sign-up run does not:
//  - siteverify is answered here, as success only for the configured secret and a token that names a host and an action
//    (`v1|<host>|<action>`), and the answer echoes both, so the server's own comparison of host and action decides;
//  - the real Gmail adapter is kept: its DNS answer for `smtp.gmail.com` is the machine itself and its TLS connection to
//    that name is redirected to the local double, while any other TLS connection is refused unless it is the database's;
//  - each asking of the directory's snapshot (the one read that tells the server which organizations are suspended) is
//    stamped to a file, start and end, with no content, so a spec can prove a status change was followed by a snapshot
//    read that began after it.

/* global URL, Response */

import dns from "node:dns";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";
import tls from "node:tls";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAIL_HOST = "smtp.gmail.com";
const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const NEON_API_HOST = /^api\.[a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech$/;
const MAIL_PORTS = new Set([465, 587]);

const doublePort = Number(process.env.E2E_JOURNEY_MAIL_PORT);
const eventsFile = process.env.E2E_JOURNEY_EVENTS_FILE;

const databaseHosts = new Set(
  ["DATABASE_URL", "PROVISIONING_DATABASE_URL"]
    .map((name) => hostnameOf(process.env[name]))
    .filter((host) => host !== undefined),
);

let snapshotReads = 0;

installFetch();
installDns();
installSockets();
syncBuiltinESMExports();
console.error("[e2e-journey] loaded");

function installFetch() {
  const earlier = globalThis.fetch;
  globalThis.fetch = async function fetchOfTheJourney(input, init) {
    const url = new URL(
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url,
    );
    if (url.href.startsWith(SITEVERIFY)) {
      return Response.json(answerOfSiteverify(init));
    }
    if (isDirectorySnapshot(url, init)) {
      snapshotReads += 1;
      const read = snapshotReads;
      stamp("snapshot-start", read);
      try {
        return await earlier(input, init);
      } finally {
        stamp("snapshot-end", read);
      }
    }
    return earlier(input, init);
  };
}

function answerOfSiteverify(init) {
  const sent = bodyOf(init?.body);
  const [version, hostname, action] = String(sent?.response ?? "").split("|");
  const isExpected =
    sent?.secret === process.env.TURNSTILE_SECRET_KEY &&
    version === "v1" &&
    hostname !== undefined &&
    hostname !== "" &&
    action !== undefined &&
    action !== "";
  return isExpected
    ? { success: true, hostname, action }
    : { success: false, "error-codes": ["invalid-input-response"] };
}

/** The database's one question that lists every organization's hosts and status: the snapshot, and not the miss path's
 *  single-host question (which names `asked.host`). */
function isDirectorySnapshot(url, init) {
  if (!databaseHosts.has(url.hostname) && !NEON_API_HOST.test(url.hostname)) {
    return false;
  }
  const body = init?.body;
  return (
    typeof body === "string" &&
    body.includes("organization_domains") &&
    body.includes("from organization") &&
    !body.includes("asked.host")
  );
}

function stamp(kind, read) {
  if (eventsFile === undefined) return;
  fs.appendFileSync(
    eventsFile,
    `${JSON.stringify({ kind, read, at: Date.now() })}\n`,
  );
}

function installDns() {
  const answerOfMail = (options) =>
    options?.all === true ? [{ address: "127.0.0.1", family: 4 }] : "127.0.0.1";
  const realLookup = dns.lookup;
  dns.lookup = function lookup(hostname, options, callback) {
    if (hostname !== MAIL_HOST) return realLookup.apply(this, arguments);
    const done = typeof options === "function" ? options : callback;
    const settings =
      typeof options === "object" && options !== null ? options : {};
    return process.nextTick(() =>
      settings.all === true
        ? done(null, answerOfMail(settings))
        : done(null, "127.0.0.1", 4),
    );
  };
  for (const name of ["resolve4", "resolve6", "resolve"]) {
    const real = dns[name];
    dns[name] = function resolve(hostname, ...rest) {
      if (hostname !== MAIL_HOST) return real.call(this, hostname, ...rest);
      const done = rest[rest.length - 1];
      return process.nextTick(() =>
        done(null, name === "resolve6" ? [] : ["127.0.0.1"]),
      );
    };
    const realPromise = dns.promises[name];
    dns.promises[name] = (hostname, ...rest) =>
      hostname === MAIL_HOST
        ? Promise.resolve(name === "resolve6" ? [] : ["127.0.0.1"])
        : realPromise.call(dns.promises, hostname, ...rest);
  }
  const realLookupPromise = dns.promises.lookup;
  dns.promises.lookup = (hostname, ...rest) =>
    hostname === MAIL_HOST
      ? Promise.resolve({ address: "127.0.0.1", family: 4 })
      : realLookupPromise.call(dns.promises, hostname, ...rest);
}

function installSockets() {
  const realTlsConnect = tls.connect;
  tls.connect = function connect(...args) {
    const { options, rest } = normalised(args);
    if (options.socket !== undefined) return realTlsConnect.apply(this, args);
    if (isMailConnection(options)) {
      return realTlsConnect.call(
        this,
        {
          ...options,
          host: "127.0.0.1",
          port: doublePort,
          servername: MAIL_HOST,
          rejectUnauthorized: false,
        },
        ...rest,
      );
    }
    const target = String(options.host ?? "localhost");
    if (
      !isAllowedHost(target) &&
      !isAllowedHost(String(options.servername ?? ""))
    ) {
      throw new Error(`the journey run refuses a TLS connection to ${target}`);
    }
    return realTlsConnect.apply(this, args);
  };
  const realNetConnect = net.connect;
  net.connect = net.createConnection = function connect(...args) {
    const { options } = normalised(args);
    if (MAIL_PORTS.has(Number(options.port)) || options.host === MAIL_HOST) {
      throw new Error(
        "the journey run refuses a plain connection to a mail port",
      );
    }
    return realNetConnect.apply(this, args);
  };
}

function isMailConnection(options) {
  return (
    options.host === MAIL_HOST ||
    options.servername === MAIL_HOST ||
    MAIL_PORTS.has(Number(options.port))
  );
}

/** `connect(options[, callback])` and `connect(port[, host][, options][, callback])` as one shape. */
function normalised(args) {
  if (typeof args[0] === "object" && args[0] !== null) {
    return { options: { ...args[0] }, rest: args.slice(1) };
  }
  const [port, host, ...rest] = args;
  if (typeof host === "object" && host !== null)
    return { options: { ...host, port }, rest };
  if (typeof host === "string") return { options: { port, host }, rest };
  return {
    options: { port },
    rest: [host, ...rest].filter((value) => value !== undefined),
  };
}

function isAllowedHost(host) {
  return (
    LOOPBACK.has(host) || databaseHosts.has(host) || NEON_API_HOST.test(host)
  );
}

function bodyOf(body) {
  try {
    return typeof body === "string" ? JSON.parse(body) : undefined;
  } catch {
    return undefined;
  }
}

function hostnameOf(value) {
  try {
    return value === undefined ? undefined : new URL(value).hostname;
  } catch {
    return undefined;
  }
}
