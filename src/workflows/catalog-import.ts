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
    });
    
    if (products.length > 0) {
      if (typeof searchService.upsertDocuments === "function") {
        await searchService.upsertDocuments({ index: "product", documents: products });
      } else if (typeof searchService.addDocuments === "function") {
        await searchService.addDocuments("product", products, "products");
      }
    }

    return new StepResponse({ status: "completed", products: products.length });
  }
);

export const initialCatalogImportWorkflow = createWorkflow(
  "initial-catalog-import",
  function () {
    const result = importCatalogStep();
    return new WorkflowResponse(result);
  }
);
