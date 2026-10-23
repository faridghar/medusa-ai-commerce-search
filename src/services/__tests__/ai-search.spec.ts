import { describe, it, expect, vi, beforeEach } from "vitest";
import AiSearchService, { normalizeOrderBy } from "../ai-search";

const mockSearch = vi.fn();

vi.mock("@google-cloud/retail", () => {
  class MockSearchClient {
    search = mockSearch;
  }
  class MockProductClient {
    deleteProduct = vi.fn().mockResolvedValue([]);
    updateProduct = vi.fn().mockResolvedValue([{}]);
    createProduct = vi.fn().mockResolvedValue([{}]);
    importProducts = vi.fn().mockResolvedValue([{
      promise: vi.fn().mockResolvedValue([{ errorSamples: [] }])
    }]);
  }
  return {
    SearchServiceClient: MockSearchClient,
    ProductServiceClient: MockProductClient
  };
});

describe("AiSearchService - Pagination (pageToken & nextPageToken)", () => {
  let service: AiSearchService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AiSearchService({}, { projectId: "test-project" });
  });

  describe("pageToken forwarding", () => {
    it("should forward pageToken from search options to searchRequest", async () => {
      mockSearch.mockResolvedValueOnce([[], null, { results: [], nextPageToken: "next_1" }]);

      await service.search("index", "shoes", { pageToken: "token_123" });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          query: "shoes",
          pageToken: "token_123",
        }),
        expect.anything()
      );
    });

    it("should forward trimmed pageToken and ignore empty string", async () => {
      mockSearch.mockResolvedValueOnce([[], null, { results: [] }]);

      await service.search("index", "shoes", { pageToken: "  token_trimmed  " });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          pageToken: "token_trimmed",
        }),
        expect.anything()
      );

      mockSearch.mockClear();
      mockSearch.mockResolvedValueOnce([[], null, { results: [] }]);

      await service.search("index", "shoes", { pageToken: "   " });
      const calledRequest = mockSearch.mock.calls[0][0];
      expect(calledRequest.pageToken).toBeUndefined();
    });

    it("should forward pageToken from indexOrInput object", async () => {
      mockSearch.mockResolvedValueOnce([[], null, { results: [] }]);

      await service.search({
        query: "boots",
        pageToken: "input_token_456",
      });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          query: "boots",
          pageToken: "input_token_456",
        }),
        expect.anything()
      );
    });

    it("should forward pageToken from indexOrInput.options", async () => {
      mockSearch.mockResolvedValueOnce([[], null, { results: [] }]);

      await service.search({
        query: "sneakers",
        options: {
          pageToken: "nested_token_789",
        },
      });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          query: "sneakers",
          pageToken: "nested_token_789",
        }),
        expect.anything()
      );
    });
  });

  describe("nextPageToken extraction", () => {
    it("should extract nextPageToken from rawResponse", async () => {
      mockSearch.mockResolvedValueOnce([
        [{ product: { id: "p1" } }],
        null,
        {
          results: [{ product: { id: "p1" } }],
          totalSize: 10,
          attributionToken: "attr_tok",
          nextPageToken: "raw_next_page_token",
        },
      ]);

      const result = await service.search("index", "shoes", {});

      expect(result.nextPageToken).toBe("raw_next_page_token");
      expect(result.hits).toHaveLength(1);
      expect(result.estimatedTotalHits).toBe(10);
    });

    it("should extract nextPageToken from results array with wrapper object at results[0]", async () => {
      mockSearch.mockResolvedValueOnce([
        [
          {
            results: [{ product: { id: "p2" } }],
            totalSize: 5,
            attributionToken: "attr_2",
            nextPageToken: "wrapper_next_page_token",
          },
        ],
      ]);

      const result = await service.search("index", "shoes", {});

      expect(result.nextPageToken).toBe("wrapper_next_page_token");
      expect(result.hits).toHaveLength(1);
      expect(result.estimatedTotalHits).toBe(5);
    });

    it("should extract nextPageToken from results object when results is not an array", async () => {
      mockSearch.mockResolvedValueOnce([
        {
          results: [{ product: { id: "p3" } }],
          totalSize: 3,
          attributionToken: "attr_3",
          nextPageToken: "obj_next_page_token",
        },
      ]);

      const result = await service.search("index", "shoes", {});

      expect(result.nextPageToken).toBe("obj_next_page_token");
      expect(result.hits).toHaveLength(1);
    });

    it("should default nextPageToken to empty string if omitted in Retail API response", async () => {
      mockSearch.mockResolvedValueOnce([
        [],
        null,
        {
          results: [],
          totalSize: 0,
        },
      ]);

      const result = await service.search("index", "shoes", {});

      expect(result.nextPageToken).toBe("");
    });

    it("should return nextPageToken: '' in fallback when Retail API errors with PERMISSION_DENIED", async () => {
      mockSearch.mockRejectedValueOnce(new Error("7 PERMISSION_DENIED: The caller does not have permission"));

      const result = await service.search("index", "shoes", {});

      expect(result).toEqual({
        hits: [],
        estimatedTotalHits: 0,
        attributionToken: "",
        facets: [],
        nextPageToken: "",
      });
    });
  });

  describe("orderBy normalization", () => {
    it("should normalize orderBy clauses with normalizeOrderBy helper", () => {
      expect(normalizeOrderBy("price asc")).toBe("price");
      expect(normalizeOrderBy("price ASC")).toBe("price");
      expect(normalizeOrderBy("price")).toBe("price");
      expect(normalizeOrderBy("price desc")).toBe("price desc");
      expect(normalizeOrderBy("rating desc, price asc")).toBe("rating desc, price");
    });

    it("should pass 'price desc' unchanged to searchClient.search", async () => {
      mockSearch.mockResolvedValueOnce([[], null, { results: [] }]);

      await service.search("index", "shoes", { orderBy: "price desc" });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: "price desc",
        }),
        expect.anything()
      );
    });

    it("should pass 'price' unchanged to searchClient.search", async () => {
      mockSearch.mockResolvedValueOnce([[], null, { results: [] }]);

      await service.search("index", "shoes", { orderBy: "price" });

      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: "price",
        }),
        expect.anything()
      );
    });

    it("should normalize 'price asc', 'price ASC', and 'rating desc, price asc' before calling searchClient.search", async () => {
      mockSearch.mockResolvedValueOnce([[], null, { results: [] }]);

      await service.search("index", "shoes", { orderBy: "price asc" });
      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: "price",
        }),
        expect.anything()
      );

      mockSearch.mockClear();
      mockSearch.mockResolvedValueOnce([[], null, { results: [] }]);

      await service.search("index", "shoes", { orderBy: "price ASC" });
      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: "price",
        }),
        expect.anything()
      );

      mockSearch.mockClear();
      mockSearch.mockResolvedValueOnce([[], null, { results: [] }]);

      await service.search("index", "shoes", { orderBy: "rating desc, price asc" });
      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: "rating desc, price",
        }),
        expect.anything()
      );
    });
  });
});
