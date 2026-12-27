"use client";

import { hasLocale, useLocale } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";

import { useContent } from "@/i18n/use-content";
import { routing } from "@/i18n/routing";
import { useWholeKitchenCatalogue } from "@/price/price-book-provider";
import { MissingConsumerCatalogueError } from "@/review/use-document-review";
import { useConfiguratorStore } from "@/store/configurator-store";

import { buildKitchenPdf } from "./build-kitchen-pdf";

export type KitchenPdfState =
  | { readonly kind: "idle" }
  | { readonly kind: "preparing" }
  | {
      readonly kind: "ready";
      readonly url: string;
      readonly fileName: string;
    }
  | { readonly kind: "failed" };

export interface KitchenPdf {
  readonly state: KitchenPdfState;
  /** Starts a build. Does nothing while one is running or after the page is left. */
  readonly build: () => void;
}

const IDLE: KitchenPdfState = { kind: "idle" };

/**
 * The PDF of the kitchen on screen, one build at a time. A build reads the store's design once, at the press. Its link
 * stands for that design alone: if the design (or the language) changes afterwards, the link is withdrawn and the button
 * returns, so an old file never passes for the new kitchen. The link's address is revoked when it is withdrawn, when a
 * build starts again and when the page is left, and a build that finishes after the page is left makes no address.
 */
export function useKitchenPdf(organizationName: string): KitchenPdf {
  const content = useContent();
  const catalogue = useWholeKitchenCatalogue();
  const locale = useLocale();
  const design = useConfiguratorStore((store) => store.design);
  const [state, setState] = useState<KitchenPdfState>(IDLE);
  const session = usePdfSession();

  const withdraw = useCallback(() => {
    session.revokeLink();
    setState(IDLE);
  }, [session]);

  useEffect(() => {
    if (state.kind === "ready" && !session.isLinkFor(design, locale)) {
      withdraw();
    }
  }, [state, design, locale, session, withdraw]);

  const build = useCallback(() => {
    if (catalogue === undefined) throw new MissingConsumerCatalogueError();
    if (!hasLocale(routing.locales, locale)) return;
    const signal = session.begin();
    if (signal === undefined) return;
    session.revokeLink();
    setState({ kind: "preparing" });
    const { design: pressed, catalog } = useConfiguratorStore.getState();
    buildKitchenPdf({
      design: pressed,
      catalog,
      catalogue,
      content,
      locale,
      organizationName,
      signal,
    })
      .then(({ blob, fileName }) => {
        if (signal.aborted) return;
        const isStale = useConfiguratorStore.getState().design !== pressed;
        setState(
          isStale ? IDLE : session.publish({ blob, fileName, pressed, locale }),
        );
      })
      .catch(() => {
        if (!signal.aborted) setState({ kind: "failed" });
      })
      .finally(session.end);
  }, [catalogue, content, locale, organizationName, session]);

  return { state, build };
}

interface PublishedLink {
  readonly blob: Blob;
  readonly fileName: string;
  readonly pressed: object;
  readonly locale: string;
}

interface PdfSession {
  /** A signal for a new build, or `undefined` when one is running or the page is gone. */
  readonly begin: () => AbortSignal | undefined;
  readonly end: () => void;
  readonly publish: (link: PublishedLink) => KitchenPdfState;
  readonly revokeLink: () => void;
  readonly isLinkFor: (design: object, locale: string) => boolean;
}

/** What outlives a render: the build in flight, its signal (aborted on unmount) and the one address handed out. */
function usePdfSession(): PdfSession {
  const controller = useRef<AbortController | null>(null);
  const isBuilding = useRef(false);
  const link = useRef<{
    url: string;
    design: object;
    locale: string;
  } | null>(null);

  const revokeLink = useCallback(() => {
    if (link.current !== null) URL.revokeObjectURL(link.current.url);
    link.current = null;
  }, []);

  useEffect(() => {
    const own = new AbortController();
    controller.current = own;
    return () => {
      own.abort();
      revokeLink();
    };
  }, [revokeLink]);

  return useRef<PdfSession>({
    begin: () => {
      const signal = controller.current?.signal;
      if (signal === undefined || signal.aborted || isBuilding.current) {
        return undefined;
      }
      isBuilding.current = true;
      return signal;
    },
    end: () => {
      isBuilding.current = false;
    },
    publish: ({ blob, fileName, pressed, locale }) => {
      const url = URL.createObjectURL(blob);
      link.current = { url, design: pressed, locale };
      return { kind: "ready", url, fileName };
    },
    revokeLink,
    isLinkFor: (design, locale) =>
      link.current?.design === design && link.current.locale === locale,
  }).current;
}
