import { createTransport } from "nodemailer";

import type {
  MailTransport,
  MakeMailTransport,
} from "@/lib/server/mail/gmail-mail-sender";

/** One message as the library's own composer wrote it, and the envelope it would have been sent under. */
export interface ComposedMessage {
  readonly raw: string;
  readonly envelope: {
    readonly from: string | false;
    readonly to: readonly string[];
  };
}

/** What the stream transport answers: the whole message and its envelope. */
interface ComposedByTheLibrary {
  readonly message: Buffer;
  readonly envelope: ComposedMessage["envelope"];
}

/** The value, or a throw that names what the test expected to be there. */
export function present<Value>(value: Value | undefined): Value {
  if (value === undefined) throw new Error("expected a value, found none");
  return value;
}

export interface CapturingMaker {
  readonly makeTransport: MakeMailTransport;
  readonly composed: ComposedMessage[];
  /** What the adapter handed the library, before the library composed it. */
  readonly handedToLibrary: unknown[];
  /** How many transports the sender made: none, for a message it refused before the library. */
  readonly transportsMade: () => number;
}

/** The library's stream transport behind the adapter's own seam: the message is composed in full and no socket opens. */
export function capturingMaker(): CapturingMaker {
  const composed: ComposedMessage[] = [];
  const handedToLibrary: unknown[] = [];
  let made = 0;
  const makeTransport: MakeMailTransport = () => {
    made += 1;
    const stream = createTransport({ streamTransport: true, buffer: true });
    return {
      sendMail: async (options: never) => {
        handedToLibrary.push(options);
        const info = (await stream.sendMail(options)) as ComposedByTheLibrary;
        composed.push({
          raw: info.message.toString("utf8"),
          envelope: info.envelope,
        });
        return { accepted: [...info.envelope.to], rejected: [] };
      },
      close: () => undefined,
    } as unknown as MailTransport;
  };
  return {
    makeTransport,
    composed,
    handedToLibrary,
    transportsMade: () => made,
  };
}

export interface Header {
  readonly name: string;
  /** Unfolded: a folded line is joined by the single space the folding stands for. */
  readonly value: string;
}

/** The header block of a message as a reader unfolds it, in order, and the longest physical line of that block. */
export function headersOf(raw: string): {
  headers: Header[];
  longestHeaderLine: number;
} {
  const block = raw.split(/\r\n\r\n/)[0] ?? "";
  const lines = block.split("\r\n");
  const headers: Header[] = [];
  for (const line of lines) {
    if (/^[ \t]/.test(line) && headers.length > 0) {
      const last = present(headers.at(-1));
      headers[headers.length - 1] = {
        name: last.name,
        value: `${last.value} ${line.trim()}`,
      };
      continue;
    }
    const colon = line.indexOf(":");
    headers.push({
      name: line.slice(0, colon),
      value: line.slice(colon + 1).trim(),
    });
  }
  return {
    headers,
    longestHeaderLine: Math.max(
      ...lines.map((line) => Buffer.byteLength(line)),
    ),
  };
}

export function countOf(headers: readonly Header[], name: string): number {
  return headers.filter((header) => header.name.toLowerCase() === name).length;
}

export function valueOf(headers: readonly Header[], name: string): string {
  return (
    headers.find((header) => header.name.toLowerCase() === name)?.value ?? ""
  );
}

export interface Mailbox {
  /** What a reader shows as the name: strictly decoded, or leniently when `lenient` asks encoded words in quotes too. */
  readonly name: string | undefined;
  readonly address: string;
}

const ENCODED_WORD = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;

function decodedWord(encoding: string, payload: string): string {
  if (encoding.toUpperCase() === "B") {
    return Buffer.from(payload, "base64").toString("utf8");
  }
  const bytes: number[] = [];
  const text = payload.replace(/_/g, " ");
  for (let index = 0; index < text.length; index += 1) {
    const hex = text.slice(index + 1, index + 3);
    if (text.charAt(index) === "=" && /^[0-9A-F]{2}$/i.test(hex)) {
      bytes.push(Number.parseInt(hex, 16));
      index += 2;
    } else bytes.push(text.charCodeAt(index));
  }
  return Buffer.from(bytes).toString("utf8");
}

/** Every encoded word in `text` replaced by what it decodes to, as a reader that decodes them anywhere would show it. */
export function withEncodedWordsDecoded(text: string): string {
  return text
    .replace(/(\?=)\s+(=\?)/g, "$1$2")
    .replace(
      ENCODED_WORD,
      (_word, _charset: string, encoding: string, payload: string) =>
        decodedWord(encoding, payload),
    );
}

/**
 * A `From`, `To` or `Reply-To` value as one mailbox: `name <address>` or the bare address. The name is a quoted-string
 * (unescaped) or encoded words (decoded) or plain text. Anything else, a second mailbox or a trailing remainder,
 * throws, so a test that parses one mailbox cannot pass over two.
 */
export function mailboxOf(value: string, { lenient = false } = {}): Mailbox {
  const angled = /^(.*?)\s*<([^<>]*)>$/s.exec(value.trim());
  if (angled === null) {
    if (/[<>,;()"\s]/.test(value.trim())) {
      throw new Error(`not one mailbox: ${JSON.stringify(value)}`);
    }
    return { name: undefined, address: value.trim() };
  }
  const written = (angled[1] ?? "").trim();
  const address = angled[2] ?? "";
  if (/[,;]/.test(address) || /\s/.test(address)) {
    throw new Error("the address part holds a separator");
  }
  if (written === "") return { name: undefined, address };
  if (written.startsWith('"')) {
    if (!/^"(?:[^"\\]|\\.)*"$/s.test(written)) {
      throw new Error(
        `a quoted name that does not close: ${JSON.stringify(written)}`,
      );
    }
    const unquoted = written.slice(1, -1).replace(/\\(.)/gs, "$1");
    return {
      name: lenient ? withEncodedWordsDecoded(unquoted) : unquoted,
      address,
    };
  }
  if (written.startsWith("=?")) {
    return { name: withEncodedWordsDecoded(written), address };
  }
  if (/[",;<>()]/.test(written)) {
    throw new Error(
      `an unquoted name with a special: ${JSON.stringify(written)}`,
    );
  }
  return { name: written, address };
}
