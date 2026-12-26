// A local double of Gmail's mail server for the journey run: a TLS SMTP listener that accepts any login, keeps every
// message in memory and delivers nothing anywhere, and a plain loopback door (`GET /messages`) through which a spec
// reads them. The messages hold a sign-up's link, so nothing is written to a file and nothing is printed. The
// certificate is made at start by `openssl` into a directory that is read and removed before the first connection.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import tls from "node:tls";

const smtpPort = Number(process.env.E2E_JOURNEY_MAIL_PORT);
const controlPort = Number(process.env.E2E_JOURNEY_MAIL_CONTROL_PORT);
if (!Number.isInteger(smtpPort) || !Number.isInteger(controlPort)) {
  throw new Error(
    "E2E_JOURNEY_MAIL_PORT and E2E_JOURNEY_MAIL_CONTROL_PORT must name the two ports",
  );
}

const MAIL_HOST = "smtp.gmail.com";
const messages = [];

const smtp = tls.createServer(makeCertificate(), serveConnection);
smtp.listen(smtpPort, "127.0.0.1");

const control = http.createServer((request, response) => {
  if (request.method !== "GET" || request.url !== "/messages") {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(messages));
});
control.listen(controlPort, "127.0.0.1");

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    smtp.close();
    control.close();
    process.exit(0);
  });
}

function makeCertificate() {
  const directory = mkdtempSync(join(tmpdir(), "lemnaria-e2e-journey-"));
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
        `/CN=${MAIL_HOST}`,
        "-addext",
        `subjectAltName=DNS:${MAIL_HOST}`,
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

function serveConnection(socket) {
  const session = {
    state: "command",
    buffer: "",
    login: undefined,
    envelope: { from: undefined, recipients: [] },
  };
  const send = (line) => socket.write(`${line}\r\n`);
  send(`220 ${MAIL_HOST} ESMTP journey-double`);
  socket.on("data", (chunk) => {
    session.buffer += chunk.toString("latin1");
    while (step(session, send)) {
      // each step consumes what it can; the loop ends when it needs more bytes
    }
  });
  socket.on("end", () => socket.end());
  socket.on("error", () => undefined);
}

/** Consumes one command (or the whole message in the data state); false when the buffer holds no complete one. */
function step(session, send) {
  if (session.state === "data") return stepOfData(session, send);
  const end = session.buffer.indexOf("\r\n");
  if (end < 0) return false;
  const line = session.buffer.slice(0, end);
  session.buffer = session.buffer.slice(end + 2);
  answerCommand(session, line, send);
  return true;
}

function stepOfData(session, send) {
  const end = session.buffer.indexOf("\r\n.\r\n");
  if (end < 0) return false;
  const raw = Buffer.from(session.buffer.slice(0, end), "latin1")
    .toString("utf8")
    .replace(/\r\n\.\./g, "\r\n.");
  session.buffer = session.buffer.slice(end + 5);
  session.state = "command";
  messages.push(recordOf(raw, session));
  session.envelope = { from: undefined, recipients: [] };
  send("250 2.0.0 OK queued");
  return true;
}

function answerCommand(session, line, send) {
  const command = line.toUpperCase();
  if (session.state === "login-user") {
    session.login = Buffer.from(line, "base64").toString("utf8");
    session.state = "login-password";
    send("334 UGFzc3dvcmQ6");
  } else if (session.state === "login-password") {
    session.state = "command";
    send("235 2.7.0 Accepted");
  } else if (command.startsWith("EHLO") || command.startsWith("HELO")) {
    send(`250-${MAIL_HOST}`);
    send("250-AUTH PLAIN LOGIN");
    send("250 8BITMIME");
  } else if (command.startsWith("AUTH PLAIN")) {
    const parts = Buffer.from(line.split(" ")[2] ?? "", "base64")
      .toString("utf8")
      .split("\0");
    session.login = parts[1];
    send("235 2.7.0 Accepted");
  } else if (command.startsWith("AUTH LOGIN")) {
    session.state = "login-user";
    send("334 VXNlcm5hbWU6");
  } else if (command.startsWith("MAIL FROM:")) {
    session.envelope.from = /<([^>]*)>/.exec(line)?.[1];
    send("250 2.1.0 OK");
  } else if (command.startsWith("RCPT TO:")) {
    session.envelope.recipients.push(/<([^>]*)>/.exec(line)?.[1]);
    send("250 2.1.5 OK");
  } else if (command === "DATA") {
    session.state = "data";
    send("354 go ahead");
  } else if (command === "QUIT") {
    send("221 2.0.0 bye");
  } else {
    send("250 OK");
  }
}

/** What a spec may ask of a message: the envelope, the decoded headers, and the plain and html bodies. */
function recordOf(raw, session) {
  const mime = parseMime(raw);
  const leaves = flatten(mime);
  const bodyOf = (type) =>
    leaves
      .filter((leaf) => (leaf.type ?? "").startsWith(type))
      .map((leaf) => leaf.text)
      .join("\n");
  return {
    login: session.login,
    envelopeFrom: session.envelope.from,
    recipients: session.envelope.recipients,
    headers: Object.fromEntries(
      Object.entries(mime.headers).map(([name, values]) => [
        name,
        values.map(decodeEncodedWords),
      ]),
    ),
    text: bodyOf("text/plain"),
    html: bodyOf("text/html"),
  };
}

function parseMime(raw) {
  const split = raw.indexOf("\r\n\r\n");
  const headers = parseHeaders(raw.slice(0, split));
  const body = raw.slice(split + 4);
  const contentType = headers["content-type"]?.[0] ?? "text/plain";
  const boundary = /boundary="?([^";]+)"?/i.exec(contentType)?.[1];
  if (contentType.toLowerCase().startsWith("multipart/") && boundary) {
    const parts = body
      .split(`--${boundary}`)
      .slice(1)
      .filter((part) => !part.startsWith("--"))
      .map((part) => parseMime(part.replace(/^\r\n/, "").replace(/\r\n$/, "")));
    return { headers, parts };
  }
  return {
    headers,
    type: contentType.toLowerCase(),
    text: decodeBody(body, headers["content-transfer-encoding"]?.[0]),
  };
}

