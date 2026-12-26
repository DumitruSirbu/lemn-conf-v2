import { request } from "node:https";

import { FRONT_PORT } from "../servers";

// A request to the front with a `Host` of the spec's choosing, from Node and not from the browser: Chromium's
// `--host-resolver-rules` does not reach Playwright's own request client, and a plain request shows the status, the
// headers and the body of a path exactly as the server answered, with no script to run on it.

export interface RawAnswer {
  readonly status: number;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

export interface RawRequest {
  readonly hostHeader: string;
  readonly path: string;
  readonly method?: "GET" | "HEAD" | "POST";
}

export function rawRequest({
  hostHeader,
  path,
  method = "GET",
}: RawRequest): Promise<RawAnswer> {
  return new Promise((resolve, reject) => {
    const outgoing = request(
      {
        host: "127.0.0.1",
        port: FRONT_PORT,
        path,
        method,
        headers: { host: hostHeader },
        rejectUnauthorized: false,
      },
      (answer) => {
        const chunks: Buffer[] = [];
        answer.on("data", (chunk: Buffer) => chunks.push(chunk));
        answer.on("end", () => {
          resolve({
            status: answer.statusCode ?? 0,
            headers: answer.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    outgoing.on("error", reject);
    outgoing.end();
  });
}
