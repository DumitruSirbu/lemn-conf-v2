// The https front of the sign-up run (W5 plan, section 9): the enforced policy carries `upgrade-insecure-requests`, so a
// page served over plain http on a non-loopback name never starts, and a browser sends no `Sec-Fetch-Site` for a
// policy-bypassed page, so every POST would answer 403. The front serves the same `next start` over https with a
// certificate made here, at start, by `openssl`, into a directory that is read and removed before the first request: no
// key is committed and none stays on disk. It keeps `Host` as the browser sent it and adds only `x-forwarded-proto`.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

const frontPort = Number(process.env.E2E_SIGNUP_FRONT_PORT);
const nextPort = Number(process.env.E2E_SIGNUP_NEXT_PORT);
if (!Number.isInteger(frontPort) || !Number.isInteger(nextPort)) {
  throw new Error(
    "E2E_SIGNUP_FRONT_PORT and E2E_SIGNUP_NEXT_PORT must name the two ports",
  );
}

const credentials = makeCertificate();

const front = https.createServer(credentials, (request, response) => {
  const upstream = http.request(
    {
      // The name the server is bound to: bound to an address instead, Next takes its own rewrites for another site's.
      host: "localhost",
      port: nextPort,
      path: request.url,
      method: request.method,
      headers: { ...request.headers, "x-forwarded-proto": "https" },
    },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    },
  );
  upstream.on("error", () => {
    response.writeHead(502).end();
  });
  request.pipe(upstream);
});

front.listen(frontPort, "127.0.0.1");

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    front.close();
    front.closeAllConnections();
    process.exit(0);
  });
}

function makeCertificate() {
  const directory = mkdtempSync(join(tmpdir(), "lemnaria-e2e-signup-"));
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        join(directory, "key.pem"),
        "-out",
        join(directory, "cert.pem"),
        "-days",
        "1",
        "-subj",
        "/CN=lemnaria-e2e.test",
        "-addext",
        "subjectAltName=DNS:lemnaria-e2e.test,DNS:*.lemnaria-e2e.test",
      ],
      { stdio: "ignore" },
    );
    return {
      key: readFileSync(join(directory, "key.pem")),
      cert: readFileSync(join(directory, "cert.pem")),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
