import type { ExecArgs } from "@medusajs/framework/types";
import { initialCatalogImportWorkflow, executeCatalogImport } from "../workflows/catalog-import";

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
    return result;
  } catch (err: any) {
    const errMsg = err?.message || String(err);
    const isRollupError =
      errMsg.includes("ROLL_UP_REGISTRATIONS") ||
      (errMsg.includes("parentContainer") && errMsg.includes("is not a function")) ||
      errMsg.toLowerCase().includes("container scope mismatch") ||
      errMsg.toLowerCase().includes("rollup");

    if (isRollupError) {
      logger.warn?.(
        `[AI Commerce Search] Workflow execution encountered container roll-up error (${errMsg}). Falling back to direct executeCatalogImport execution...`
      );
      try {
        const result = await executeCatalogImport(container, { batchSize: 100 });
        logger.info?.(
          `[AI Commerce Search] Direct bulk import completed successfully: ${JSON.stringify(result)}`
        );
        return result;
      } catch (fallbackErr: any) {
        logger.error?.(
          `[AI Commerce Search] Direct bulk import fallback failed: ${fallbackErr.message}`,
          fallbackErr
        );
        throw fallbackErr;
      }
    }

    logger.error?.(`[AI Commerce Search] Bulk import failed: ${errMsg}`, err);
    throw err;
  }
}
