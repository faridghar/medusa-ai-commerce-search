import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import AiSearchService from "./ai-search";

const mockUpdateProduct = vi.fn().mockResolvedValue([{}]);
const mockDeleteProduct = vi.fn().mockResolvedValue([]);
const mockImportProducts = vi.fn().mockResolvedValue([{
  promise: vi.fn().mockResolvedValue([{ errorSamples: [] }])
}]);
const mockSearch = vi.fn().mockResolvedValue([{ results: [], totalSize: 0, attributionToken: "test-token" }]);

vi.mock("@google-cloud/retail", () => {
  class MockSearchClient {
    search = mockSearch;
  }
  class MockProductClient {
    deleteProduct = mockDeleteProduct;
    updateProduct = mockUpdateProduct;
    createProduct = vi.fn().mockResolvedValue([{}]);
    importProducts = mockImportProducts;
  }
  return {
    SearchServiceClient: MockSearchClient,
    ProductServiceClient: MockProductClient
  };
});

  describe("transformProductAndVariants Mapping & Categories", () => {
    it("should generate category breadcrumbs", async () => {
      const service = new AiSearchService({}, { projectId: "test-project", updateDebounceMs: 1 });
      const doc = {
        id: "prod_cat",
        title: "Cat",
        categories: [
          {
            id: "cat_leaf",
            name: "Leaf",
            parent_category: {
              id: "cat_sub",
              name: "Subcategory",
              parent_category: {
                id: "cat_root",
                name: "Parent"
              }
            }
          }
        ]
      };
      await service.addDocuments("product", [doc], "products");
      expect(mockUpdateProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          product: expect.objectContaining({
            categories: ["Parent > Subcategory > Leaf"]
          })
        })
      );
    });

    it("should map collection attributes", async () => {
      const service = new AiSearchService({}, { projectId: "test-project", updateDebounceMs: 1 });
      const doc = {
        id: "prod_col",
        title: "Col",
        collection: {
          id: "col_1",
          title: "My Collection",
          handle: "my-col"
        }
      };
      await service.addDocuments("product", [doc], "products");
      expect(mockUpdateProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          product: expect.objectContaining({
            attributes: expect.objectContaining({
              collection: { text: ["My Collection"] },
              collection_id: { text: ["col_1"] },
              collection_handle: { text: ["my-col"] },
            })
          })
        })
      );
    });

    it("should apply options mapping to variant fields and custom attributes", async () => {
      const mockQuery = {
        graph: vi.fn().mockResolvedValue({
          data: [{
            metadata: {
              ai_search_options_mapping: {
                "size": "ignore",
                "custom fit": "attributes.fit",
                "pattern": "patterns"
              }
            }
          }]
        })
      };

      const service = new AiSearchService({ query: mockQuery }, { projectId: "test-project", updateDebounceMs: 1 });
      const doc = {
        id: "prod_opt",
        title: "Opt",
        variants: [
          {
            id: "var_1",
            options: [
              { option: { title: "size" }, value: "L" },
              { option: { title: "custom fit" }, value: "Slim" },
              { option: { title: "pattern" }, value: "Striped" },
            ]
          }
        ]
      };
      
      // We pass 2 items: primary and variant. They are both updated via mockUpdateProduct.
      await service.addDocuments("product", [doc], "products");
      
      // Check the variant product call
      expect(mockUpdateProduct).toHaveBeenCalledWith(
        expect.objectContaining({
          product: expect.objectContaining({
            id: "var_1",
            type: "VARIANT",
            patterns: ["Striped"],
            attributes: expect.objectContaining({
              fit: { text: ["Slim"] }
            })
          })
        })
      );
      
      // Size should be ignored
      const variantCall = mockUpdateProduct.mock.calls.find(c => c[0].product.id === "var_1");
      expect(variantCall[0].product.sizes).toBeUndefined();
    });
  });

describe("AiSearchService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should initialize successfully", () => {
    const service = new AiSearchService({}, { projectId: "test-project" });
    expect(service).toBeDefined();
  });

  it("should perform a search", async () => {
    const service = new AiSearchService({}, { projectId: "test-project" });
    const result = await service.search("index", "test query", {});
    expect(result.hits).toEqual([]);
    expect(result.attributionToken).toBe("test-token");
  });

  it("should coalesce multiple rapid updates for the same product", async () => {
    const service = new AiSearchService({}, { projectId: "test-project", updateDebounceMs: 50 });

    const doc1 = { id: "prod_coalesce", title: "Product Initial" };
    const doc2 = { id: "prod_coalesce", title: "Product Updated" };

    // Fire two updates in rapid succession for the same product
    const p1 = service.addDocuments("product", [doc1], "products");
    const p2 = service.addDocuments("product", [doc2], "products");

    await Promise.all([p1, p2]);

    // Should only call updateProduct once for this product ID
    expect(mockUpdateProduct).toHaveBeenCalledTimes(1);
    expect(mockUpdateProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        product: expect.objectContaining({
          id: "prod_coalesce",
          title: "Product Updated",
        }),
      })
    );
  });

  it("should use importProducts with reconciliationMode INCREMENTAL for large batches (>5)", async () => {
    const service = new AiSearchService({}, { projectId: "test-project" });

    const products = Array.from({ length: 6 }, (_, i) => ({
      id: `prod_${i}`,
      title: `Batch Product ${i}`,
    }));

    await service.addDocuments("product", products, "products");

    expect(mockImportProducts).toHaveBeenCalledTimes(1);
    expect(mockImportProducts).toHaveBeenCalledWith(
      expect.objectContaining({
        reconciliationMode: "INCREMENTAL",
        inputConfig: expect.objectContaining({
          productInlineSource: expect.objectContaining({
            products: expect.arrayContaining([
              expect.objectContaining({ id: "prod_0" }),
            ]),
          }),
        }),
      })
    );
  });

  it("should retry on 429 Too frequent update error", async () => {
    const service = new AiSearchService({}, { projectId: "test-project", updateDebounceMs: 20 });

    // Mock first call failing with 429, second succeeding
    let callCount = 0;
    mockUpdateProduct.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        const err: any = new Error("RESOURCE_EXHAUSTED: Too frequent update on the same product.");
        err.code = 8;
        throw err;
      }
      return [{}];
    });

    const doc = { id: "prod_retry_test", title: "Retry Product" };
    await service.addDocuments("product", [doc], "products");

    expect(callCount).toBe(2);
  });

  it("should cancel pending debounced update when deleteDocument is called", async () => {
    const service = new AiSearchService({}, { projectId: "test-project", updateDebounceMs: 100 });

    const doc = { id: "prod_delete_test", title: "To be deleted" };
    const addPromise = service.addDocuments("product", [doc], "products");

    // Call delete immediately
    await service.deleteDocument("product", "prod_delete_test");

    // addPromise should not cause an update
    await new Promise((r) => setTimeout(r, 150));
    expect(mockDeleteProduct).toHaveBeenCalledTimes(1);
  });
});
