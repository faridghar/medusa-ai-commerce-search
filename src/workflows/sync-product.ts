import { createWorkflow, WorkflowResponse, createStep, StepResponse } from "@medusajs/framework/workflows-sdk";
import { Modules } from "@medusajs/framework/utils";

export const PRODUCT_GRAPH_FIELDS = [
  "id",
  "title",
  "handle",
  "description",
  "thumbnail",
  "images.url",
  "categories.id", "categories.name", "categories.handle", "categories.parent_category.id", "categories.parent_category.name", "categories.parent_category.parent_category.id", "categories.parent_category.parent_category.name", "categories.parent_category.parent_category.parent_category.id", "categories.parent_category.parent_category.parent_category.name",
  "tags.value",
  "collection.id", "collection.title", "collection.handle",
  "variants.*",
  "variants.options.value",
  "variants.options.option.title",
  "variants.prices.*",
];

const syncProductStep = createStep(
  "sync-product-step",
  async (input: { id: string }, { container }) => {
    const searchService = container.resolve(Modules.SEARCH) as any;
    const query = container.resolve("query");
    
    // Fetch product
    const { data: products } = await query.graph({
      entity: "product",
      fields: PRODUCT_GRAPH_FIELDS,
      filters: { id: input.id }
    });
    
    if (products.length > 0) {
      if (typeof searchService.upsertDocuments === "function") {
        await searchService.upsertDocuments({ index: "product", documents: products });
      } else if (typeof searchService.replaceDocuments === "function") {
        await searchService.replaceDocuments("default", products, "products");
      }
      return new StepResponse({ status: "synced", id: input.id });
    }

    // It might be a variant id or deleted
    // Try fetch variant
    const { data: variants } = await query.graph({
      entity: "variant",
      fields: [
        "id",
        "title",
        "product_id",
        "inventory_quantity",
        "options.value",
        "options.option.title",
        "prices.*",
      ],
      filters: { id: input.id }
    });

    if (variants.length > 0) {
      if (variants[0].product_id) {
        // Fetch parent product to update full context
        const { data: parentProducts } = await query.graph({
          entity: "product",
          fields: PRODUCT_GRAPH_FIELDS,
          filters: { id: variants[0].product_id }
        });
        if (parentProducts.length > 0) {
          if (typeof searchService.upsertDocuments === "function") {
            await searchService.upsertDocuments({ index: "product", documents: parentProducts });
          } else if (typeof searchService.replaceDocuments === "function") {
            await searchService.replaceDocuments("default", parentProducts, "products");
          }
          return new StepResponse({ status: "synced", id: input.id });
        }
      }

      if (typeof searchService.upsertDocuments === "function") {
        await searchService.upsertDocuments({ index: "product", documents: variants });
      } else if (typeof searchService.replaceDocuments === "function") {
        await searchService.replaceDocuments("default", variants, "variants");
      }
      return new StepResponse({ status: "synced", id: input.id });
    }

    // If neither product nor variant found and ID indicates a product/variant entity, assume deleted
    const isProductOrVariantId = input.id.startsWith("prod_") || input.id.startsWith("variant_") || input.id.startsWith("prod-") || input.id.startsWith("var-");
    if (isProductOrVariantId) {
      try {
        if (typeof searchService.deleteDocuments === "function") {
          await searchService.deleteDocuments({ index: "product", filters: { id: [input.id] } });
        } else if (typeof searchService.deleteDocument === "function") {
          await searchService.deleteDocument("default", input.id);
        }
      } catch (e) {
        console.warn(`Could not delete document ${input.id}`);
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
