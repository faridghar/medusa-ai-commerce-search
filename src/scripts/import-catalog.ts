import type { ExecArgs } from "@medusajs/framework/types";
import { initialCatalogImportWorkflow } from "../workflows/catalog-import";

/**
 * AI Commerce Search - Bulk Catalog Import CLI Script
 *
 * Runs a bulk synchronization of the Medusa product catalog to Google Cloud
 * Retail API using Google's batch import (LRO), bypassing online 1-per-second
 * per-product rate limits.
 *
 * Usage:
 *   npx medusa exec ./node_modules/medusa-ai-commerce-search/dist/scripts/import-catalog.js
 */
export default async function importCatalog({ container }: ExecArgs) {
  let logger: any = console;
  try {
    logger = container.resolve("logger") || console;
  } catch {
    logger = console;
  }

  logger.info?.("[AI Commerce Search] Initializing Bulk Catalog Import...");

  try {
    const { result } = await initialCatalogImportWorkflow(container).run({
      input: { batchSize: 100 },
    });
    logger.info?.(`[AI Commerce Search] Bulk import completed successfully: ${JSON.stringify(result)}`);
  } catch (err: any) {
    logger.error?.(`[AI Commerce Search] Bulk import failed: ${err.message}`, err);
    throw err;
  }
}
