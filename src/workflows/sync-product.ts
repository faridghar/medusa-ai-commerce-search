import { createWorkflow, WorkflowResponse } from "@medusajs/framework/workflows-sdk";

export const syncProductToAiSearchWorkflow = createWorkflow(
  "sync-product-ai-search",
  function (input: { id: string }) {
    // Stub
    return new WorkflowResponse({ status: "synced", id: input.id });
  }
);
