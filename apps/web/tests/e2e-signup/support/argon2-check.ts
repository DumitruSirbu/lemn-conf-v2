import { argon2, timingSafeEqual } from "node:crypto";

// Whether a stored PHC string (`$argon2id$v=19$m=…,t=…,p=…$salt$tag`, standard base64 without padding) was made from a
// password. It is the verification half of the server's own hash format, written again here because the server's module
// is `server-only` and cannot be loaded by the runner; the shape it reads is the one `password-hash.ts` writes.

const PHC =
  /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

export async function isHashOf(
  storedHash: string,
  password: string,
): Promise<boolean> {
  const parsed = PHC.exec(storedHash);
  if (parsed === null) return false;
  const [, memory, passes, parallelism, salt, tag] = parsed;
  const expected = Buffer.from(tag ?? "", "base64");
  const derived = await deriveTag({
    password,
    salt: Buffer.from(salt ?? "", "base64"),
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    tagLength: expected.length,
  });
  return (
    derived.length === expected.length && timingSafeEqual(derived, expected)
  );
}

interface DerivationRequest {
  readonly password: string;
  readonly salt: Buffer;
  readonly memory: number;
  readonly passes: number;
  readonly parallelism: number;
  readonly tagLength: number;
}

function deriveTag(request: DerivationRequest): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      "argon2id",
      {
        message: request.password.normalize("NFKC"),
        nonce: request.salt,
        memory: request.memory,
        passes: request.passes,
        parallelism: request.parallelism,
        tagLength: request.tagLength,
      },
      (error, tag) => {
        if (error === null) resolve(tag);
        else reject(error);
      },
    );
  });
}
