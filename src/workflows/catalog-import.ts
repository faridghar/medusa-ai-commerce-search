import { createWorkflow, WorkflowResponse, createStep, StepResponse } from "@medusajs/framework/workflows-sdk";
import { Modules } from "@medusajs/framework/utils";

const importCatalogStep = createStep(
  "import-catalog-step",
  async (_, { container }) => {
    const searchService = container.resolve(Modules.SEARCH) as any;
    const query = container.resolve("query");
    
    // Fetch products
    const { data: products } = await query.graph({
      entity: "product",
      fields: ["id", "title", "description", "categories.name", "tags.value", "variants.*"]
    });
    
    if (products.length > 0) {
      await searchService.addDocuments("default", products, "products");
    }
    
    // Fetch variants
    const { data: variants } = await query.graph({
      entity: "variant",
      fields: ["id", "title", "product_id", "inventory_quantity", "price.*"]
    });

    if (variants.length > 0) {
      await searchService.addDocuments("default", variants, "variants");
    }

    return new StepResponse({ status: "completed", products: products.length, variants: variants.length });
  }
);

export const initialCatalogImportWorkflow = createWorkflow(
  "initial-catalog-import",
  function () {
    const result = importCatalogStep();
    return new WorkflowResponse(result);
  }
);
