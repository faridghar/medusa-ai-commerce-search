import { describe, it, expect, vi } from "vitest";
import AiSearchService from "./ai-search";

vi.mock("@google-cloud/retail", () => {
  class MockSearchClient {
    search = vi.fn().mockResolvedValue([{ results: [], totalSize: 0, attributionToken: "test-token" }]);
  }
  class MockProductClient {
    deleteProduct = vi.fn().mockResolvedValue([]);
    updateProduct = vi.fn().mockResolvedValue([{}]);
    createProduct = vi.fn().mockResolvedValue([{}]);
  }
  return {
    SearchServiceClient: MockSearchClient,
    ProductServiceClient: MockProductClient
  };
});

describe("AiSearchService", () => {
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
});
