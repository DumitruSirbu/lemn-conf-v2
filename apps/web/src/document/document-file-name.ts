// The name the downloaded PDF has. It names the kind of file and the day it was made and nothing else: never the design's
// id or its address, which would put the private link into a downloads folder and a file picker.
import type { AppLocale } from "@/i18n/routing";

const FILE_STEM_OF: Readonly<Record<AppLocale, string>> = {
  ro: "bucatarie",
  ru: "kuhnya",
};

/** `bucatarie-2026-12-27.pdf` in Romanian, `kuhnya-2026-12-27.pdf` in Russian: ASCII, with the date as the customer's
 *  own clock reads it, so a kitchen made on the evening of the 27th is not dated the 28th. */
export function documentFileName(locale: AppLocale, date: Date): string {
  return `${FILE_STEM_OF[locale]}-${localIsoDate(date)}.pdf`;
}

function localIsoDate(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
