import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import AiSearchService, { buildRetailFilter } from "./ai-search";

const mockUpdateProduct = vi.fn().mockResolvedValue([{}]);
const mockDeleteProduct = vi.fn().mockResolvedValue([]);
const mockImportProducts = vi.fn().mockResolvedValue([{
  promise: vi.fn().mockResolvedValue([{ errorSamples: [] }])
}]);
const mockSearch = vi.fn().mockResolvedValue([{ results: [], totalSize: 0, attributionToken: "test-token" }]);

let capturedSearchClientOptions: any;
let capturedProductClientOptions: any;

vi.mock("@google-cloud/retail", () => {
  class MockSearchClient {
    constructor(options: any) {
      capturedSearchClientOptions = options;
    }
    search = mockSearch;
  }
  class MockProductClient {
    constructor(options: any) {
      capturedProductClientOptions = options;
    }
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

  describe("buildRetailFilter", () => {
    it("should return empty string for null, undefined, or empty inputs", () => {
      expect(buildRetailFilter()).toBe("");
      expect(buildRetailFilter(undefined)).toBe("");
      expect(buildRetailFilter("")).toBe("");
      expect(buildRetailFilter("   ")).toBe("");
      expect(buildRetailFilter({})).toBe("");
    });

    it("should return trimmed string when given a string filter", () => {
      expect(buildRetailFilter('  (categories: ANY("Shoes"))  ')).toBe('(categories: ANY("Shoes"))');
    });

    it("should format string array fields properly", () => {
      const filters = {
        categories: ["Men", "Shoes"],
        brands: ["Nike", "Adidas"],
        sizes: ["M", "L"],
        colorFamilies: ["Blue"],
        materials: ["Leather"],
        patterns: ["Striped"],
        conditions: ["New"],
      };

      const filterStr = buildRetailFilter(filters);
      expect(filterStr).toBe(
        '(categories: ANY("Men", "Shoes")) AND ' +
        '(brands: ANY("Nike", "Adidas")) AND ' +
        '(sizes: ANY("M", "L")) AND ' +
        '(colorFamilies: ANY("Blue")) AND ' +
        '(materials: ANY("Leather")) AND ' +
        '(patterns: ANY("Striped")) AND ' +
        '(conditions: ANY("New"))'
      );
    });

    it("should format price range filters", () => {
      expect(buildRetailFilter({ price: { min: 10, max: 100 } })).toBe("(price >= 10 AND price <= 100)");
      expect(buildRetailFilter({ price: { min: 25 } })).toBe("(price >= 25)");
      expect(buildRetailFilter({ price: { max: 75 } })).toBe("(price <= 75)");
      expect(buildRetailFilter({ price: { min: 0, max: 50 } })).toBe("(price >= 0 AND price <= 50)");
      expect(buildRetailFilter({ price: {} })).toBe("");
    });

    it("should format attributes filter", () => {
      const filters = {
        attributes: {
          color: "red",
          occasion: ["sport", "casual"],
        },
      };

      const filterStr = buildRetailFilter(filters);
      expect(filterStr).toBe('(attributes.color: ANY("red")) AND (attributes.occasion: ANY("sport", "casual"))');
    });

    it("should combine categories, price, and attributes with AND", () => {
      const filters = {
        categories: ["Shoes"],
        price: { min: 50, max: 150 },
        attributes: {
          gender: "men",
        },
      };

      const filterStr = buildRetailFilter(filters);
      expect(filterStr).toBe('(categories: ANY("Shoes")) AND (price >= 50 AND price <= 150) AND (attributes.gender: ANY("men"))');
    });
  });

  describe("AiSearchService - Faceted Search", () => {
    it("should pass facetSpecs directly to searchClient.search if provided", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });
      const facetSpecs = [
        {
          facetKey: { key: "brands", restrictedValues: ["Nike"] },
          limit: 10,
        },
      ];

      await service.search("index", "shoes", { facetSpecs });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          query: "shoes",
          facetSpecs: [
            {
              facetKey: { key: "brands", restrictedValues: ["Nike"] },
              limit: 10,
            },
          ],
        }),
        expect.anything()
      );
    });

    it("should map facets array of string keys to basic FacetSpecs", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });
      const facets = ["categories", "brands", "sizes", "price"];

      await service.search("index", "shoes", { facets });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          facetSpecs: [
            { facetKey: { key: "categories" } },
            { facetKey: { key: "brands" } },
            { facetKey: { key: "sizes" } },
            { facetKey: { key: "price" } },
          ],
        }),
        expect.anything()
      );
    });

    it("should set dynamicFacetSpec: { mode: 'ENABLED' } when enableDynamicFacets is true", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });

      await service.search("index", "shoes", { enableDynamicFacets: true });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          dynamicFacetSpec: { mode: "ENABLED" },
        }),
        expect.anything()
      );
    });

    it("should serialize structured filters into filter string using buildRetailFilter", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });
      const filters = {
        brands: ["Nike"],
        price: { min: 20, max: 100 },
      };

      await service.search("index", "shoes", { filters });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          filter: '(brands: ANY("Nike")) AND (price >= 20 AND price <= 100)',
        }),
        expect.anything()
      );
    });

    it("should support facets, facetSpecs, and filters via indexOrInput object", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });

      await service.search({
        query: "running",
        options: {
          facets: ["categories"],
          enableDynamicFacets: true,
          filters: { categories: ["Shoes"] },
        },
      });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          query: "running",
          filter: '(categories: ANY("Shoes"))',
          facetSpecs: [{ facetKey: { key: "categories" } }],
          dynamicFacetSpec: { mode: "ENABLED" },
        }),
        expect.anything()
      );
    });

    it("should normalize facets from the Retail API response", async () => {
      mockSearch.mockResolvedValueOnce([
        {
          results: [
            {
              product: { id: "prod_1", title: "Running Shoe" },
            },
          ],
          totalSize: 1,
          attributionToken: "attr-token-xyz",
          facets: [
            {
              key: "categories",
              dynamicFacet: false,
              values: [
                { value: "Shoes", count: 15 },
                { value: "Sneakers", count: "10" },
              ],
            },
            {
              key: "price",
              values: [
                {
                  interval: { minimum: 0, maximum: 50 },
                  count: 5,
                  minValue: 10,
                  maxValue: 49.99,
                },
                {
                  interval: { minimum: 50, maximum: 100 },
                  count: 8,
                },
              ],
            },
            {
              key: "color",
              dynamicFacet: true,
              values: [{ value: "Blue", count: 4 }],
            },
          ],
        },
      ]);

      const service = new AiSearchService({}, { projectId: "test-project" });
      const result = await service.search("index", "shoe", { facets: ["categories", "price"] });

      expect(result.hits).toHaveLength(1);
      expect(result.hits[0].id).toBe("prod_1");
      expect(result.estimatedTotalHits).toBe(1);
      expect(result.attributionToken).toBe("attr-token-xyz");
      expect(result.facets).toEqual([
        {
          key: "categories",
          dynamicFacet: false,
          values: [
            { value: "Shoes", count: 15 },
            { value: "Sneakers", count: 10 },
          ],
        },
        {
          key: "price",
          values: [
            {
              interval: { minimum: 0, maximum: 50 },
              count: 5,
              minValue: 10,
              maxValue: 49.99,
            },
            {
              interval: { minimum: 50, maximum: 100 },
              count: 8,
            },
          ],
        },
        {
          key: "color",
          dynamicFacet: true,
          values: [{ value: "Blue", count: 4 }],
        },
      ]);
    });

    it("should handle empty or missing facets gracefully", async () => {
      mockSearch.mockResolvedValueOnce([
        {
          results: [],
          totalSize: 0,
          attributionToken: "tok",
        },
      ]);

      const service = new AiSearchService({}, { projectId: "test-project" });
      const result = await service.search("index", "nothing", {});

      expect(result.facets).toEqual([]);
      expect(result.hits).toEqual([]);
      expect(result.estimatedTotalHits).toBe(0);
    });

    it("should extract facets from rawResponse when provided", async () => {
      mockSearch.mockResolvedValueOnce([
        [],
        null,
        {
          results: [],
          totalSize: 0,
          attributionToken: "raw-tok",
          facets: [
            {
              key: "brands",
              values: [{ value: "Nike", count: 3 }],
            },
          ],
        },
      ]);

      const service = new AiSearchService({}, { projectId: "test-project" });
      const result = await service.search("index", "nike", {});

      expect(result.facets).toEqual([
        {
          key: "brands",
          values: [{ value: "Nike", count: 3 }],
        },
      ]);
      expect(result.attributionToken).toBe("raw-tok");
    });

    it("should pass projectId and quotaProjectId into clientOptions", () => {
      new AiSearchService({}, { projectId: "gcp-proj-123" });
      expect(capturedSearchClientOptions.projectId).toBe("gcp-proj-123");
      expect(capturedSearchClientOptions.quotaProjectId).toBe("gcp-proj-123");
      expect(capturedProductClientOptions.projectId).toBe("gcp-proj-123");
      expect(capturedProductClientOptions.quotaProjectId).toBe("gcp-proj-123");
    });

    it("should set orderBy in searchRequest when provided", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });
      await service.search("index", "shoes", { orderBy: "price desc" });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: "price desc",
        }),
        expect.anything()
      );
    });

    it("should set queryExpansionSpec from queryExpansionSpec option", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });
      await service.search("index", "shoes", {
        queryExpansionSpec: { condition: "AUTO", pinUnexpandedResults: true },
      });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          queryExpansionSpec: { condition: "AUTO", pinUnexpandedResults: true },
        }),
        expect.anything()
      );
    });

    it("should set queryExpansionSpec condition AUTO when enableQueryExpansion is true", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });
      await service.search("index", "shoes", {
        enableQueryExpansion: true,
      });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          queryExpansionSpec: { condition: "AUTO" },
        }),
        expect.anything()
      );
    });

    it("should set queryExpansionSpec from queryExpansionCondition when provided", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });
      await service.search("index", "shoes", {
        queryExpansionCondition: "AUTO",
      });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          queryExpansionSpec: { condition: "AUTO" },
        }),
        expect.anything()
      );
    });

    it("should support queryExpansionCondition on top-level indexOrInput object", async () => {
      const service = new AiSearchService({}, { projectId: "test-project" });
      await service.search({
        query: "shoes",
        queryExpansionCondition: "DISABLED",
      });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          queryExpansionSpec: { condition: "DISABLED" },
        }),
        expect.anything()
      );
    });
  });
});

