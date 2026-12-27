"use client";

import { projectDesignForDisplay } from "@lemnaria/configurator-domain";
import { useMemo } from "react";

import { useContent } from "@/i18n/use-content";
import { useWholeKitchenCatalogue } from "@/price/price-book-provider";
import { useConfiguratorStore } from "@/store/configurator-store";

import {
  describeDocumentReview,
  type DocumentReview,
} from "./document-review-model";

/** A consumer organization's page was mounted without the catalogue its wrapper hands down: a defect, never a state. */
export class MissingConsumerCatalogueError extends Error {
  constructor() {
    super(
      "A review in PDF mode needs the consumer catalogue, and the page's wrapper supplied none",
    );
    this.name = "MissingConsumerCatalogueError";
  }
}

/**
 * The review of a customer who is shown no price, from one render's read of the store. It is the other half of
 * `useReview` and never calls it: nothing here prices the design, reads the book or reads availability, so the answer
 * is the same with a book and without one. A screen picks one of the two hooks by the review mode, in the render
 * tree, so neither is ever called conditionally.
 */
export function useDocumentReview(): DocumentReview {
  const content = useContent();
  const design = useConfiguratorStore((state) => state.design);
  const catalog = useConfiguratorStore((state) => state.catalog);
  const catalogue = useWholeKitchenCatalogue();

  const groups = useMemo(
    () => projectDesignForDisplay(design, catalog),
    [design, catalog],
  );

  return useMemo(() => {
    if (catalogue === undefined) throw new MissingConsumerCatalogueError();
    return describeDocumentReview({
      content,
      design,
      groups,
      catalog,
      catalogue,
    });
  }, [content, design, groups, catalog, catalogue]);
}
