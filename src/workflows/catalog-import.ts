import { createWorkflow, WorkflowResponse, createStep, StepResponse } from "@medusajs/framework/workflows-sdk";
import { Modules } from "@medusajs/framework/utils";

export interface CatalogImportStepInput {
  batchSize?: number;
}

const importCatalogStep = createStep(
  "import-catalog-step",
  async (input: CatalogImportStepInput | undefined, { container }) => {
    const searchService = container.resolve(Modules.SEARCH) as any;
    const query = container.resolve("query");
    let logger: any = console;
    try {
      logger = container.resolve("logger") || console;
    } catch {
      logger = console;
    }

    const batchSize = input?.batchSize || 100;
    let skip = 0;
    let hasMore = true;
    let totalImported = 0;

    logger.info?.(`[AI Commerce Search] Starting bulk catalog import (batchSize: ${batchSize})...`);

    while (hasMore) {
      const { data: products } = await query.graph({
        entity: "product",
        fields: [
          "id",
          "title",
          "handle",
          "description",
          "thumbnail",
          "images.url",
          "categories.name",
          "tags.value",
          "collection.title",
          "variants.*",
          "variants.options.value",
          "variants.options.option.title",
          "variants.prices.*",
        ],
        pagination: {
          take: batchSize,
          skip,
          order: { id: "ASC" },
        },
      });

      if (!products || products.length === 0) {
        hasMore = false;
        break;
      }

      if (typeof searchService.upsertDocuments === "function") {
        await searchService.upsertDocuments({ index: "product", documents: products });
      } else if (typeof searchService.addDocuments === "function") {
        await searchService.addDocuments("product", products, "products");
      }

      totalImported += products.length;
      logger.info?.(`[AI Commerce Search] Ingested ${totalImported} products into search catalog.`);

      if (products.length < batchSize) {
        hasMore = false;
      } else {
        skip += products.length;
      }
    }

    logger.info?.(`[AI Commerce Search] Bulk catalog import completed: ${totalImported} total products synced.`);
    return new StepResponse({ status: "completed", products: totalImported });
  }
);

export const initialCatalogImportWorkflow = createWorkflow(
  "initial-catalog-import",
  function (input?: CatalogImportStepInput) {
    const result = importCatalogStep(input);
    return new WorkflowResponse(result);
  }
);
