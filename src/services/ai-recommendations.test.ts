import { describe, it, expect, vi } from "vitest";
import AiRecommendationsService from "./ai-recommendations";

vi.mock("@google-cloud/retail", () => {
  class MockPredictionClient {
    predict = vi.fn().mockResolvedValue([{ results: [{ id: "test", product: {} }], attributionToken: "test-token" }]);
  }
  return {
    PredictionServiceClient: MockPredictionClient
  };
});

describe("AiRecommendationsService", () => {
  it("should initialize successfully", () => {
    const service = new AiRecommendationsService({}, { projectId: "test-project" });
    expect(service).toBeDefined();
  });

  it("should get recommendations", async () => {
    const service = new AiRecommendationsService({}, { projectId: "test-project" });
    const result = await service.getRecommendations("test-config", {});
    expect(result.results.length).toBe(1);
    expect(result.attributionToken).toBe("test-token");
  });
});
