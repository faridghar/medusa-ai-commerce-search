import { describe, it, expect, vi, beforeEach } from "vitest";
import { Modules } from "@medusajs/framework/utils";
import AiRecommendationsService, {
  resolveAiRecommendationsService,
  clearRecommendationsServiceCache,
} from "./ai-recommendations";

let capturedClientOptions: any;
const mockPredict = vi.fn().mockResolvedValue([
  { results: [{ id: "test", product: {} }], attributionToken: "test-token" },
]);

vi.mock("@google-cloud/retail", () => {
  class MockPredictionClient {
    constructor(options: any) {
      capturedClientOptions = options;
    }
    predict = mockPredict;
  }
  return {
    PredictionServiceClient: MockPredictionClient,
  };
});

describe("AiRecommendationsService", () => {
  beforeEach(() => {
    capturedClientOptions = undefined;
    mockPredict.mockClear();
    clearRecommendationsServiceCache();
  });

  it("should initialize successfully and pass projectId & quotaProjectId", () => {
    const service = new AiRecommendationsService({}, { projectId: "test-project" });
    expect(service).toBeDefined();
    expect(capturedClientOptions.projectId).toBe("test-project");
    expect(capturedClientOptions.quotaProjectId).toBe("test-project");
  });

  it("should get recommendations", async () => {
    const service = new AiRecommendationsService({}, { projectId: "test-project" });
    const result = await service.getRecommendations("test-config", {});
    expect(result.results.length).toBe(1);
    expect(result.attributionToken).toBe("test-token");
  });

  describe("resolveAiRecommendationsService", () => {
    it("should resolve directly from scope if aiRecommendationsService is registered", () => {
      const mockService = { getRecommendations: vi.fn() };
      const container = {
        resolve: vi.fn((key) => {
          if (key === "aiRecommendationsService") return mockService;
          throw new Error("Not found");
        }),
      };

      const resolved = resolveAiRecommendationsService(container);
      expect(resolved).toBe(mockService);
      expect(container.resolve).toHaveBeenCalledWith("aiRecommendationsService");
    });

    it("should fall back to Modules.SEARCH options and cache the instance", () => {
      const searchOptions = {
        projectId: "configured-rec-proj",
        location: "us-central1",
        catalogId: "custom_catalog",
      };
      const mockSearchService = {
        getOptions: vi.fn().mockReturnValue(searchOptions),
      };

      const container = {
        resolve: vi.fn((key) => {
          if (key === "aiRecommendationsService") throw new Error("Not found");
          if (key === Modules.SEARCH) return mockSearchService;
          throw new Error("Not found");
        }),
      };

      const resolvedFirst = resolveAiRecommendationsService(container);
      expect(resolvedFirst).toBeInstanceOf(AiRecommendationsService);
      expect(capturedClientOptions.projectId).toBe("configured-rec-proj");
      expect(capturedClientOptions.quotaProjectId).toBe("configured-rec-proj");
      expect(capturedClientOptions.apiEndpoint).toBe("us-central1-retail.googleapis.com");

      // Second resolution should return cached instance
      capturedClientOptions = undefined;
      const resolvedSecond = resolveAiRecommendationsService(container);
      expect(resolvedSecond).toBe(resolvedFirst);
      expect(capturedClientOptions).toBeUndefined();
    });

    it("should fall back to environment variables when Modules.SEARCH throws", () => {
      process.env.GOOGLE_CLOUD_PROJECT_ID = "env-rec-project-789";
      const container = {
        resolve: vi.fn(() => {
          throw new Error("Not found");
        }),
      };

      const resolved = resolveAiRecommendationsService(container);
      expect(resolved).toBeInstanceOf(AiRecommendationsService);
      expect(capturedClientOptions.projectId).toBe("env-rec-project-789");
      delete process.env.GOOGLE_CLOUD_PROJECT_ID;
    });
  });
});
