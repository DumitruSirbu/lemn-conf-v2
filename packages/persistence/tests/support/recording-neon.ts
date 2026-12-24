/** One statement a restore script built: its text with `?` where a value is bound, and the values in order. */
export interface RecordedStatement {
  readonly text: string;
  readonly values: readonly unknown[];
}

export type Reply = readonly Record<string, unknown>[];

/** What the context statement answers, in a transaction or out of one. */
const CONTEXT_REPLY: Reply = [{ set_config: "" }];

const CONTEXT_STATEMENT_START = "select set_config(";

/**
 * A statement as `@neondatabase/serverless` hands it back: nothing is sent when the tag is called, and the statement
 * runs only when it is awaited. `sql.transaction([...])` takes the statements without awaiting them.
 */
interface LazyStatement extends RecordedStatement {
  then(onFulfilled: (reply: Reply) => unknown): unknown;
}

export interface RecordingNeon {
  /** The tag, with the `transaction` function property the real driver has. */
  readonly sql: ((
    strings: TemplateStringsArray,
    ...values: unknown[]
  ) => LazyStatement) & {
    transaction: (statements: readonly LazyStatement[]) => Promise<Reply[]>;
  };
  /** The statements of each `sql.transaction([...])` call, in the order given, one entry per call. */
  readonly transactions: RecordedStatement[][];
  /** The statements that were awaited on their own, each of which the driver sends as an HTTP transaction of its own. */
  readonly bare: RecordedStatement[];
}

/**
 * A driver that records how statements are sent. Every statement other than a `set_config` answers the next of `replies`,
 * in the order the statements run, and a `set_config` answers one empty-text row without using a reply.
 */
export function recordingNeon(replies: readonly Reply[]): RecordingNeon {
  const transactions: RecordedStatement[][] = [];
  const bare: RecordedStatement[] = [];
  let answered = 0;

  function replyTo(statement: RecordedStatement): Reply {
    if (statement.text.startsWith(CONTEXT_STATEMENT_START)) {
      return CONTEXT_REPLY;
    }
    const reply = replies[answered] ?? [];
    answered += 1;
    return reply;
  }

  function lazyStatement(
    strings: TemplateStringsArray,
    values: unknown[],
  ): LazyStatement {
    const recorded: RecordedStatement = { text: strings.join("?"), values };
    return {
      ...recorded,
      then(onFulfilled) {
        bare.push(recorded);
        return Promise.resolve(replyTo(recorded)).then(onFulfilled);
      },
    };
  }

  const tag = (strings: TemplateStringsArray, ...values: unknown[]) =>
    lazyStatement(strings, values);
  const sql = Object.assign(tag, {
    transaction: (statements: readonly LazyStatement[]) => {
      const recorded = statements.map(({ text, values }) => ({ text, values }));
      transactions.push(recorded);
      return Promise.resolve(recorded.map(replyTo));
    },
  });
  return { sql, transactions, bare };
}
