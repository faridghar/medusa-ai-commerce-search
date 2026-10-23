import { describe, it, expect, vi, beforeEach } from "vitest";
import { Modules } from "@medusajs/framework/utils";
import AiUserEventsService, {
  resolveAiUserEventsService,
  clearUserEventsServiceCache,
} from "./ai-user-events";

let capturedClientOptions: any;
const mockWriteUserEvent = vi.fn().mockResolvedValue([{ success: true }]);

vi.mock("@google-cloud/retail", () => {
  class MockUserEventClient {
    constructor(options: any) {
      capturedClientOptions = options;
    }
    writeUserEvent = mockWriteUserEvent;
  }
  return {
    UserEventServiceClient: MockUserEventClient,
  };
});

describe("AiUserEventsService", () => {
  beforeEach(() => {
    capturedClientOptions = undefined;
    mockWriteUserEvent.mockClear();
    clearUserEventsServiceCache();
  });

  it("should initialize successfully and pass projectId & quotaProjectId", () => {
    const service = new AiUserEventsService({}, { projectId: "test-project" });
    expect(service).toBeDefined();
    expect(capturedClientOptions.projectId).toBe("test-project");
    expect(capturedClientOptions.quotaProjectId).toBe("test-project");
  });

  it("should write user event with quantity converted to protobuf Int32Value", async () => {
    const service = new AiUserEventsService({}, { projectId: "test-project" });
    const result = await service.writeUserEvent({
      eventType: "detail-page-view",
      productDetails: [{ product: { id: "p1" }, quantity: 2 }],
    });
    expect(result).toEqual({ success: true });
    expect(mockWriteUserEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        userEvent: expect.objectContaining({
          productDetails: [{ product: { id: "p1" }, quantity: { value: 2 } }],
        }),
      })
    );
  });

  describe("resolveAiUserEventsService", () => {
    it("should resolve directly from scope if aiUserEventsService is registered", () => {
      const mockService = { writeUserEvent: vi.fn() };
      const container = {
        resolve: vi.fn((key) => {
          if (key === "aiUserEventsService") return mockService;
          throw new Error("Not found");
        }),
      };

      const resolved = resolveAiUserEventsService(container);
      expect(resolved).toBe(mockService);
      expect(container.resolve).toHaveBeenCalledWith("aiUserEventsService");
    });

    it("should fall back to Modules.SEARCH options and cache the instance", () => {
      const searchOptions = {
        projectId: "configured-search-proj",
        location: "us-central1",
        catalogId: "custom_catalog",
      };
      const mockSearchService = {
        getOptions: vi.fn().mockReturnValue(searchOptions),
      };

      const container = {
        resolve: vi.fn((key) => {
          if (key === "aiUserEventsService") throw new Error("Not found");
          if (key === Modules.SEARCH) return mockSearchService;
          throw new Error("Not found");
        }),
      };

      const resolvedFirst = resolveAiUserEventsService(container);
      expect(resolvedFirst).toBeInstanceOf(AiUserEventsService);
      expect(capturedClientOptions.projectId).toBe("configured-search-proj");
      expect(capturedClientOptions.quotaProjectId).toBe("configured-search-proj");
      expect(capturedClientOptions.apiEndpoint).toBe("us-central1-retail.googleapis.com");

      // Second resolution should return cached instance without creating a new one
      capturedClientOptions = undefined;
      const resolvedSecond = resolveAiUserEventsService(container);
      expect(resolvedSecond).toBe(resolvedFirst);
      expect(capturedClientOptions).toBeUndefined();
    });

    it("should fall back to environment variables when Modules.SEARCH throws", () => {
      process.env.GOOGLE_CLOUD_PROJECT_ID = "env-project-456";
      const container = {
        resolve: vi.fn(() => {
          throw new Error("Not found");
        }),
      };

      const resolved = resolveAiUserEventsService(container);
      expect(resolved).toBeInstanceOf(AiUserEventsService);
      expect(capturedClientOptions.projectId).toBe("env-project-456");
      delete process.env.GOOGLE_CLOUD_PROJECT_ID;
    });
  });
});
