import "server-only";

import type { AppLocale } from "@/i18n/routing";
import {
  escapedForMarkup,
  localeOfPath,
} from "@/lib/server/rate-limit/page-limit-page";
import roMessages from "@/messages/ro.json";
import ruMessages from "@/messages/ru.json";

// What a visitor of a suspended organization reads in place of its pages (M23 Q12). The words are the files' own, as the
// refused read's are: the request interceptor answers with them and asks no store. This module is reached from there by
// one dynamic import, so the message files load only for a host that is suspended.
const WORDS_OF_LOCALE: Readonly<
  Record<AppLocale, { readonly title: string; readonly body: string }>
> = {
  ro: {
    title: roMessages.designLoadError.suspendedTitle,
    body: roMessages.designLoadError.suspendedBody,
  },
  ru: {
    title: ruMessages.designLoadError.suspendedTitle,
    body: ruMessages.designLoadError.suspendedBody,
  },
};

const STYLE =
  "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;" +
  "background:#faf8f4;color:#231c15;font-family:system-ui,sans-serif;text-align:center}" +
  "main{max-width:28rem;padding:1.5rem}h1{margin:0 0 1rem;font-size:1.5rem;line-height:1.25}" +
  "p{margin:0;color:#6b6055;line-height:1.5}";

/**
 * Two sentences in the language of the path, the default one for a path that names none. It gives no reason and names no
 * organization, loads nothing and runs no script.
 */
export function suspendedPageHtml(pathname: string): string {
  const locale = localeOfPath(pathname);
  const title = escapedForMarkup(WORDS_OF_LOCALE[locale].title);
  const body = escapedForMarkup(WORDS_OF_LOCALE[locale].body);
  return (
    `<!doctype html><html lang="${locale}"><head><meta charset="utf-8">` +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>${title}</title><style>${STYLE}</style></head>` +
    `<body><main><h1>${title}</h1><p>${body}</p></main></body></html>`
  );
}