function flatten(node, leaves = []) {
  if (node.parts) node.parts.forEach((part) => flatten(part, leaves));
  else leaves.push(node);
  return leaves;
}

function parseHeaders(block) {
  const headers = {};
  for (const line of block.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).toLowerCase();
    (headers[name] ??= []).push(line.slice(colon + 1).trim());
  }
  return headers;
}

function decodeBody(body, encoding) {
  const kind = (encoding ?? "").toLowerCase();
  if (kind === "base64") {
    return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
  }
  if (kind === "quoted-printable") return decodeQuotedPrintable(body);
  return body;
}

function decodeQuotedPrintable(body) {
  const joined = body.replace(/=\r?\n/g, "");
  const bytes = [];
  for (let at = 0; at < joined.length; at += 1) {
    const hex = joined.slice(at + 1, at + 3);
    if (joined[at] === "=" && /^[0-9A-Fa-f]{2}$/.test(hex)) {
      bytes.push(parseInt(hex, 16));
      at += 2;
    } else {
      bytes.push(...Buffer.from(joined[at], "utf8"));
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

function decodeEncodedWords(value) {
  return value
    .replace(/\?=\s+=\?/g, "?==?")
    .replace(
      /=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g,
      (_whole, charset, kind, text) => {
        const bytes =
          kind.toLowerCase() === "b"
            ? Buffer.from(text, "base64")
            : Buffer.from(
                text
                  .replace(/_/g, " ")
                  .replace(/=([0-9A-Fa-f]{2})/g, (_pair, hex) =>
                    String.fromCharCode(parseInt(hex, 16)),
                  ),
                "latin1",
              );
        return bytes.toString(
          charset.toLowerCase().includes("utf") ? "utf8" : "latin1",
        );
      },
    );
}
