import { describe, it, expect, vi } from "vitest";
import AiUserEventsService from "./ai-user-events";

vi.mock("@google-cloud/retail", () => {
  class MockUserEventClient {
    writeUserEvent = vi.fn().mockResolvedValue([{ success: true }]);
  }
  return {
    UserEventServiceClient: MockUserEventClient
  };
});

describe("AiUserEventsService", () => {
  it("should initialize successfully", () => {
    const service = new AiUserEventsService({}, { projectId: "test-project" });
    expect(service).toBeDefined();
  });

  it("should write user event", async () => {
    const service = new AiUserEventsService({}, { projectId: "test-project" });
    const result = await service.writeUserEvent({});
    expect(result).toEqual({ success: true });
  });
});
