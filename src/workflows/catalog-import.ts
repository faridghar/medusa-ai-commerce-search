import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk";

export const initialCatalogImportWorkflow = createWorkflow(
  "initial-catalog-import",
  function () {
    // Basic stub for workflow to satisfy Medusa v2 expectations
    // Real implementation would pull products and upload to Retail API
    return new WorkflowResponse({ status: "completed" });
  }
);
