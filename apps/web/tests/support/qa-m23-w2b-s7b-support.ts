import type { AccountMailOrder } from "@/lib/server/account/queue-account-mail";

/** A token as the generator makes one: 43 URL-safe characters. */
export const A_TOKEN = "Zx9_-Zx9_-Zx9_-Zx9_-Zx9_-Zx9_-Zx9_-Zx9_-abc";

/** One order of every kind of account mail, to `recipient`, for an account of `locale`. */
export function ordersOfEveryKind(
  recipient: string,
  locale: string,
): AccountMailOrder[] {
  return [
    ...(
      [
        "confirm-email",
        "reset-password",
        "email-change",
        "email-changed",
      ] as const
    ).map(
      (kind): AccountMailOrder => ({
        kind,
        recipient,
        locale,
        token: A_TOKEN,
      }),
    ),
    {
      kind: "email-change-requested",
      recipient,
      locale,
      requestedAddress: "typed@typed.example",
    },
    ...(
      [
        "already-registered",
        "password-changed",
        "email-change-reverted",
        "email-change-address-in-use",
      ] as const
    ).map((kind): AccountMailOrder => ({ kind, recipient, locale })),
  ];
}

/** Every `http` or `https` origin a text names, in the order they appear: scheme and host, and nothing after. */
export function originsNamedIn(text: string): string[] {
  return [...text.matchAll(/https?:\/\/[^/\s"'<>)#?]+/g)].map(
    ([found]) => found,
  );
}

/** The language a piece of text is in, as far as these two are told apart: Cyrillic letters or none. */
export function languageOfWords(text: string): "ro" | "ru" {
  return /[\u0400-\u04ff]/.test(text) ? "ru" : "ro";
}
