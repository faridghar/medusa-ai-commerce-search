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
