import { createWorkflow, WorkflowResponse, createStep, StepResponse } from "@medusajs/framework/workflows-sdk";
import { Modules } from "@medusajs/framework/utils";

const syncProductStep = createStep(
  "sync-product-step",
  async (input: { id: string }, { container }) => {
    const searchService = container.resolve(Modules.SEARCH) as any;
    const query = container.resolve("query");
    
    // Fetch product
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "title", "description", "categories.name", "tags.value", "variants.*"],
      filters: { id: input.id }
    });
    
    if (products.length > 0) {
      await searchService.replaceDocuments("default", products, "products");
    } else {
      // It might be a variant id or deleted
      // Try fetch variant
      const { data: variants } = await query.graph({
        entity: "variant",
        fields: ["id", "title", "product_id", "inventory_quantity", "price.*"],
        filters: { id: input.id }
      });
      if (variants.length > 0) {
         await searchService.replaceDocuments("default", variants, "variants");
      } else {
         // Not found, assume deleted
         try {
           await searchService.deleteDocument("default", input.id);
         } catch (e) {
           console.warn(`Could not delete document ${input.id}`);
         }
      }
    }

    return new StepResponse({ status: "synced", id: input.id });
  }
);

export const syncProductToAiSearchWorkflow = createWorkflow(
  "sync-product-ai-search",
  function (input: { id: string }) {
    const result = syncProductStep(input);
    return new WorkflowResponse(result);
  }
);
